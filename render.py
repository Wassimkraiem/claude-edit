"""Render a film page to an mp4 on the graphics card.

  python render.py <page.html> --out out/film.mp4 --width 1080 --height 1920 --fps 60 --dur 10.03 [--audio audio/mix.wav]

The page draws any second with window.renderOut(t) and sets window.READY (or a window.__ready promise).
A few browsers draw on the graphics card, each takes its own stretch of the film, one capture a frame, and sends the
frames straight to the card's own encoder (NVENC; x264 when there is none). No frame files, no motion blur.
Taking a frame out of a browser is processor work, so the whole render is held to a third of the processor's threads
(--cpu) at low priority: it cannot take the computer from other work.
Prints "n/N" while it works, so the Render step can show the time left.
"""
import argparse, asyncio, base64, os, pathlib, subprocess, sys, time

ANGLE = {"win32": "d3d11", "darwin": "metal"}.get(sys.platform, "gl")
GPU_ARGS = ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--enable-zero-copy", "--use-angle=" + ANGLE]
LOW = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)   # Windows: the render never slows the user's other work


def cap_processor(share):
    """Keep this render, its browsers and its encoder on a share of the processor's threads: whatever it does, the rest
    stays free for the user's own work. Child processes inherit it."""
    n = os.cpu_count() or 4; use = max(2, round(n * share)); threads = list(range(n - use, n))
    try:
        if sys.platform == "win32":
            import ctypes
            k = ctypes.windll.kernel32; k.GetCurrentProcess.restype = ctypes.c_void_p
            k.SetProcessAffinityMask.argtypes = [ctypes.c_void_p, ctypes.c_size_t]
            k.SetProcessAffinityMask(k.GetCurrentProcess(), sum(1 << t for t in threads))
        elif hasattr(os, "sched_setaffinity"): os.sched_setaffinity(0, threads)
    except Exception: pass      # macOS has no such call: the low priority still applies
    return use


def encoder():
    """The card's encoder when it works here, else x264."""
    probe = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-c:v", "h264_nvenc", "-f", "null", "-"]
    if subprocess.run(probe, capture_output=True).returncode == 0:
        return ["-c:v", "h264_nvenc", "-preset", "p7", "-tune", "hq", "-rc", "vbr", "-cq", "16", "-b:v", "0"]
    return ["-c:v", "libx264", "-preset", "fast", "-crf", "15"]


async def part(p, a, enc, k, f0, f1, done):
    try: br = await p.chromium.launch(channel="chromium", args=GPU_ARGS)   # the full browser: its headless mode draws on the card
    except Exception: br = await p.chromium.launch(args=GPU_ARGS)
    pg = await br.new_page(viewport={"width": a.width, "height": a.height})
    await pg.goto(pathlib.Path(a.page).resolve().as_uri())
    await pg.wait_for_function("window.READY === true || !!window.__ready", timeout=60000)
    await pg.evaluate("window.__ready")
    cdp = await pg.context.new_cdp_session(pg)
    seg = f"{a.out}.part{k}.mp4"
    ff = await asyncio.create_subprocess_exec(
        "ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(a.fps), "-c:v", "mjpeg", "-i", "-",
        "-vf", "scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        *enc, "-pix_fmt", "yuv420p", seg, stdin=asyncio.subprocess.PIPE, creationflags=LOW)
    for f in range(f0, f1):
        await pg.evaluate("t => window.renderOut(t)", f / a.fps)
        shot = await cdp.send("Page.captureScreenshot", {"format": "jpeg", "quality": 100, "optimizeForSpeed": True})   # cheaper for the processor than PNG
        ff.stdin.write(base64.b64decode(shot["data"])); await ff.stdin.drain()
        done[0] += 1
    ff.stdin.close()
    if await ff.wait(): raise SystemExit(f"the encoder stopped on part {k}")
    await br.close()
    return seg


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("page"); ap.add_argument("--out", required=True); ap.add_argument("--audio")
    ap.add_argument("--width", type=int, default=1080); ap.add_argument("--height", type=int, default=1920)
    ap.add_argument("--fps", type=int, default=60); ap.add_argument("--dur", type=float, required=True)
    ap.add_argument("--cpu", type=float, default=0.34, help="share of the processor's threads the whole render may use")
    a = ap.parse_args()
    from playwright.async_api import async_playwright
    use = cap_processor(a.cpu)
    N = round(a.dur * a.fps); nw = max(1, min(use - 1, 4, N))   # each browser is a few processes: one thread stays for the encoder
    enc = encoder(); done = [0]; t0 = time.time()
    print(f"0/{N} on {nw} browsers, {enc[1]}", flush=True)

    async def say():
        while True:
            await asyncio.sleep(0.5); print(f"{done[0]}/{N}", flush=True)

    async with async_playwright() as p:
        teller = asyncio.create_task(say())
        cuts = [round(N * k / nw) for k in range(nw + 1)]
        segs = await asyncio.gather(*[part(p, a, enc, k, cuts[k], cuts[k + 1], done) for k in range(nw)])
        teller.cancel()
    lst = a.out + ".parts.txt"
    pathlib.Path(lst).write_text("".join(f"file '{pathlib.Path(s).resolve().as_posix()}'\n" for s in segs), encoding="utf-8")
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst]
    if a.audio: cmd += ["-i", a.audio, "-c:a", "aac", "-b:a", "256k", "-shortest"]
    subprocess.run(cmd + ["-c:v", "copy", "-movflags", "+faststart", a.out], check=True)
    for s in segs + [lst]: os.remove(s)
    print(f"{N}/{N} done in {time.time() - t0:.0f}s", flush=True)

asyncio.run(main())
