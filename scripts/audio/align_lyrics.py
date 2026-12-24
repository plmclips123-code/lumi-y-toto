#!/usr/bin/env python
"""
Alineación de la letra cantada con el audio generado por IA (Lumi y Toto).

Usa faster-whisper (small/base/tiny en CPU, int8) para obtener marcas de
tiempo por palabra y después alinea esas palabras reconocidas con la letra
EXACTA del episodio mediante programación dinámica con coincidencia difusa.
Las palabras que el transcriptor no reconoce se interpolan entre las anclas
vecinas. Si faster-whisper no está disponible o falla, se usa una
distribución proporcional de respaldo para que el pipeline nunca se rompa.

API principal
-------------
    align_lyrics_to_audio(audio_path, flat_tokens, duration,
                          model_name='small', prompt=None, allow_models=True)
        -> {times: [(s, e), ...], method, model, coverage, error, heard}

Modelos: se prueba el solicitado (por defecto $WHISPER_MODEL o 'small'),
después 'base' y, si ninguno da cobertura suficiente, se cae a proporcional.

CLI
---
    python -X utf8 scripts/audio/align_lyrics.py <audio> <linea1|linea2|...> \
        [--model small] [--duration 0] [--prompt "..."] [--no-whisper]
"""
from __future__ import annotations

import argparse
import difflib
import json
import math
import os
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np

DEFAULT_MODEL = "small"
MIN_COVERAGE = 0.42          # cobertura mínima para aceptar la alineación
MIN_COVERAGE_SHORT = 0.50    # para letras muy cortas (<= 4 tokens)

# Caché de modelos cargados (evita recargar si se alinea más de una vez).
_MODEL_CACHE: dict[tuple[str, str, int, str], object] = {}


# ---------------------------------------------------------------------------
# Normalización y utilidades
# ---------------------------------------------------------------------------
def norm_token(text: str) -> str:
    """Minúsculas, sin acentos, sin puntuación: '¡Qué' -> 'que'."""
    s = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii").lower()
    return re.sub(r"[^a-z0-9]+", "", s)


def token_weight(word: str) -> float:
    """Peso aproximado de pronunciación de un token (en 'unidades de letra')."""
    n = len(norm_token(word))
    return max(1.0, n + 0.8)


