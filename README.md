# claude-edit

Edit a recorded video inside the Claude desktop app. You talk to Claude; each step opens as a page in Claude's browser
pane, you fix or approve it there, and the work comes back to the conversation by itself.

1. **Rough cut**: Claude cuts retakes, false starts and dead air. You fix the cut on a timeline with the voice's waveform.
2. **Storyboard**: one timeline of beats with their words and a moving example of each. Mark a beat Good or Change.
3. **Edit**: the whole film plays from its code with its sound. Select a frame or a range and leave a note.
4. **Render**: you press Render. It renders on your own computer, on the graphics card, and shows the time left.

A note changes only the beat or frames it points at. Claude never renders: that button is yours.

## Setup (once)

You need [Node 18+](https://nodejs.org), Python 3.10+ and ffmpeg. Then:

```
git clone https://github.com/Wassimkraiem/claude-edit
cd claude-edit
node setup.mjs
```

`setup.mjs` checks the three programs (and prints the install command for any that is missing), adds the two Python
packages and the render browser, and links this folder as a Claude skill (`~/.claude/skills/claude-edit`). Run it again
any time: it only adds what is missing. It works the same on Windows, macOS and Linux.

Or just tell Claude: "clone github.com/Wassimkraiem/claude-edit and run its setup".

## Use

Open Claude (the desktop app's Code tab, or Claude Code) in any folder and say:

> Edit this video: C:\path\to\recording.mp4

The film gets its own folder next to the recording (`recording-edit/`). Your recording is never changed.

## What is in here

| File | What it does |
|---|---|
| `SKILL.md` | What Claude follows: the four steps, the file formats, the rules |
| `server.mjs` | Serves one film folder to the browser pane: `node server.mjs <film folder> [port]` |
| `ui/` | The four pages |
| `wait.mjs` | Brings an approval or notes back to the conversation |
| `words.py` | Word timings of a recording (faster-whisper) |
| `cut.mjs` | The voice and word timings of the approved cut |
| `render.py` | The render: browsers on the graphics card, the card's encoder (NVENC, else x264) |
| `setup.mjs` | One-time setup |

No account, no key and no server besides your own computer. The render is fastest with an NVIDIA card and still works
without one.

## License

MIT
