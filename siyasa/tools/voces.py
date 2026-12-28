"""Cuts the ElevenLabs takes into one small file per line, and notes how long each one lasts.

    python voces.py <takes dir> <siyasa dir>

Each take holds every line of one voice, in the order of src/voces.json (corros, charlas, saludos),
with a long pause between lines. What they say when the boy runs into them (choques) is in a second
take, <voice>-choques.mp3. Needs ffmpeg.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

TAKES, ROOT = Path(sys.argv[1]), Path(sys.argv[2])
data = json.load(open(ROOT / "src/voces.json"))
said = {v: [] for v in data["voces"]}
for c in data["corros"].values():
    for who, text in c["l"]:
        said[who].append(text)
for turns in data["charlas"].values():
    for turn in turns:
        for who, text in turn:
            said[who].append(text)
for who, text in data["saludos"].items():
    said[who].append(text)

out = ROOT / "public/audio/v"
out.mkdir(exist_ok=True)
times = {}
for who, name, lines in [(w, w, l) for w, l in said.items()] + [(w, f"{w}-choques", l) for w, l in data["choques"].items()]:
    src = TAKES / f"{name}.mp3"
    log = subprocess.run(["ffmpeg", "-hide_banner", "-i", src, "-af", "silencedetect=n=-42dB:d=0.45", "-f", "null", "-"], capture_output=True, text=True).stderr
    total = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src], capture_output=True, text=True).stdout)
    gaps = [(float(e) - float(d), float(e)) for e, d in re.findall(r"silence_end: ([\d.]+) \| silence_duration: ([\d.]+)", log)]
    gaps = [g for g in gaps if g[0] > 0.2 and g[1] < total - 0.2]
    gaps = sorted(sorted(gaps, key=lambda g: g[0] - g[1])[: len(lines) - 1])
    assert len(gaps) == len(lines) - 1, (who, len(gaps), len(lines))
    starts, ends = [0.0] + [g[1] - 0.06 for g in gaps], [g[0] + 0.14 for g in gaps] + [total]
    done = times.setdefault(who, [])
    for i, (a, b, text) in enumerate(zip(starts, ends, lines), len(done)):
        # The boy is an adult voice played a little higher.
        pitch = "asetrate=44100*1.2,aresample=44100,atempo=0.9," if who == "nino" else ""
        f = out / f"{who}-{i}.m4a"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", src, "-ac", "1", "-af",
                        f"aresample=44100,{pitch}loudnorm=I=-18:TP=-2,afade=t=in:d=0.02", "-ar", "44100", "-c:a", "aac", "-b:a", "64k", f], check=True)
        secs = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], capture_output=True, text=True).stdout)
        done.append(round(secs, 2))
        print(f"{who}-{i} {secs:5.2f}s {len(text) / secs:5.1f} letters/s  {text[:50]}")
json.dump(times, open(ROOT / "src/voces-tiempos.json", "w"), separators=(",", ":"))