def _sim(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    if len(a) >= 3 and len(b) >= 3 and (a.startswith(b[:3]) or b.startswith(a[:3])):
        base = 0.35
    else:
        base = 0.0
    return max(base, difflib.SequenceMatcher(None, a, b).ratio())


def _clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


# ---------------------------------------------------------------------------
# 1. Distribución proporcional (respaldo sin modelo)
# ---------------------------------------------------------------------------
def layout_proportional(tokens: list[str], duration: float) -> list[tuple[float, float]]:
    """Reparte todas las palabras, en orden, dentro de la ventana cantada estimada.

    The window (8.5 % .. 88.5 % of the duration) leaves room for the spoken
    greeting at the start and the farewell + end card at the end.
    """
    if not tokens:
        return []
    duration = max(float(duration), 1.0)
    weights = np.array([token_weight(t) for t in tokens], dtype=float)
    span_start = max(min(3.0, duration * 0.05), duration * 0.085)
    span_end = min(max(span_start + 10.0, duration * 0.885), max(span_start + 1.0, duration - 0.5))
    total = float(weights.sum()) or 1.0
    out: list[tuple[float, float]] = []
    acc = 0.0
    for w in weights:
        s = span_start + (acc / total) * (span_end - span_start)
        acc += w
        e = span_start + (acc / total) * (span_end - span_start)
        out.append((s, max(s + 0.08, e - 0.03)))
    return out


# ---------------------------------------------------------------------------
# 2. Distribución dentro de un episodio con anclas
# ---------------------------------------------------------------------------
def layout_with_anchors(flat_tokens, matched: dict[int, tuple[float, float]], duration: float):
    """Construye [(s, e)] para cada token a partir de anclas reconocidas.

    flat_tokens : lista de strings (letra exacta, en orden).
    matched     : {indice_token: (s, e)} con marcas de tiempo reales.
    Devuelve una lista monótona, sin solapes, con todos los tokens dentro de
    [0, duration]. Los tramos sin ancla se reparten proporcionalmente al peso
    de cada palabra.
    """
    n = len(flat_tokens)
    if n == 0:
        return []
    duration = float(duration)
    weights = [token_weight(t) for t in flat_tokens]
    times: list[tuple[float, float] | None] = [None] * n

    # Limpiar anclas no monótonas o sin duración razonable.
    clean: dict[int, tuple[float, float]] = {}
    prev_end = -1.0
    for i in sorted(matched):
        if i < 0 or i >= n:
            continue
        s, e = matched[i]
        if not (math.isfinite(s) and math.isfinite(e)):
            continue
        s = max(0.0, float(s))
        e = max(s + 0.06, float(e))
        if s < prev_end - 0.02:
            continue  # rompe el orden: se interpolará
        clean[i] = (s, e)
        prev_end = max(prev_end, s + 0.05)

    if not clean:
        return layout_proportional(flat_tokens, duration)

    for i, se in clean.items():
        times[i] = se

    anchors = sorted(clean)
    first, last = anchors[0], anchors[-1]

    def allocate(idx_range, start_t, end_t):
        """Reparte idx_range dentro de [start_t, end_t] según pesos."""
        if not idx_range:
            return
        span = max(0.05, end_t - start_t)
        w = np.array([weights[i] for i in idx_range], dtype=float)
        tot = float(w.sum()) or 1.0
        acc = 0.0
        for k, i in enumerate(idx_range):
            s = start_t + (acc / tot) * span
            acc += w[k]
            e = start_t + (acc / tot) * span
            times[i] = (s, max(s + 0.06, e - 0.02))

    # Velocidad media (segundos por unidad de peso) estimada con las anclas.
    matched_w = sum(weights[i] for i in anchors) or 1.0
    span_anchor = max(0.1, times[last][1] - times[first][0])
    rate = _clamp(span_anchor / matched_w, 0.05, 0.6)

    # Huecos entre anclas consecutivas.
    for a, b in zip(anchors[:-1], anchors[1:]):
        gap_idx = list(range(a + 1, b))
        if not gap_idx:
            continue
        gap_start = times[a][1] + 0.02
        gap_end = times[b][0] - 0.02
        if gap_end <= gap_start + 0.03:
            # hueco demasiado justo: comprimir en una ventanita antes de b
            mid = max(times[a][1], times[b][0] - 0.02)
            gap_start, gap_end = mid, max(mid + 0.02, times[b][0] - 0.005)
        allocate(gap_idx, gap_start, gap_end)

    # Antes de la primera ancla.
    if first > 0:
        lead_w = sum(weights[i] for i in range(0, first))
        first_s = times[first][0]
        start_t = max(0.25, first_s - lead_w * rate * 1.08)
        start_t = min(start_t, max(0.0, first_s - 0.08))
        allocate(list(range(0, first)), start_t, first_s - 0.03)

    # Después de la última ancla.
    if last < n - 1:
        tail_w = sum(weights[i] for i in range(last + 1, n))
        last_e = times[last][1]
        end_t = min(duration - 0.35, last_e + tail_w * rate * 1.12)
        end_t = max(end_t, min(duration - 0.05, last_e + 0.1))
        allocate(list(range(last + 1, n)), last_e + 0.03, end_t)

    # Rellenar por si acaso y forzar monotonía dentro de [0, duration].
    fallback = layout_proportional(flat_tokens, duration)
    out: list[tuple[float, float]] = []
    prev_e = 0.0
    for i in range(n):
        t = times[i] if times[i] is not None else fallback[i]
        s, e = float(t[0]), float(t[1])
        s = max(s, prev_e + 0.01, 0.0)
        if s > duration - 0.07:
            s = max(prev_e + 0.005, duration - 0.07)
        e = max(e, s + 0.07)
        if e > duration - 0.005:
            e = duration - 0.005
            if e < s + 0.04:
                s = max(prev_e + 0.005, e - 0.06)
        e = max(e, s + 0.04)
        out.append((s, e))
        prev_e = e
    return out


# ---------------------------------------------------------------------------
# 3. Trascripción con faster-whisper
# ---------------------------------------------------------------------------
def _get_model(model_name: str, compute: str, threads: int, cache: str | None):
    key = (model_name, compute, threads, cache or "")
    model = _MODEL_CACHE.get(key)
    if model is None:
        from faster_whisper import WhisperModel  # import diferido: el respaldo no lo necesita

        model = WhisperModel(
            model_name,
            device="cpu",
            compute_type=compute,
            download_root=cache,
            cpu_threads=threads,
        )
        _MODEL_CACHE[key] = model
    return model


def load_audio_16k(audio_input) -> np.ndarray:
    """Carga el audio como mono float32 a 16 kHz para faster-whisper.

    Evita el decodificador PyAV interno de faster-whisper (en algunas
    combinaciones de versiones falla con 'metadata_errors'); usa ffmpeg.
    Si recibe un ndarray, se asume ya mono float32 a 16 kHz.
    """
    if isinstance(audio_input, np.ndarray):
        x = np.asarray(audio_input)
        if x.ndim == 2:
            x = x.mean(axis=1)
        return np.ascontiguousarray(x, dtype=np.float32)
    import subprocess

    cmd = [
        "ffmpeg", "-v", "error", "-i", str(audio_input), "-vn",
        "-ac", "1", "-ar", "16000", "-f", "f32le", "-",
    ]
    raw = subprocess.run(cmd, capture_output=True).stdout
    if not raw:
        raise RuntimeError(f"ffmpeg no pudo decodificar el audio: {audio_input}")
    return np.frombuffer(raw, dtype=np.float32).copy()


def transcribe_words(audio_path, model_name: str = "small", prompt: str | None = None):
    """Devuelve (words, model_used). words = [{text, start, end, prob}] ordenadas.

    Cada palabra reconocida se sanea: inicio monótono, fin >= inicio + 0.02 y
    fin recortado al inicio de la palabra siguiente (así los tramos quedan
    contiguos y aprovechables como anclas, igual que en la tabla original).
    """
    compute = os.environ.get("WHISPER_COMPUTE", "int8")
    cache = os.environ.get("WHISPER_CACHE") or None
    threads = int(os.environ.get("WHISPER_THREADS", "4"))
    model = _get_model(model_name, compute, threads, cache)
    audio_f32 = load_audio_16k(audio_path)
    segments, _info = model.transcribe(
        audio_f32,
        language="es",
        beam_size=5,
        word_timestamps=True,
        vad_filter=False,
        condition_on_previous_text=False,
        temperature=0.0,
        initial_prompt=prompt,
    )
    words: list[dict] = []
    for seg in segments:
        for w in seg.words or []:
            txt = (w.word or "").strip()
            if not txt:
                continue
            t0 = float(w.start)
            t1 = float(w.end)
            if not (math.isfinite(t0) and math.isfinite(t1)):
                continue
            prob = float(getattr(w, "probability", 0.0) or 0.0)
            parts = [p for p in txt.split() if norm_token(p)]
            if not parts:
                continue
            if len(parts) == 1:
                words.append({"text": parts[0], "start": t0, "end": max(t1, t0 + 0.02), "prob": prob})
            else:
                # Varias palabras en un solo objeto: repartir el tramo por longitud.
                ws = [max(1, len(norm_token(p))) for p in parts]
                tot = float(sum(ws)) or 1.0
                acc = 0.0
                dur = max(t1 - t0, 0.02 * len(parts))
                for p, ww in zip(parts, ws):
                    s = t0 + (acc / tot) * dur
                    acc += ww
                    e = t0 + (acc / tot) * dur
                    words.append({"text": p, "start": s, "end": max(e, s + 0.02), "prob": prob})

    if not words:
        return [], model_name

    words.sort(key=lambda w: w["start"])
    prev_s = 0.0
    for w in words:
        if w["start"] < prev_s:
            w["start"] = prev_s
        prev_s = w["start"]
        if w["end"] < w["start"] + 0.02:
            w["end"] = w["start"] + 0.02
    for i in range(len(words) - 1):
        ns = words[i + 1]["start"]
        if words[i]["end"] > ns and ns > words[i]["start"] + 0.02:
            words[i]["end"] = ns
    return words, model_name


# ---------------------------------------------------------------------------
# 4. Alineación DP difusa
# ---------------------------------------------------------------------------
def match_tokens(lyric_tokens: list[str], rec_words: list[dict]):
    """Alinea la letra con las palabras reconocidas (subsecuencia común óptima).

    Devuelve ({indice_letra: (s, e)}, cobertura) donde cobertura =
    palabras de la letra emparejadas / total de palabras de la letra.
    """
    a = [norm_token(t) for t in lyric_tokens]
    b = [norm_token(w["text"]) for w in rec_words]
    n, m = len(a), len(b)
    if n == 0 or m == 0:
        return {}, 0.0

    # Matriz de puntuación (sólo valores > 0 son posibles coincidencias).
    scores = [[0.0] * m for _ in range(n)]
    for i in range(n):
        ai = a[i]
        if not ai:
            continue
        row = scores[i]
        for j in range(m):
            bj = b[j]
            if not bj:
                continue
            if ai == bj:
                row[j] = 2.0
                continue
            sim = _sim(ai, bj)
            if sim >= 0.72:
                row[j] = 1.05 * sim
            elif sim >= 0.58 and min(len(ai), len(bj)) >= 4:
                row[j] = 0.72 * sim
            elif sim >= 0.5 and abs(len(ai) - len(bj)) <= 1 and min(len(ai), len(bj)) >= 3:
                row[j] = 0.6

    # Programación dinámica: máxima suma de puntuaciones en orden.
    dp = np.zeros((n + 1, m + 1), dtype=np.float32)
    bt = np.zeros((n + 1, m + 1), dtype=np.int8)  # 1=diag, 2=arriba(skip letra), 3=izq(skip rec)
    for i in range(1, n + 1):
        ai = scores[i - 1]
        dpi = dp[i]
        dpp = dp[i - 1]
        bti = bt[i]
        for j in range(1, m + 1):
            best = dpp[j]
            prev = 2
            if dpi[j - 1] > best:
                best = dpi[j - 1]
                prev = 3
            sc = ai[j - 1]
            if sc > 0:
                v = dpp[j - 1] + sc
                if v > best + 1e-6:
                    best = v
                    prev = 1
            dpi[j] = best
            bti[j] = prev

    pairs = []
    i, j = n, m
    while i > 0 and j > 0:
        p = bt[i, j]
        if p == 1:
            pairs.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif p == 2:
            i -= 1
        else:
            j -= 1
    pairs.reverse()

    matched: dict[int, tuple[float, float]] = {}
    for li, rj in pairs:
        w = rec_words[rj]
        matched[li] = (float(w["start"]), float(w["end"]))
    return matched, len(matched) / max(1, n)


# ---------------------------------------------------------------------------
# 5. API principal
# ---------------------------------------------------------------------------
def resolve_model_name(model_name: str | None = None) -> str:
    name = (model_name or os.environ.get("WHISPER_MODEL") or DEFAULT_MODEL).strip()
    return name or DEFAULT_MODEL


def align_lyrics_to_audio(
    audio_path,
    flat_tokens: list[str],
    duration: float,
    model_name: str | None = DEFAULT_MODEL,
    prompt: str | None = None,
    allow_models: bool = True,
):
    """Alinea flat_tokens con el audio.

    audio_path : ruta a un WAV/MP3 (se decodifica con ffmpeg a 16 kHz mono)
                 o ndarray mono float32 YA a 16 kHz.

    Devuelve dict:
        times    : [(s, e), ...] por token (misma longitud que flat_tokens)
        method   : 'whisper-<modelo>+dp' | 'proportional-fallback' | 'empty'
        model    : último modelo whisper usado (o None)
        coverage : fracción de tokens de la letra emparejados (0..1)
        error    : último error / motivo del respaldo (o None)
        heard    : texto reconocido (recorte de 400 caracteres)
    """
    flat_tokens = [str(t) for t in flat_tokens]
    info = {
        "times": None,
        "method": "proportional-fallback",
        "model": None,
        "coverage": 0.0,
        "error": None,
        "heard": "",
    }
    if not flat_tokens:
        info["times"] = []
        info["method"] = "empty"
        return info

    duration = float(duration) if duration and duration > 0 else 0.0
    if duration <= 0:
        try:
            import soundfile as sf  # type: ignore

            duration = float(sf.info(str(audio_path)).duration)
        except Exception:  # noqa: BLE001
            duration = 150.0

    threshold = MIN_COVERAGE if len(flat_tokens) >= 8 else MIN_COVERAGE_SHORT

    if allow_models:
        models: list[str] = []
        for name in (resolve_model_name(model_name), "base"):
            if name and name not in models:
                models.append(name)
        for mname in models:
            try:
                words, used = transcribe_words(audio_path, mname, prompt)
                info["model"] = used
                info["heard"] = " ".join(w["text"] for w in words)[:400]
                if not words:
                    info["coverage"] = 0.0
                    info["error"] = f"sin palabras reconocidas con {used}"
                    continue
                matched, coverage = match_tokens(flat_tokens, words)
                coverage = float(coverage)
                info["coverage"] = round(coverage, 3)
                if matched and coverage >= threshold:
                    info["times"] = layout_with_anchors(flat_tokens, matched, duration)
                    info["method"] = f"whisper-{used}+dp"
                    info["error"] = None
                    return info
                info["error"] = f"cobertura baja ({coverage:.2f}) con {used}"
            except Exception as e:  # noqa: BLE001  (nunca romper el pipeline)
                info["error"] = f"{type(e).__name__}: {str(e)[:200]}"

    info["times"] = layout_proportional(flat_tokens, duration)
    info["method"] = "proportional-fallback"
    return info


# ---------------------------------------------------------------------------
# 6. CLI de prueba manual
# ---------------------------------------------------------------------------
def _cli_duration(path: str) -> float:
    try:
        import soundfile as sf  # type: ignore

        return float(sf.info(path).duration)
    except Exception:  # noqa: BLE001
        pass
    try:
        import subprocess

        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
            capture_output=True, text=True, check=True,
        ).stdout.strip()
        return float(out)
    except Exception:  # noqa: BLE001
        return 150.0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Alinea letra cantada (faster-whisper + DP) con un audio.")
    ap.add_argument("audio", help="ruta del WAV/MP3 de la canción")
    ap.add_argument("tokens", help="líneas separadas por '|' (o tokens separados por espacios)")
    ap.add_argument("--model", default=None, help="modelo whisper (por defecto $WHISPER_MODEL o small)")
    ap.add_argument("--duration", type=float, default=0.0, help="duración en segundos (0 = detectar)")
    ap.add_argument("--prompt", default=None, help="initial_prompt (por defecto la propia letra)")
    ap.add_argument("--no-whisper", action="store_true", help="forzar distribución proporcional")
    ap.add_argument("--json", action="store_true", help="salida JSON completa")
    args = ap.parse_args(argv)

    if not Path(args.audio).exists():
        print(f"No existe el audio: {args.audio}", file=sys.stderr)
        raise SystemExit(2)
    lines = [l.strip() for l in args.tokens.split("|") if l.strip()]
    if not lines:
        print("La letra está vacía.", file=sys.stderr)
        raise SystemExit(2)
    toks: list[str] = []
    for l in lines:
        toks.extend(l.split())
    duration = args.duration if args.duration > 0 else _cli_duration(args.audio)
    prompt = args.prompt if args.prompt is not None else " ".join(lines)[:800]
    res = align_lyrics_to_audio(
        args.audio, toks, duration, model_name=args.model, prompt=prompt, allow_models=not args.no_whisper
    )
    if args.json:
        print(json.dumps({
            "method": res["method"], "model": res["model"], "coverage": res["coverage"],
            "error": res["error"], "heard": res["heard"], "duration": duration,
            "times": [[round(s, 3), round(e, 3)] for s, e in res["times"]],
        }, ensure_ascii=False))
        return
    print(json.dumps({
        "method": res["method"], "model": res["model"], "coverage": res["coverage"],
        "error": res["error"], "duration": round(duration, 3), "tokens": len(toks),
    }, ensure_ascii=False))
    k = 0
    prev_e = -1.0
    for l in lines:
        n = len(l.split())
        ws = res["times"][k:k + n]
        k += n
        if not ws:
            continue
        bad = "  <-- NO MONÓTONO" if ws[0][0] < prev_e - 0.02 else ""
        prev_e = ws[-1][1]
        print(f"{ws[0][0]:7.2f}-{ws[-1][1]:7.2f}  {l}{bad}")
    # Comprobación rápida de monotonía
    bad = sum(1 for a, b in zip(res["times"], res["times"][1:]) if b[0] < a[1] - 1e-6)
    print(f"[check] tokens={len(res['times'])} solapes={bad}")


if __name__ == "__main__":
    main()
