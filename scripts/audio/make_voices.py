#!/usr/bin/env python3
"""Regenera las 6 locuciones fijas de Lumi y Toto (assets/voice/sp1..sp6.mp3).

Las voces neuronales (edge-tts) ya están cacheadas en el repo: el pipeline
diario NO necesita Internet para las voces habladas. Este script solo sirve
para recrearlas si se borran o se quiere cambiar el texto/voz.

Uso:
    python scripts/audio/make_voices.py            # solo genera las que falten
    python scripts/audio/make_voices.py --force    # vuelve a generar todas
"""
from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VOICE_DIR = ROOT / "assets" / "voice"

VOICES = {
    "lumi": {"voice": "es-MX-DaliaNeural", "rate": "+8%", "pitch": "+20Hz"},
    "toto": {"voice": "es-US-PalomaNeural", "rate": "+5%", "pitch": "+32Hz"},
}

SPEECH_LINES = [
    {"id": "sp1", "who": "lumi", "text": "¡Hola, amigos! Soy Lumi."},
    {"id": "sp2", "who": "toto", "text": "¡Y yo soy Toto! ¡Qué alegría verte!"},
    {"id": "sp3", "who": "lumi", "text": "¿Listos para cantar?"},
    {"id": "sp4", "who": "toto", "text": "¡Sí, sí! ¡Vamos!"},
    {"id": "sp5", "who": "lumi", "text": "¡Adiós, amigos! ¡Un beso gigante!"},
    {"id": "sp6", "who": "toto", "text": "¡Hasta la próxima aventura!"},
]


async def synth(text: str, voice: str, rate: str, pitch: str, out: Path) -> None:
    import edge_tts  # import diferido: solo hace falta si de verdad hay que regenerar

    last = None
    for attempt in range(5):
        try:
            comm = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await asyncio.wait_for(comm.save(str(out)), timeout=45)
            if out.exists() and out.stat().st_size > 2500:
                return
        except Exception as exc:  # red puntual / audio vacío
            last = exc
            await asyncio.sleep(1.5 + attempt)
    raise RuntimeError(f"edge-tts falló para {out.name}: {last}")


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="regenerar aunque el mp3 ya exista")
    ap.add_argument("--out", default=str(VOICE_DIR), help="carpeta de salida (por defecto assets/voice)")
    args = ap.parse_args()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    for line in SPEECH_LINES:
        v = VOICES[line["who"]]
        out = out_dir / f"{line['id']}.mp3"
        if out.exists() and out.stat().st_size > 2500 and not args.force:
            print(f"[voices] {out.name}: ya existe ({out.stat().st_size} B), se omite")
            continue
        tmp = out.with_suffix(".mp3.tmp")
        print(f"[voices] generando {out.name} ({v['voice']}): {line['text']}")
        await synth(line["text"], v["voice"], v["rate"], v["pitch"], tmp)
        tmp.replace(out)
        print(f"[voices] {out.name}: {out.stat().st_size} B")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(asyncio.run(main()))
    except Exception as exc:
        print(f"[voices] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
