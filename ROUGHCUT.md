# Rough cut (`roughcut.json`)

The first stage of editing recorded footage: the agent cuts the raw recordings (retakes, false starts, stutters,
dead air), the user fixes that cut by hand on the rough-cut page, and only the approved cut goes on to the
storyboard and the build. The recordings are **never changed**: the cut is a list of kept pieces.

## Where
- The film folder holds `roughcut.json`.
- Put the recordings in the film's `raw/` folder (copies or hard links of the originals).

## Format
```json
{
  "version": 1,
  "status": "review",
  "sources": {
    "cam":    { "file": "raw/IMG_3970.MOV", "dur": 1834.2, "name": "camera", "words": "raw/IMG_3970.words.json" },
    "screen1":{ "file": "raw/screen-1.mp4", "dur": 95.0, "name": "screen 1" }
  },
  "claude": { "v1": [ { "src": "cam", "in": 19.02, "out": 20.92 } ], "v2": [] },
  "v1": [ { "src": "cam", "in": 19.02, "out": 20.92 }, { "src": "cam", "in": 20.98, "out": 21.35 } ],
  "v2": [ { "src": "screen1", "in": 2.0, "out": 8.0, "at": 6.0 } ]
}
```
- `sources`: id → `file` (relative to the film folder), `dur` in seconds,
  optional `name` and `words` (a transcript file as `words.py` writes it, `{words:[{w, start, end}]}`, or inline `[[start, end, word], …]`).
- `v1`: the main track, voice and camera, played one piece after the other with no gaps. `in`/`out` are seconds in
  that source.
- `v2`: clips on top (screen recordings, inserts); `at` = where the clip starts in the cut, in seconds. While a V2
  clip plays, V1's picture goes to a corner and its sound keeps playing.
- `claude`: the agent's own first cut, kept so the user can go back to it ("Agent's cut"). Write `v1`/`v2` the same.
- `status`: `review` while the user works, `approved` after "Approve rough cut" (`approvedAt` is set). Any later edit
  sets it back to `review`.

The steps are in `SKILL.md`, "1. Rough cut".
