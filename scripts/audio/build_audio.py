#!/usr/bin/env python
"""
Lumi y Toto — audio post-production & timeline builder (generalized).

Takes one catalog episode (JSON) + the full AI-generated song (WAV/MP3, any
tempo, 2:00–3:30) and produces, inside --out:

    final_mix.wav  48 kHz stereo s16, EBU R128 I=-15 LUFS / TP=-1.5 dBTP
    final_mix.mp3  256 kbps
    song.json      compact timeline metadata for the web app (50 Hz envelope)
    audio_report.json  human-readable summary of the build

Pipeline
--------
a) Decode song (ffmpeg) to 48 kHz stereo float64.
b) Beat detection: spectral-flux onset envelope -> autocorrelation (70–176 BPM)
   -> comb refinement -> beatPeriod / beatOffset / bpm (fallback 118 BPM).
c) Lyric alignment with faster-whisper + fuzzy DP (align_lyrics.py), with
   proportional fallback; never crashes if whisper is unavailable.
d) 8 sections (intro, verse1, chorus1, verse2, chorus2, bridge, chorus3, outro)
   at midpoints between sung groups; scenes garden/playhouse/sky/finale.
e) Cached neural TTS (sp1..sp6.mp3, no network) scheduled in intro and outro,
   compressed with ffmpeg atempo only when needed.
f) Song + speech subtitle lines with word timings and a small linger.
g) Timeline events: countBells, claps, freeze, verse2Colors, bridgeColors.
h) SFX bus: sparkle arpeggios, pops, counting bells, freeze chime.
i) Ducking mix, soft limiter, loudnorm master (WAV + MP3).
j) 50 Hz lip-sync envelope (band energy gated to lines + placed speech).
k) song.json + audio_report.json.

CLI
---
    python -X utf8 scripts/audio/build_audio.py \
        --episode work/<id>/episode.json --song work/<id>/song_raw.wav \
        --out work/<id>/audio [--voice-dir assets/voice] [--model small] \
        [--no-whisper] [--keep-intermediate]
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, lfilter, sosfilt, sosfiltfilt, stft

try:  # import como paquete (scripts.audio.build_audio) o como script directo
    from .align_lyrics import align_lyrics_to_audio, norm_token
except ImportError:  # pragma: no cover
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from align_lyrics import align_lyrics_to_audio, norm_token

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SR = 48000
ENV_HZ = 50
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DEFAULT_VOICE_DIR = ROOT / "assets" / "voice"

FALLBACK_BEAT_PERIOD = 60.0 / 118.0
FALLBACK_BEAT_OFFSET = 0.13

SUBTITLE = "Lumi y Toto · Canción infantil original"
TITLE_EYEBROW = "CANCIÓN INFANTIL ORIGINAL"
TITLE_SUB = "con Lumi y Toto"

VOICES = {
    "lumi": {"voice": "es-MX-DaliaNeural", "rate": "+8%", "pitch": "+20Hz", "pan": -0.10, "gain": 1.0},
    "toto": {"voice": "es-US-PalomaNeural", "rate": "+5%", "pitch": "+32Hz", "pan": 0.10, "gain": 1.0},
}

SPEECH_LINES = [
    {"id": "sp1", "kind": "speech", "who": "lumi", "section": "intro", "text": "¡Hola, amigos! Soy Lumi."},
    {"id": "sp2", "kind": "speech", "who": "toto", "section": "intro", "text": "¡Y yo soy Toto! ¡Qué alegría verte!"},
    {"id": "sp3", "kind": "speech", "who": "lumi", "section": "intro", "text": "¿Listos para cantar?"},
    {"id": "sp4", "kind": "speech", "who": "toto", "section": "intro", "text": "¡Sí, sí! ¡Vamos!"},
    {"id": "sp5", "kind": "speech", "who": "lumi", "section": "outro", "text": "¡Adiós, amigos! ¡Un beso gigante!"},
    {"id": "sp6", "kind": "speech", "who": "toto", "section": "outro", "text": "¡Hasta la próxima aventura!"},
]

# (section id, default label, scene, line range in sung order)
SECTION_DEFS = [
    ("intro", "Intro · Saludo", "garden", None),
    ("verse1", "Verso 1", "garden", (0, 4)),
    ("chorus1", "Coro", "garden", (4, 8)),
    ("verse2", "Verso 2", "playhouse", (8, 12)),
    ("chorus2", "Coro", "playhouse", (12, 16)),
    ("bridge", "Puente", "sky", (16, 22)),
    ("chorus3", "Coro final", "finale", (22, 26)),
    ("outro", "Outro", "finale", (26, 30)),
]
SCENE_ORDER = ["garden", "playhouse", "sky", "finale", "beach", "space", "castle"]
LYRIC_KEYS = ["verse1", "chorus", "verse2", "chorus", "bridge", "chorus", "outro"]
# Sung line index -> section id
GROUP_OF_LINE = (
    ["verse1"] * 4 + ["chorus1"] * 4 + ["verse2"] * 4 + ["chorus2"] * 4
    + ["bridge"] * 6 + ["chorus3"] * 4 + ["outro"] * 4
)

# Normalised word -> (hex, canonical name)
COLOR_MAP = {
    "rojo": ("#ff6b7f", "rojo"), "roja": ("#ff6b7f", "rojo"),
    "rojos": ("#ff6b7f", "rojo"), "rojas": ("#ff6b7f", "rojo"),
    "amarillo": ("#ffd447", "amarillo"), "amarilla": ("#ffd447", "amarillo"),
    "amarillos": ("#ffd447", "amarillo"), "amarillas": ("#ffd447", "amarillo"),
    "azul": ("#58b8ff", "azul"), "azules": ("#58b8ff", "azul"),
    "verde": ("#63d79b", "verde"), "verdes": ("#63d79b", "verde"),
    "rosa": ("#ff8fbd", "rosa"), "rosas": ("#ff8fbd", "rosa"),
    "morado": ("#b185f5", "morado"), "morada": ("#b185f5", "morado"),
    "morados": ("#b185f5", "morado"), "moradas": ("#b185f5", "morado"),
    "moradito": ("#b185f5", "morado"), "moradita": ("#b185f5", "morado"),
    "violeta": ("#b185f5", "violeta"), "violetas": ("#b185f5", "violeta"),
    "naranja": ("#ff9f43", "naranja"), "naranjas": ("#ff9f43", "naranja"),
}
DEFAULT_BUBBLES = ["#ff5f7e", "#ffb703", "#fb8500", "#ff7aa8", "#7b6cff", "#ffd166"]


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------
def run(cmd, quiet=True, check=True):
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(map(str, cmd))}\n{res.stderr[-1500:]}")
    return res


def ffprobe_duration(path: Path) -> float:
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]).stdout.strip()
    return float(out)


def decode_audio(path: Path, sr: int = SR, mono: bool = True) -> np.ndarray:
    cmd = ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1" if mono else "2", "-ar", str(sr), "-f", "f32le", "-"]
    raw = subprocess.run(cmd, capture_output=True).stdout
    arr = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    if not mono:
        arr = arr.reshape(-1, 2)
    return arr


def trim_silence(x: np.ndarray, sr: int = SR, thresh: float = 0.012, pad: float = 0.045) -> np.ndarray:
    if x.ndim == 2:
        env = np.max(np.abs(x), axis=1)
    else:
        env = np.abs(x)
    win = max(1, int(sr * 0.008))
    env_s = np.convolve(env, np.ones(win) / win, mode="same")
    idx = np.where(env_s > thresh)[0]
    if len(idx) == 0:
        return x
    p = int(pad * sr)
    return x[max(0, idx[0] - p): min(len(x), idx[-1] + p)]


def fade(x: np.ndarray, sr: int = SR, ms_in: float = 8, ms_out: float = 35) -> np.ndarray:
    y = x.copy()
    a = int(sr * ms_in / 1000)
    b = int(sr * ms_out / 1000)
    if a > 0:
        y[:a] *= np.linspace(0, 1, a) if y.ndim == 1 else np.linspace(0, 1, a)[:, None]
    if b > 0:
        y[-b:] *= np.linspace(1, 0, b) if y.ndim == 1 else np.linspace(1, 0, b)[:, None]
    return y


def pan_mono_to_stereo(x: np.ndarray, pan: float = 0.0) -> np.ndarray:
    # Equal-power pan, pan in [-1, 1].
    ang = (pan + 1) * math.pi / 4
    return np.stack([x * math.cos(ang), x * math.sin(ang)], axis=1)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)) + 1e-12))


def _r3(v) -> float:
    return round(float(v), 3)


# ---------------------------------------------------------------------------
# Beat detection (onset envelope -> autocorrelation -> comb refine)
# ---------------------------------------------------------------------------
def _onset_envelope(mono: np.ndarray, sr: int = SR, hop: int = 480, nfft: int = 2048):
    """Log-spectral-flux onset strength at hop 10 ms, normalised by its p95."""
    _f, _t, Z = stft(mono, fs=sr, nperseg=nfft, noverlap=nfft - hop, boundary="zeros", padded=True)
    freqs = _f
    band = (freqs >= 30.0) & (freqs <= 10000.0)
    logmag = np.log1p(20.0 * np.abs(Z[band]))
    flux = np.zeros(Z.shape[1], dtype=np.float64)
    flux[1:] = np.maximum(0.0, np.diff(logmag, axis=1)).sum(axis=0)
    fps = sr / hop
    win = int(round(0.5 * fps)) | 1
    local = uniform_filter1d(flux, size=win, mode="nearest")
    onset = np.maximum(0.0, flux - local)
    scale = float(np.percentile(onset, 95)) if np.any(onset > 0) else 0.0
    if not math.isfinite(scale) or scale <= 1e-9:
        return None, fps
    return onset / scale, fps


def _autocorr(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    x = x - x.mean()
    n = len(x)
    nfft = 1 << (2 * n - 1).bit_length()
    F = np.fft.rfft(x, nfft)
    ac = np.fft.irfft(F * np.conj(F), nfft)[:n]
    if ac[0] <= 1e-12:
        return np.zeros(n)
    return ac / ac[0]


def _parabolic_peak(y: np.ndarray, i: int) -> float:
    if i <= 0 or i >= len(y) - 1:
        return float(i)
    a, b, c = float(y[i - 1]), float(y[i]), float(y[i + 1])
    den = a - 2.0 * b + c
    if abs(den) < 1e-12:
        return float(i)
    delta = 0.5 * (a - c) / den
    return i + float(np.clip(delta, -0.5, 0.5))


def _comb_score(onset: np.ndarray, fps: float, period: float, phase_step: float = 0.002):
    """Best phase in [0, period) and mean onset strength on the beat grid."""
    n = len(onset)
    p = period * fps
    K = int((n - 2) / p)
    if K < 4:
        return -1.0, 0.0
    phases = np.arange(0.0, period, phase_step)
    ks = np.arange(K, dtype=np.float64)
    idx = (phases[:, None] + ks[None, :] * period) * fps
    vals = np.interp(idx.ravel(), np.arange(n), onset).reshape(idx.shape)
    score = vals.mean(axis=1)
    j = int(np.argmax(score))
    return float(score[j]), float(phases[j])


def _fit_period_phase(onset: np.ndarray, fps: float, seed_period: float):
    """Local refinement of (period, phase) around an autocorrelation seed."""
    best = (-1.0, float(seed_period), 0.0)
    span = min(0.008, max(0.002, 0.015 * seed_period))
    for P in np.linspace(seed_period - span, seed_period + span, 17):
        P = float(P)
        if P < 0.30 or P > 0.95:
            continue
        sc, ph = _comb_score(onset, fps, P, phase_step=0.002)
        if sc > best[0]:
            best = (sc, P, ph)
    if best[0] < 0:
        return best
    # polish the period very locally with a fine phase grid
    refined = (-1.0, best[1], best[2])
    for P in np.linspace(best[1] - 0.001, best[1] + 0.001, 9):
        sc, ph = _comb_score(onset, fps, float(P), phase_step=0.0005)
        if sc > refined[0]:
            refined = (sc, float(P), ph)
    return refined


def detect_beats(song: np.ndarray, sr: int = SR) -> dict:
    """Detect beat period / phase (seconds) from the decoded song.

    Always returns a usable dict; falls back to 118 BPM / 0.13 s when the
    audio is too short, featureless or the confidence is low.
    """
    fb_bpm = round(60.0 / FALLBACK_BEAT_PERIOD, 2)
    info = {
        "beatPeriod": round(FALLBACK_BEAT_PERIOD, 6),
        "beatOffset": FALLBACK_BEAT_OFFSET,
        "bpm": fb_bpm,
        "barPeriod": round(240.0 / fb_bpm, 6),
        "confidence": 0.0,
        "acPeak": 0.0,
        "fallback": True,
        "error": None,
    }
    try:
        mono = song.mean(axis=1)
        onset, fps = _onset_envelope(mono, sr)
        if onset is None:
            info["error"] = "onset envelope vacío"
            return info
        ac = _autocorr(onset)
        lo = int(math.ceil(0.34 * fps))
        hi = min(int(math.floor(0.86 * fps)), len(ac) - 2)
        if hi <= lo + 2:
            info["error"] = "audio demasiado corto para autocorrelación"
            return info
        ac_s = uniform_filter1d(ac, size=3, mode="nearest")
        peaks = [
            (float(ac_s[L]), int(L))
            for L in range(lo, hi + 1)
            if ac_s[L] >= ac_s[L - 1] and ac_s[L] >= ac_s[L + 1]
        ]
        peaks.sort(reverse=True)
        if not peaks:
            info["error"] = "sin picos de autocorrelación en 0.34–0.86 s"
            return info

        # Seeds: strongest ac peaks + their double/half multiples (octave guards).
        seeds: list[int] = []
        for _v, L in peaks[:3]:
            for c in (L, L // 2, L * 2):
                if lo <= c <= hi and c not in seeds:
                    seeds.append(c)

        results = []
        for L in seeds:
            P0 = _parabolic_peak(ac_s, L) / fps
            P0 = float(np.clip(P0, 0.34, 0.86))
            sc, P, ph = _fit_period_phase(onset, fps, P0)
            if sc > 0 and 0.34 <= P <= 0.86:
                results.append({"score": float(sc), "period": float(P), "phase": float(ph), "seed": int(L)})
        if not results:
            info["error"] = "ajuste de rejilla fallido"
            return info
        results.sort(key=lambda r: r["score"], reverse=True)
        best = results[0]
        # Octave guard: prefer the double-time beat (half period) when its grid
        # fits almost as well (strong off-beats get picked up by the shorter lag).
        for r in results:
            if r["period"] < best["period"] * 0.75 and abs(best["period"] / r["period"] - 2.0) < 0.08:
                if r["score"] >= 0.82 * best["score"]:
                    best = r
                    break

        ac_peak = float(ac_s[int(round(best["seed"]))])
        P = float(best["period"])
        ph = float(best["phase"])
        info["confidence"] = round(float(best["score"]), 4)
        info["acPeak"] = round(ac_peak, 4)
        info["candidates"] = [
            {"period": round(r["period"], 6), "phase": round(r["phase"], 4), "score": round(r["score"], 4)}
            for r in results[:4]
        ]
        if best["score"] < 0.42 or ac_peak < 0.05:
            info["error"] = f"confianza baja (score={best['score']:.3f}, ac={ac_peak:.3f})"
            return info
        if not (0.34 <= P <= 0.86):
            info["error"] = "periodo fuera de rango"
            return info

        P6 = round(P, 6)
        off = round(ph, 4)
        if off >= P6:
            off = round(off % P6, 4)
        bpm = round(60.0 / P6, 2)
        info.update({
            "beatPeriod": P6,
            "beatOffset": off,
            "bpm": bpm,
            "barPeriod": round(240.0 / bpm, 6),
            "fallback": False,
        })
        return info
    except Exception as e:  # noqa: BLE001
        info["error"] = f"{type(e).__name__}: {str(e)[:160]}"
        return info


# ---------------------------------------------------------------------------
# Cached neural TTS lines (no network at runtime)
# ---------------------------------------------------------------------------
def load_tts_lines(voice_dir: Path):
    missing = [f"{ln['id']}.mp3" for ln in SPEECH_LINES
               if not (voice_dir / f"{ln['id']}.mp3").exists() or (voice_dir / f"{ln['id']}.mp3").stat().st_size < 500]
    if missing:
        raise SystemExit(
            f"[tts] Faltan voces TTS cacheadas en {voice_dir}: {', '.join(missing)}. "
            "Se requieren sp1.mp3..sp6.mp3 (no se sintetiza TTS en tiempo de ejecución)."
        )
    lines = []
    for line in SPEECH_LINES:
        v = VOICES[line["who"]]
        path = voice_dir / f"{line['id']}.mp3"
        x = decode_audio(path, SR, mono=True)
        if len(x) < int(0.05 * SR):
            raise SystemExit(f"[tts] {path.name} está vacío o no se pudo decodificar.")
        x = trim_silence(x, SR)
        x = fade(x, SR, 8, 45)
        peak = np.max(np.abs(x)) or 1.0
        x = x / peak * 0.86 * v["gain"]
        # gentle high-pass to remove rumble and keep narration defined
        sos = butter(2, 90, "highpass", fs=SR, output="sos")
        x = sosfilt(sos, x)
        lines.append({"line": line, "audio": x, "pan": v["pan"], "dur": len(x) / SR})
    return lines


def schedule_speech(lines, duration: float, b1: float, last_song_end: float):
    """Place 4 intro lines before b1 and 2 farewell lines in the outro."""
    intro = [l for l in lines if l["line"]["section"] == "intro"]
    outro = [l for l in lines if l["line"]["section"] == "outro"]

    # ---------------- Intro: [0.55, b1 - 0.95] ----------------
    t = 0.55
    available = max(0.5, (b1 - 0.95) - t)
    sum_intro = sum(l["dur"] for l in intro)
    gap_intro = 0.26
    total = sum_intro + gap_intro * max(0, len(intro) - 1)
    stretch = 1.0
    if total > available:
        # shrink gaps toward 0.10 first, then compress the speech
        gap_intro = 0.10
        total = sum_intro + gap_intro * max(0, len(intro) - 1)
        if total > available:
            stretch = max(0.60, available / total)
    for l in intro:
        l["start"] = round(t, 3)
        l["end"] = round(t + l["dur"] * stretch, 3)
        l["tempo"] = stretch
        t += l["dur"] * stretch + gap_intro

    # ---------------- Outro: before endCardStart - 0.3 ----------------
    end_card_start = duration - 4.15
    limit = end_card_start - 0.3
    gap_outro = 0.34
    total_outro = sum(l["dur"] for l in outro) + gap_outro * max(0, len(outro) - 1)
    start = max(last_song_end + 0.95, limit - total_outro)
    stretch_o = 1.0
    if start + total_outro > limit:
        stretch_o = float(np.clip((limit - start) / total_outro, 0.65, 1.0))
    t = start
    for l in outro:
        l["start"] = round(t, 3)
        l["end"] = round(t + l["dur"] * stretch_o, 3)
        l["tempo"] = stretch_o
        t += l["dur"] * stretch_o + gap_outro
    return lines


def place_tts(lines, total_samples: int, tmp_dir: Path):
    """Place TTS on the stereo bus (equal-power pan) + ffmpeg atempo if needed."""
    bus = np.zeros((total_samples, 2), dtype=np.float64)
    for l in lines:
        x = l["audio"]
        tempo = float(l.get("tempo", 1.0) or 1.0)
        if abs(tempo - 1.0) > 0.005:
            # "tempo" is a compression factor (< 1 = shorter): end = start + dur*tempo.
            # ffmpeg atempo > 1 speeds up / shortens, so use atempo = 1/tempo.
            ff_tempo = 1.0 / tempo
            tmp_in = tmp_dir / f"_sp_{l['line']['id']}.wav"
            tmp_out = tmp_dir / f"_sp_{l['line']['id']}_t.wav"
            sf.write(tmp_in, x.astype(np.float32), SR, subtype="FLOAT")
            run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp_in), "-filter:a", f"atempo={ff_tempo:.6f}", str(tmp_out)])
            x = decode_audio(tmp_out, SR, mono=True)
            tmp_in.unlink(missing_ok=True)
            tmp_out.unlink(missing_ok=True)
        l["dur_placed"] = len(x) / SR
        st = pan_mono_to_stereo(x, l["pan"])
        s0 = int(round(l["start"] * SR))
        if s0 < total_samples:
            s1 = min(total_samples, s0 + len(st))
            bus[s0:s1] += st[: s1 - s0]
        l["end"] = round(l["start"] + l["dur_placed"], 3)
    return bus


# ---------------------------------------------------------------------------
# SFX (sparkles, pops, counting bells) synthesized with numpy
# ---------------------------------------------------------------------------
def sfx_chime(freq: float, dur: float = 0.9, amp: float = 0.1) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    env = np.exp(-t * 5.2)
    w = (
        np.sin(2 * np.pi * freq * t)
        + 0.32 * np.sin(2 * np.pi * freq * 2.76 * t)
        + 0.16 * np.sin(2 * np.pi * freq * 5.4 * t)
        + 0.1 * np.sin(2 * np.pi * freq * 2.0 * t)
    ) * env
    w[: int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))
    return w * amp


def sfx_pop(freq: float = 480.0, amp: float = 0.12) -> np.ndarray:
    dur = 0.16
    t = np.arange(int(dur * SR)) / SR
    f = freq * (1 + 1.8 * (t / dur) ** 0.6)
    phase = 2 * np.pi * np.cumsum(f) / SR
    env = np.exp(-t * 26) * (1 - np.exp(-t * 900))
    return np.sin(phase) * env * amp


def sfx_sparkle(freqs, spacing=0.075, amp=0.075, dur=1.1, pan_shift=0.25):
    total = int((dur + spacing * len(freqs)) * SR)
    out = np.zeros((total, 2))
    for i, f in enumerate(freqs):
        w = sfx_chime(f, dur, amp)
        s0 = int(i * spacing * SR)
        pan = pan_shift * (1 if i % 2 else -1)
        ang = (pan + 1) * math.pi / 4
        seg = w[: total - s0]
        out[s0:s0 + len(seg), 0] += seg * math.cos(ang)
        out[s0:s0 + len(seg), 1] += seg * math.sin(ang)
    return out


def build_sfx(total_samples: int, duration: float, bounds: list[float], sections: list[dict], events: dict):
    bus = np.zeros((total_samples, 2))
    sfx_events: list[dict] = []

    def put(t, mono, pan=0.0, name="sfx"):
        s0 = int(round(t * SR))
        if s0 >= total_samples:
            return
        s0 = max(0, s0)
        if mono.ndim == 1:
            ang = (pan + 1) * math.pi / 4
            st = np.stack([mono * math.cos(ang), mono * math.sin(ang)], axis=1)
        else:
            st = mono
        s1 = min(total_samples, s0 + len(st))
        bus[s0:s1] += st[: s1 - s0]
        sfx_events.append({"t": round(float(t), 3), "type": name})

    C6, D6, E6, G6, C7, E7 = 1046.5, 1174.66, 1318.51, 1567.98, 2093.0, 2637.02

    # sparkle arpeggio at the very beginning
    put(0.22, sfx_sparkle([C6, E6, G6, C7], spacing=0.09, amp=0.085), name="sparkle")

    # section boundaries: soft pop for verse/chorus entrances, sparkle for
    # bridge, final chorus and outro
    pop_specs = {"verse1": (420.0, 0.09), "chorus1": (480.0, 0.10), "verse2": (440.0, 0.10), "chorus2": (460.0, 0.09)}
    sparkle_specs = {
        "bridge": ([E6, G6, C7], 0.07, 0.06, 0.8),
        "chorus3": ([C6, D6, E6, G6, C7, E7], 0.065, 0.08, 1.0),
        "outro": ([G6, C7], 0.07, 0.06, 0.8),
    }
    for i, b in enumerate(bounds):
        target = sections[i + 1]["id"] if i + 1 < len(sections) else None
        tb = min(float(b) - 0.06, duration - 1.0)
        tb = max(0.0, tb)
        if target in pop_specs:
            f, amp = pop_specs[target]
            put(tb, sfx_pop(f, amp), name="pop")
        else:
            freqs, sp, amp, dur = sparkle_specs.get(target, ([E6, G6, C7], 0.07, 0.06, 0.8))
            put(tb, sfx_sparkle(freqs, spacing=sp, amp=amp, dur=dur), name="sparkle")

    # counting bells on "uno, dos, tres" x2 (C5-E5-G5, then C6-E6-G6)
    bells = events.get("countBells", [])[:6]
    for k, t in enumerate(bells):
        notes = [523.25, 659.25, 783.99] if k < 3 else [1046.5, 1318.51, 1567.98]
        put(float(t), sfx_chime(notes[k % 3], 0.55, 0.055), pan=(-0.2 + 0.2 * (k % 3)), name="bell")

    # freeze chime at "congelar"
    fz = events["freeze"]
    put(float(fz["hit"]), sfx_sparkle([C7, G6, E6, C6], spacing=0.055, amp=0.075, dur=1.3, pan_shift=0.35), name="freeze")

    # tiny pops at the three claps
    for t in events.get("claps", [])[:3]:
        put(float(t), sfx_pop(900, 0.04), name="pop")

    # final sparkle after the farewell
    t_fin = duration - 2.3
    if t_fin < 0:
        t_fin = max(0.0, duration - 1.3)
    put(t_fin, sfx_sparkle([C6, E6, G6, C7, E7], spacing=0.11, amp=0.07, dur=1.4), name="sparkle")
    return bus, sfx_events


# ---------------------------------------------------------------------------
# Lyrics -> song lines, sections, events
# ---------------------------------------------------------------------------
def build_song_lines(all_lines: list[str], times, duration: float) -> list[dict]:
    """Convert per-token aligned times into 30 song line objects (2-decimals)."""
    out: list[dict] = []
    k = 0
    prev_e = 0.0
    for idx, text in enumerate(all_lines):
        toks = text.split()
        words = []
        for t in toks:
            s_raw, e_raw = times[k]
            k += 1
            s = round(max(float(s_raw), prev_e, 0.0), 2)
            if s > duration - 0.07:
                s = round(max(prev_e, duration - 0.07), 2)
            e = round(max(float(e_raw), s + 0.06), 2)
            if e > duration - 0.01:
                e = round(duration - 0.01, 2)
                if e < s + 0.06:
                    s = round(max(prev_e, e - 0.06), 2)
                    e = round(max(e, s + 0.06), 2)
            words.append({"t": t, "s": s, "e": e})
            prev_e = e
        out.append({
            "id": f"l{idx + 1:02d}",
            "kind": "song",
            "section": GROUP_OF_LINE[idx],
            "who": "both",
            "text": text,
            "start": words[0]["s"],
            "end": words[-1]["e"],
            "words": words,
        })
    return out


def compute_boundaries(song_lines: list[dict], duration: float) -> list[float]:
    """7 internal section boundaries (unrounded seconds)."""
    sB = float(song_lines[0]["start"])
    hi = sB - 0.35
    lo = min(6.0, hi)
    b1 = min(max(sB - 0.85, lo), hi)
    bounds = [b1]
    groups = [rng for (_sid, _lbl, _scene, rng) in SECTION_DEFS if rng]
    for (a0, a1), (c0, c1) in zip(groups[:-1], groups[1:]):
        eA = float(song_lines[a1 - 1]["end"])      # last sung word end of group
        sBn = float(song_lines[c0]["start"])       # first word start of next group
        if sBn - eA < 0.4:
            b = (eA + sBn) / 2.0
        else:
            b = min(max((eA + sBn) / 2.0, eA + 0.15), sBn - 0.15)
        bounds.append(b)

    # strictly increasing and within (0, duration - 6)
    n = len(bounds)
    eps = 0.05
    max_last = max(0.5, duration - 6.0)
    out: list[float] = []
    prev = 0.2
    for i, b in enumerate(bounds):
        lo_i = prev + eps
        hi_i = max_last - (n - 1 - i) * 0.02
        if lo_i > max_last - 0.01:
            b2 = prev + 0.01
        else:
            b2 = min(max(float(b), lo_i), max(hi_i, lo_i))
        out.append(b2)
        prev = b2
    return out


def build_sections(bounds: list[float], duration: float, labels: dict | None, env_shift: int = 0):
    bounds_r = [round(float(b), 3) for b in bounds]
    labels = labels if isinstance(labels, dict) else {}
    sections = []
    for i, (sid, default_label, _scene, _rng) in enumerate(SECTION_DEFS):
        label = labels.get(sid)
        label = str(label).strip() if isinstance(label, str) else ""
        if not label:
            label = default_label
        start = 0.0 if i == 0 else bounds_r[i - 1]
        end = round(float(duration), 3) if i == len(SECTION_DEFS) - 1 else bounds_r[i]
        scene = SCENE_ORDER[(i + env_shift) % len(SCENE_ORDER)]
        sections.append({"id": sid, "label": label, "scene": scene, "start": start, "end": end})
    return sections, bounds_r


def build_events(song_lines: list[dict], palette: dict, duration: float) -> dict:
    """Timeline events (all times rounded to 3 decimals) derived from the lyrics."""
    bridge = song_lines[16:22]
    verse2 = song_lines[8:12]

    # ---------------- countBells: words 0,1,2 of bridge lines 0 and 1 ----------------
    count_bells: list[float] = []
    for ln in bridge[:2]:
        ws = ln["words"][:3]
        if len(ws) == 3:
            count_bells.extend(float(w["s"]) for w in ws)
        else:
            span = float(ln["end"] - ln["start"])
            for k in range(3):
                count_bells.append(float(ln["start"]) + span * (k + 0.5) / 3.0)
    count_bells = [_r3(t) for t in count_bells[:6]]
    while len(count_bells) < 6:
        count_bells.append(count_bells[-1] if count_bells else 0.0)

    # ---------------- claps: "clac" words in bridge line 2 (first 3) ----------------
    b2 = bridge[2]
    claps = [_r3(w["s"]) for w in b2["words"] if re.search(r"clac", norm_token(w["t"]))][:3]
    if len(claps) < 3:
        st, en = float(b2["start"]), float(b2["end"])
        claps = [_r3(st + (en - st) * (k + 1) / 4.0) for k in range(3)]

    # ---------------- freeze: bridge line 3 -> word "congelar"; ends at line 4 start ----------------
    b3 = bridge[3]
    f_start = float(b3["start"])
    f_end = float(bridge[4]["start"])
    hit_words = [float(w["s"]) for w in b3["words"] if "congelar" in norm_token(w["t"])]
    hit = hit_words[0] if hit_words else f_start + 0.55 * float(b3["end"] - b3["start"])
    f_start = max(0.0, min(f_start, duration - 0.3))
    if f_end <= f_start + 0.12 or f_end > duration:
        f_end = hit + 1.2
    f_end = min(max(f_end, f_start + 0.12), duration)
    hit = max(f_start + 0.05, min(hit, f_end - 0.05))
    freeze = {"start": _r3(f_start), "hit": _r3(hit), "end": _r3(f_end)}

    # ---------------- colours ----------------
    bubbles = [str(c) for c in (palette.get("bubbles") or []) if isinstance(c, str) and c.strip()]
    if not bubbles:
        bubbles = list(DEFAULT_BUBBLES)

    def scan_colors(line_pairs):
        found = []
        for gi, ln in line_pairs:
            for w in ln["words"]:
                hitc = COLOR_MAP.get(norm_token(w["t"]))
                if hitc:
                    found.append({"gi": gi, "t": float(w["s"]), "hex": hitc[0], "name": hitc[1]})
        found.sort(key=lambda e: e["t"])
        return found

    def filler_colors(used_hex: list[str], count: int) -> list[str]:
        used = {h.lower() for h in used_hex}
        pool = [h for h in bubbles if h.lower() not in used] or list(bubbles)
        return [pool[k % len(pool)] for k in range(count)]

    # verse2Colors: scan verse2, pad to >= 3 with start of remaining verse2 lines, max 6
    v2_pairs = [(8 + k, verse2[k]) for k in range(4)]
    real = scan_colors(v2_pairs)
    v2_events = [{"t": _r3(e["t"]), "hex": e["hex"], "name": e["name"]} for e in real[:6]]
    lines_with_event = {e["gi"] for e in real}
    if len(v2_events) < 3:
        need = 3 - len(v2_events)
        fill_times = []
        for gi, ln in v2_pairs:
            if len(fill_times) >= need:
                break
            if gi in lines_with_event:
                continue
            fill_times.append((float(ln["start"]), gi))
        # fallback if every verse2 line already had a real event (cannot happen
        # while len(v2_events) < 3, but keep it safe)
        if len(fill_times) < need:
            for gi, ln in v2_pairs:
                if len(fill_times) >= need:
                    break
                fill_times.append((float(ln["start"]) + 0.02, gi))
        cols = filler_colors([e["hex"] for e in v2_events], len(fill_times))
        for (t, _gi), c in zip(fill_times, cols):
            v2_events.append({"t": _r3(t), "hex": c, "name": "color"})
        v2_events.sort(key=lambda e: e["t"])
    verse2_colors = v2_events[:6]

    # bridgeColors: scan bridge lines 4..5 (topic lines), pad to >= 3, max 4
    br_pairs = [(20, bridge[4]), (21, bridge[5])]
    real_b = scan_colors(br_pairs)
    br_events = [{"t": _r3(e["t"]), "hex": e["hex"], "name": e["name"]} for e in real_b[:4]]
    if len(br_events) < 3:
        l4, l5 = bridge[4], bridge[5]
        w5 = l5["words"]
        if w5:
            mid_word = w5[min(len(w5) // 2, len(w5) - 1)]
            t3 = float(mid_word["s"])
        else:
            t3 = float(l5["start"]) + 0.5 * float(l5["end"] - l5["start"])
        filler_times = [float(l4["start"]), float(l5["start"]), t3]
        need = 3 - len(br_events)
        cols = filler_colors([e["hex"] for e in br_events], need)
        for t, c in zip(filler_times[:need], cols):
            br_events.append({"t": _r3(t), "hex": c, "name": "color"})
        br_events.sort(key=lambda e: e["t"])
    bridge_colors = br_events[:4]

    return {
        "countBells": count_bells,
        "claps": claps,
        "freeze": freeze,
        "verse2Colors": verse2_colors,
        "bridgeColors": bridge_colors,
    }


def build_segs(song_lines: list[dict], tts_lines: list[dict], duration: float) -> list[dict]:
    """Merge song + speech lines, sort by start, round speech words, add linger."""
    segs: list[dict] = [dict(ln) for ln in song_lines]
    for l in tts_lines:
        raw = l["line"]
        toks = re.findall(r"[^\s]+", raw["text"])
        weights = np.array([max(1, len(re.sub(r"[^\wáéíóúüñÁÉÍÓÚÜÑ]", "", w))) for w in toks], dtype=float) + 0.6
        start, end = float(l["start"]), float(l["end"])
        total = float(weights.sum()) or 1.0
        words = []
        acc = 0.0
        for w, wt in zip(toks, weights):
            s = start + (acc / total) * (end - start)
            acc += wt
            e = start + (acc / total) * (end - start)
            words.append({"t": w, "s": round(s, 2), "e": round(e, 2)})
        segs.append({
            "id": raw["id"], "kind": "speech", "section": raw["section"], "who": raw["who"],
            "text": raw["text"], "start": round(start, 2), "end": round(end, 2), "words": words,
        })
    segs.sort(key=lambda x: (x["start"], 0 if x["kind"] == "song" else 1))

    # Let each subtitle linger slightly into the gap, never overlapping the next one.
    for i, ln in enumerate(segs):
        if ln["kind"] == "song":
            last_e = float(ln["words"][-1]["e"])
            if i + 1 < len(segs):
                nxt = float(segs[i + 1]["start"])
                gap = nxt - last_e
                max_end = nxt - 0.04
                if gap > 0.9:
                    ext = 0.70 if segs[i + 1]["kind"] == "speech" else 0.38
                else:
                    ext = 0.04
                end = min(max_end, max(last_e + 0.05, last_e + ext))
                if end < last_e:
                    end = max(last_e, max_end) if max_end >= last_e else max_end
                ln["end"] = round(end, 2)
            else:
                # very last line of the song (no following speech): let it linger up to +0.7 s
                max_end = min(duration - 0.1, last_e + 0.7)
                ln["end"] = round(max(min(last_e, max_end), min(max_end, last_e + 0.7)), 2)
        else:
            if i + 1 < len(segs):
                nxt = float(segs[i + 1]["start"])
                ln["end"] = round(min(nxt - 0.04, float(ln["end"])), 2)
    return segs


# ---------------------------------------------------------------------------
# Mix, master, envelope
# ---------------------------------------------------------------------------
def mix_master(song: np.ndarray, speech_bus: np.ndarray, sfx_bus: np.ndarray):
    n = len(song)
    # Side-chain envelope from the speech bus (smoothed rectification).
    level = np.max(np.abs(speech_bus), axis=1)
    beta = math.exp(-1.0 / (0.075 * SR))
    env = lfilter([1 - beta], [1, -beta], level)
    env = lfilter([1 - beta], [1, -beta], env)
    p95 = np.percentile(env[env > 1e-4], 95) if np.any(env > 1e-4) else 1.0
    duck = np.clip(env / (p95 + 1e-9), 0, 1) ** 0.75
    duck = np.clip(duck * 1.15, 0, 1)
    music_gain = 0.78 * (1.0 - 0.52 * duck)
    # tiny dip at the very start/end for clean fades
    fade_n = min(int(0.9 * SR), n)
    music_gain[:fade_n] *= np.linspace(0.0, 1.0, fade_n) ** 0.7
    out_n = min(int(1.6 * SR), n)
    music_gain[-out_n:] *= np.linspace(1.0, 0.0, out_n) ** 1.2

    mix = song * music_gain[:, None] + speech_bus + sfx_bus * 0.95
    # soft-knee safety limiter
    peak = float(np.max(np.abs(mix)))
    print(f"[mix] pre-limiter peak {20 * math.log10(peak + 1e-9):.2f} dBFS, "
          f"music {20 * math.log10(rms(song) * 0.78):.1f} dBFS RMS, "
          f"speech {20 * math.log10(rms(speech_bus[np.any(speech_bus, axis=1)]) if np.any(speech_bus) else 1.0):.1f} dBFS RMS",
          flush=True)
    if peak > 0.98:
        mix = np.tanh(mix * 1.05) / np.tanh(1.05) * 0.98
    return np.clip(mix, -1.0, 1.0), duck, music_gain


def master_file(pre_wav: Path, out_wav: Path, out_mp3: Path):
    """Loudness-normalise to -15 LUFS and export WAV + MP3."""
    print("[master] loudnorm I=-15 LUFS, TP=-1.5 dBTP", flush=True)
    run([
        "ffmpeg", "-y", "-v", "error", "-i", str(pre_wav),
        "-af", "loudnorm=I=-15:TP=-1.5:LRA=11:linear=true",
        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
    ])
    run([
        "ffmpeg", "-y", "-v", "error", "-i", str(out_wav),
        "-codec:a", "libmp3lame", "-b:a", "256k", str(out_mp3),
    ])
    print(f"[master] wrote {out_wav.name} {out_wav.stat().st_size / 1e6:.1f} MB and "
          f"{out_mp3.name} {out_mp3.stat().st_size / 1e6:.1f} MB", flush=True)


def build_envelope(song: np.ndarray, tts_lines: list[dict], segs: list[dict], duration: float) -> list[float]:
    """50 Hz lip-sync envelope (same logic as the original build_audio.py)."""
    n_frames = int(math.ceil(duration * ENV_HZ)) + 1

    # a) Sung energy: speech band of the AI song, gated to sung intervals.
    mono = song.mean(axis=1)
    sos = butter(4, [260, 3600], "bandpass", fs=SR, output="sos")
    band = sosfiltfilt(sos, mono)
    hop = SR // ENV_HZ
    win = int(SR * 0.03)
    rms_frames = np.zeros(n_frames)
    for i in range(n_frames):
        c = min(len(band) - 1, int(i * hop))
        a = max(0, c - win // 2)
        b = min(len(band), c + win // 2)
        rms_frames[i] = np.sqrt(np.mean(band[a:b] ** 2) + 1e-12)

    song_lines = [ln for ln in segs if ln["kind"] == "song"]
    mask_song = np.zeros(n_frames, dtype=bool)
    for ln in song_lines:
        i0 = int(ln["start"] * ENV_HZ)
        i1 = min(n_frames, int((ln["words"][-1]["e"] + 0.08) * ENV_HZ))
        if i1 > i0:
            mask_song[max(0, i0):i1] = True
    vals = rms_frames[mask_song]
    p90 = np.percentile(vals, 90) if len(vals) else 1.0
    env_song = np.clip((rms_frames / (p90 + 1e-9) - 0.16) / 0.84, 0, 1) ** 0.82

    env = np.zeros(n_frames)
    env[mask_song] = env_song[mask_song]

    # b) Speech energy: reconstructed from placed TTS lines (mapped across their
    #    placed span), per-frame RMS; clears song leakage inside spoken lines.
    for l in tts_lines:
        i0 = max(0, int((l["start"] - 0.02) * ENV_HZ))
        i1 = min(n_frames, int((l["end"] + 0.05) * ENV_HZ))
        n = i1 - i0
        if n <= 0:
            continue
        x = l["audio"]
        idx = np.linspace(0, len(x) - 1, n * hop).astype(int)
        seg = x[idx]
        for k in range(n):
            a = k * hop
            b = min(len(seg), a + win)
            env[i0 + k] = min(1.0, np.sqrt(np.mean(seg[a:b] ** 2) + 1e-12) / 0.16)
        env[i0:i1] = np.clip(env[i0:i1], 0, 1) ** 0.8
        mask_song[i0:i1] = False

    # c) Smooth attack / release (deterministic, causal) and zero outside active regions.
    active = np.zeros(n_frames, dtype=bool)
    for ln in segs:
        i0 = max(0, int((ln["start"] - 0.03) * ENV_HZ))
        i1 = min(n_frames, int((ln["end"] + 0.04) * ENV_HZ))
        if i1 > i0:
            active[i0:i1] = True
    out = np.zeros(n_frames)
    prev = 0.0
    a_att, a_rel = 0.55, 0.14
    for i in range(n_frames):
        target = env[i] if active[i] else 0.0
        if target > prev:
            prev = prev + a_att * (target - prev)
        else:
            prev = prev + a_rel * (target - prev)
        out[i] = prev if active[i] else 0.0
    out = np.clip(out, 0, 1)
    return [round(float(v), 3) for v in out]


# ---------------------------------------------------------------------------
# Metadata builders
# ---------------------------------------------------------------------------
def build_theme(episode: dict) -> dict:
    pal = episode.get("palette") or {}
    if not isinstance(pal, dict):
        pal = {}

    def pick(key, default):
        v = pal.get(key, default)
        return list(v) if isinstance(v, list) else v

    return {
        "mood": episode.get("mood") or pal.get("id") or "",
        "bg": pick("bg", []),
        "fog": pick("fog", "#ffe0c2"),
        "bubbles": pick("bubbles", []),
        "accent": pick("accent", "#ff7a59"),
        "ink": pick("ink", "#5a2340"),
        "hemi": pick("hemi", []),
        "dir": pick("dir", []),
        "exposure": pick("exposure", 1.0),
        "decor": episode.get("decor") or "",
    }


def build_song_json(
    episode: dict,
    beat: dict,
    duration: float,
    envelope: list[float],
    sections: list[dict],
    segs: list[dict],
    events: dict,
    sfx_events: list[dict],
    alignment: dict,
) -> dict:
    end_card = episode.get("endCard") if isinstance(episode.get("endCard"), dict) else {}
    seed = episode.get("seed")
    return {
        "episodeId": episode.get("id") or episode.get("episodeId") or "",
        "seed": seed,
        "title": episode.get("songTitle") or "",
        "videoTitle": episode.get("videoTitle") or "",
        "topic": episode.get("topic") or "",
        "topicTag": episode.get("topicTag") or "",
        "topicEmoji": episode.get("topicEmoji") or "",
        "subtitle": SUBTITLE,
        "language": "es",
        "bpm": beat["bpm"],
        "beatPeriod": beat["beatPeriod"],
        "beatOffset": beat["beatOffset"],
        "barPeriod": round(4.0 * 60.0 / beat["bpm"], 6),
        "duration": round(duration, 3),
        "envelopeHz": ENV_HZ,
        "envelope": envelope,
        "audio": {"src": "/assets/final_mix.mp3", "wav": "/assets/final_mix.wav", "source": "/assets/song.json"},
        "titleEyebrow": TITLE_EYEBROW,
        "titleSub": TITLE_SUB,
        "endCard": {
            "thanks": str(end_card.get("thanks", "¡Gracias por cantar con Lumi y Toto!")),
            "sub": str(end_card.get("sub", "")),
            "likeSubscribe": str(end_card.get("likeSubscribe", "¡No olvides darle like y suscribirte para más aventuras de Lumi y Toto!")),
        },
        "theme": build_theme(episode),
        "sceneOrder": list(SCENE_ORDER),
        "sections": sections,
        "lines": segs,
        "events": events,
        "sfx": sfx_events,
        "alignment": {
            "method": alignment.get("method"),
            "model": alignment.get("model"),
            "coverage": alignment.get("coverage"),
            "error": alignment.get("error"),
        },
        "sources": {
            "sungSong": {
                "provider": "BlueMetal Music API (AI music generation)",
                "originalTempoBpm": beat["bpm"],
                "seed": str(seed if seed is not None else ""),
            },
            "spokenVoice": {
                "provider": "Microsoft Edge neural TTS (edge-tts)",
                "lumi": VOICES["lumi"]["voice"],
                "toto": VOICES["toto"]["voice"],
            },
            "sfx": "numpy synthesized chimes/pops",
        },
    }


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------
def load_episode(path: Path) -> tuple[dict, list[str], dict]:
    if not path.exists():
        raise SystemExit(f"No existe --episode: {path}")
    try:
        episode = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception as e:  # noqa: BLE001
        raise SystemExit(f"No se pudo leer --episode ({path}): {e}")
    if not isinstance(episode, dict):
        raise SystemExit("--episode debe contener un objeto JSON de episodio.")
    lyrics = episode.get("lyrics")
    if not isinstance(lyrics, dict):
        raise SystemExit("El episodio no tiene 'lyrics' (objeto con verse1/chorus/verse2/bridge/outro).")
    all_lines: list[str] = []
    for key in LYRIC_KEYS:
        vals = lyrics.get(key)
        if not isinstance(vals, list) or not vals:
            raise SystemExit(f"El episodio no tiene líneas en lyrics.{key}.")
        for v in vals:
            s = str(v).strip()
            if not s:
                raise SystemExit(f"Línea vacía en lyrics.{key}.")
            all_lines.append(s)
    if len(all_lines) != 30:
        raise SystemExit(
            f"Se esperaban 30 líneas de letra (verse1 4 + chorus 4 + verse2 4 + chorus 4 + bridge 6 + chorus 4 + outro 4) y hay {len(all_lines)}."
        )
    palette = episode.get("palette")
    if not isinstance(palette, dict):
        palette = {}
    return episode, all_lines, palette


def main(argv=None):
    t_start = time.time()
    ap = argparse.ArgumentParser(
        description="Lumi y Toto — pipeline de audio generalizado (mezcla, master, timeline y envelope)."
    )
    ap.add_argument("--episode", required=True, help="JSON con un objeto de episodio del catálogo")
    ap.add_argument("--song", required=True, help="WAV/MP3 de la canción completa generada por IA")
    ap.add_argument("--out", required=True, help="carpeta de salida (final_mix.wav/.mp3, song.json, audio_report.json)")
    ap.add_argument("--voice-dir", default=str(DEFAULT_VOICE_DIR), help="carpeta con sp1.mp3..sp6.mp3 (por defecto <repo>/assets/voice)")
    ap.add_argument("--model", default=None, help="modelo whisper (por defecto $WHISPER_MODEL o 'small', con caída a 'base')")
    ap.add_argument("--no-whisper", action="store_true", help="no usar whisper; reparto proporcional de la letra")
    ap.add_argument("--keep-intermediate", action="store_true", help="conservar _intermediate/ (premaster, etc.) dentro de --out")
    args = ap.parse_args(argv)

    episode, all_lines, palette = load_episode(Path(args.episode))
    song_path = Path(args.song)
    if not song_path.exists():
        raise SystemExit(f"No existe --song: {song_path}")
    out_dir = Path(args.out)
    voice_dir = Path(args.voice_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    work_dir = out_dir / "_intermediate"
    if work_dir.exists():
        shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    success = False
    try:
        timings: dict[str, float] = {}

        # ---------------- a) Decode song ----------------
        print(f"[song] decodificando {song_path.name} ...", flush=True)
        song = decode_audio(song_path, SR, mono=False)
        if song.ndim == 1:
            song = np.stack([song, song], axis=1)
        if len(song) < SR:
            raise SystemExit(f"La canción es demasiado corta ({len(song) / SR:.2f} s).")
        duration = len(song) / SR
        print(f"[song] {duration:.3f} s ({int(duration // 60)}:{duration % 60:04.1f}) @ {SR} Hz estéreo", flush=True)

        # ---------------- TTS cache (fail fast if missing) ----------------
        tts = load_tts_lines(voice_dir)
        print("[tts] voces cacheadas: " + ", ".join(f"{l['line']['id']}={l['dur']:.2f}s" for l in tts), flush=True)

        # ---------------- b) Beat detection ----------------
        t0 = time.time()
        beat = detect_beats(song)
        timings["beatSec"] = round(time.time() - t0, 2)
        print(f"[beat] bpm={beat['bpm']} beatPeriod={beat['beatPeriod']} beatOffset={beat['beatOffset']} "
              f"barPeriod={beat['barPeriod']} conf={beat['confidence']} ac={beat['acPeak']} "
              f"fallback={beat['fallback']} {beat.get('error') or ''}", flush=True)

        # ---------------- c) Lyrics alignment ----------------
        flat_tokens = [tok for line in all_lines for tok in line.split()]
        prompt = " ".join(all_lines)[:800]
        model_name = args.model or os.environ.get("WHISPER_MODEL") or "small"
        t0 = time.time()
        align = align_lyrics_to_audio(
            str(song_path), flat_tokens, duration, model_name=model_name, prompt=prompt,
            allow_models=not args.no_whisper,
        )
        timings["alignmentSec"] = round(time.time() - t0, 2)
        if len(align["times"]) != len(flat_tokens):
            raise SystemExit(f"align_lyrics devolvió {len(align['times'])} tiempos para {len(flat_tokens)} tokens.")
        print(f"[align] method={align['method']} model={align['model']} coverage={align['coverage']} "
              f"({timings['alignmentSec']:.1f}s) {align.get('error') or ''}", flush=True)

        # ---------------- d) Song lines, boundaries, sections ----------------
        song_lines = build_song_lines(all_lines, align["times"], duration)
        raw_bounds = compute_boundaries(song_lines, duration)
        sections, bounds = build_sections(raw_bounds, duration, episode.get("sectionLabels"), env_shift=int(episode.get("seed", 1)) % len(SCENE_ORDER))
        b1 = bounds[0]
        print("[sections] " + " | ".join(f"{s['id']} {s['start']:.2f}-{s['end']:.2f} ({s['scene']})" for s in sections), flush=True)

        # ---------------- e) Speech schedule + placement ----------------
        last_song_end = float(song_lines[-1]["end"])
        tts = schedule_speech(tts, duration, b1, last_song_end)
        for l in tts:
            print(f"[tts] {l['line']['id']} {l['line']['who']:4s} {l['start']:6.2f} -> {l['start'] + l['dur'] * l.get('tempo', 1.0):6.2f} "
                  f"(tempo {l.get('tempo', 1.0):.3f})  {l['line']['text']}", flush=True)
        speech_bus = place_tts(tts, len(song), work_dir)

        # ---------------- f) Lines (song + speech) with subtitle linger ----------------
        segs = build_segs(song_lines, tts, duration)

        # ---------------- g) Timeline events ----------------
        events = build_events(song_lines, palette, duration)

        # ---------------- h) SFX bus ----------------
        t0 = time.time()
        sfx_bus, sfx_events = build_sfx(len(song), duration, bounds, sections, events)
        timings["sfxSec"] = round(time.time() - t0, 2)

        # ---------------- i) Mix & master ----------------
        mix, _duck, _mg = mix_master(song, speech_bus, sfx_bus)
        premaster = work_dir / "final_premaster.wav"
        sf.write(premaster, mix, SR, subtype="PCM_24")
        final_wav = out_dir / "final_mix.wav"
        final_mp3 = out_dir / "final_mix.mp3"
        t0 = time.time()
        master_file(premaster, final_wav, final_mp3)
        timings["masterSec"] = round(time.time() - t0, 2)
        master_dur = ffprobe_duration(final_wav)
        print(f"[meta] master duration {master_dur:.3f} s", flush=True)

        # ---------------- j) Envelope @ 50 Hz ----------------
        t0 = time.time()
        envelope = build_envelope(song, tts, segs, master_dur)
        timings["envelopeSec"] = round(time.time() - t0, 2)
        print(f"[env] {len(envelope)} frames @ {ENV_HZ} Hz for {master_dur:.3f} s "
              f"(max {max(envelope) if envelope else 0})", flush=True)

        # ---------------- k) song.json + audio_report.json ----------------
        sections_meta = [dict(s) for s in sections]
        sections_meta[-1]["end"] = round(master_dur, 3)
        meta = build_song_json(episode, beat, master_dur, envelope, sections_meta, segs, events, sfx_events, align)
        song_json_path = out_dir / "song.json"
        song_json_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        # -------- checks / report --------
        by_id = {ln["id"]: ln for ln in segs}
        sp_ids = [ln["id"] for ln in segs if ln["kind"] == "speech"]
        intro_end = max((by_id[i]["end"] for i in sp_ids if i in ("sp1", "sp2", "sp3", "sp4")), default=0.0)
        outro_speech_end = max((by_id[i]["end"] for i in sp_ids if i in ("sp5", "sp6")), default=0.0)
        end_card_start = round(master_dur - 4.15, 3)
        words_mono = all(
            ln["words"][k + 1]["s"] >= ln["words"][k]["s"] - 1e-9
            and ln["words"][k + 1]["s"] >= ln["words"][k]["e"] - 0.011
            for ln in segs for k in range(len(ln["words"]) - 1)
        )
        sec_mono = all(
            sections_meta[i]["end"] == sections_meta[i + 1]["start"] and sections_meta[i]["end"] > sections_meta[i]["start"]
            for i in range(len(sections_meta) - 1)
        ) and sections_meta[-1]["end"] > sections_meta[-1]["start"]
        checks = {
            "sectionsCount": len(sections_meta),
            "sectionsContiguousMonotonic": bool(sec_mono),
            "sectionsStartZero": sections_meta[0]["start"] == 0.0,
            "sectionsEndAtDuration": sections_meta[-1]["end"] == round(master_dur, 3),
            "lineCount": len(segs),
            "songLineCount": sum(1 for ln in segs if ln["kind"] == "song"),
            "speechLineCount": sum(1 for ln in segs if ln["kind"] == "speech"),
            "linesSortedByStart": all(segs[i]["start"] <= segs[i + 1]["start"] for i in range(len(segs) - 1)),
            "wordsMonotonic": bool(words_mono),
            "introSpeechEnd": round(intro_end, 3),
            "introBoundaryB1": b1,
            "introSpeechOverrunPastB1": round(max(0.0, intro_end - b1), 3),
            "introSpeechWithinB1": bool(intro_end <= b1 + 1e-6),
            "outroSpeechEnd": round(outro_speech_end, 3),
            "endCardStart": end_card_start,
            "outroSpeechBeforeEndCard": bool(outro_speech_end <= end_card_start + 1e-6),
            "countBells": len(events["countBells"]),
            "claps": len(events["claps"]),
            "freezeSane": bool(events["freeze"]["start"] < events["freeze"]["hit"] < events["freeze"]["end"] <= round(master_dur, 3)),
            "verse2Colors": len(events["verse2Colors"]),
            "bridgeColors": len(events["bridgeColors"]),
            "envelopeFrames": len(envelope),
            "envelopeExpected": int(math.ceil(master_dur * ENV_HZ)) + 1,
            "envelopeMax": max(envelope) if envelope else 0.0,
        }

        report = {
            "episodeId": meta["episodeId"],
            "title": meta["title"],
            "duration": round(master_dur, 3),
            "songDecodedDuration": round(duration, 3),
            "songInput": str(song_path),
            "tempo": {
                "bpm": beat["bpm"], "beatPeriod": beat["beatPeriod"], "beatOffset": beat["beatOffset"],
                "barPeriod": beat["barPeriod"], "confidence": beat["confidence"], "acPeak": beat["acPeak"],
                "fallback": beat["fallback"], "error": beat.get("error"), "candidates": beat.get("candidates", []),
            },
            "alignment": {
                "method": align["method"], "model": align["model"], "coverage": align["coverage"],
                "error": align["error"], "promptChars": len(prompt), "heard": align.get("heard", ""),
            },
            "sections": sections_meta,
            "speech": [
                {"id": l["line"]["id"], "who": l["line"]["who"], "section": l["line"]["section"],
                 "start": l["start"], "end": l["end"], "scheduledEnd": l.get("end"), "durPlaced": round(l["dur_placed"], 3),
                 "tempo": round(float(l.get("tempo", 1.0)), 4)}
                for l in tts
            ],
            "lines": [
                {"id": ln["id"], "kind": ln["kind"], "section": ln["section"], "who": ln["who"],
                 "start": ln["start"], "end": ln["end"], "text": ln["text"]}
                for ln in segs
            ],
            "events": events,
            "sfx": {"count": len(sfx_events), "events": sfx_events},
            "envelope": {"hz": ENV_HZ, "frames": len(envelope), "nonzero": int(sum(1 for v in envelope if v > 0)),
                         "max": max(envelope) if envelope else 0.0},
            "files": {
                "wav": {"path": str(final_wav), "bytes": final_wav.stat().st_size},
                "mp3": {"path": str(final_mp3), "bytes": final_mp3.stat().st_size},
                "songJson": {"path": str(song_json_path), "bytes": song_json_path.stat().st_size},
                "report": {"path": str(out_dir / "audio_report.json")},
            },
            "checks": checks,
            "timingsSec": {**timings, "total": round(time.time() - t_start, 1)},
        }
        (out_dir / "audio_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"[meta] wrote {song_json_path.name}: {len(segs)} lines, {len(sections_meta)} sections, "
              f"envelope {len(envelope)} frames @ {ENV_HZ} Hz, {song_json_path.stat().st_size / 1024:.1f} KB", flush=True)
        print(f"[done] audio pipeline finished in {time.time() - t_start:.1f} s -> {out_dir}", flush=True)
        success = True
    finally:
        if not args.keep_intermediate:
            shutil.rmtree(work_dir, ignore_errors=True)
        elif not success:
            print(f"[warn] intermedios conservados en {work_dir}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
