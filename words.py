"""Word timings of a recording, for the rough cut.

  python words.py raw/rec.mp4 [--lang ar] [--model large-v3] [--out raw/rec.words.json]

Writes {"dur": seconds, "lang": "..", "words": [{"w": "word", "start": 1.23, "end": 1.51}, ...]} next to the recording.
Uses the graphics card when there is one (large-v3), else the processor with a smaller model.
"""
import argparse, json, pathlib

ap = argparse.ArgumentParser()
ap.add_argument("media"); ap.add_argument("--out"); ap.add_argument("--lang"); ap.add_argument("--model")
a = ap.parse_args()
from faster_whisper import WhisperModel
try:
    import ctranslate2
    gpu = ctranslate2.get_cuda_device_count() > 0
except Exception:
    gpu = False
# ffmpeg reads the sound (any file it knows), so this does not depend on the Python audio library faster-whisper ships with
import subprocess, numpy as np
pcm = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", a.media, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32)


def transcribe(gpu):
    model = WhisperModel(a.model or ("large-v3" if gpu else "small"), device="cuda" if gpu else "cpu", compute_type="float16" if gpu else "int8")
    segs, info = model.transcribe(pcm, language=a.lang, word_timestamps=True, vad_filter=True)
    return [{"w": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)} for s in segs for w in (s.words or []) if w.word.strip()], info


try: words, info = transcribe(gpu)
except Exception as e:      # a card without the CUDA libraries installed: the processor does it, slower
    if not gpu: raise
    print("graphics card not usable for this (" + str(e)[:80] + "), using the processor"); words, info = transcribe(False)
out = pathlib.Path(a.out or pathlib.Path(a.media).with_suffix(".words.json"))
out.write_text(json.dumps({"dur": round(info.duration, 3), "lang": info.language, "words": words}, ensure_ascii=False), encoding="utf-8")
print(f"{len(words)} words, {info.duration:.1f} s, language {info.language} -> {out}")
