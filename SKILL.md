---
name: claude-edit
description: Edit a recorded video inside the Claude desktop app, stage by stage, with review pages that open in Claude's browser pane (rough cut on a timeline, then a storyboard of beats with stills to approve or note). Use when the user gives raw footage to edit, or says "rough cut approved", "storyboard notes ready" or "storyboard approved". Also when they say "film notes ready" or "film approved". No other app is needed: Node, Python and ffmpeg, set up once with setup.mjs.
---

# claude-edit

One film = one folder. The pages are served from it by `node <this folder>/server.mjs <film folder> [port]` (default 7800;
run it in the background) and opened in the browser pane at `http://127.0.0.1:<port>/`. The pages only write small JSON
files in the film folder; read those files back, never ask the user to repeat what they did there.

Never start a stage before the user approved the one before it, unless they say "do everything".

## First use and where films go
- If a tool here fails because a program or package is missing, run `node <this folder>/setup.mjs` once and follow
  what it prints; do not install things by hand.
- A new film gets its own folder next to the recording, `<recording name>-edit/`, unless the user names a place.
- The look: the user's own style if they have one (a style skill, a brand file, an earlier film they point at).
  Otherwise ask once for their colours and font, or offer a clean default, and keep it for the whole film.
- Sound effects: only from sounds the user has (ask once where they are); with none, the film keeps the voice alone.

## How a review comes back to you
After you open a step for the user, start `node <this folder>/wait.mjs <film folder> roughcut|storyboard|edit` in the
background and end your turn. It exits when the user approves or sends notes, which brings you back to this
conversation: read the file it names and carry on without asking. When your next step is ready, show the browser
pane on `/` again. After handling notes, set the file's `status` back to `review` before you wait again.
One film per conversation.

## Changes: only what the note asks (every stage, every round)
The user pays for every token. A note on a beat or on a range of frames changes that beat or that range and nothing
else:
- Read only the note and the part of the code it points at (find it with grep by the beat's number or time; never
  re-read or rewrite the whole page, never re-plan, never redo the storyboard or the other beats' stills).
- Edit in place, the smallest edit that answers the note. Keep every other beat, time, sound and file as it is.
- Write each beat as its own marked block in the film page (`// 3. 4.28 …`), so a later note touches one block.
- No render, no full re-check, no new screenshots of beats that did not change: look at the changed beat once.
- If a note cannot be answered without changing other beats (a new length, a moved cut), say which and why in one
  line and wait, instead of redoing them.

## 1. Rough cut
1. Copy the recordings into `<film>/raw/` (never change them). Word timings: `python <this folder>/words.py
   <film>/raw/<file>` writes `<file>.words.json` next to it (add `--lang` when you know the language).
2. Decide the cut: retakes, false starts and dead air out. A clean read keeps its pauses. Never cut inside a word;
   start 40-80 ms before a word and end 60-120 ms after it. Never process the voice (one plain gain on a copy at most).
3. Write `<film>/roughcut.json` (format: `ROUGHCUT.md` here), start the server, open `/ui/roughcut.html`, and stop.
4. The user fixes the cut on the timeline and presses Approve. When they say "rough cut approved", read
   `roughcut.json`: `status` is `approved` and `v1`/`v2` are the final pieces. Work from that list only:
   `node <this folder>/cut.mjs <film>` writes the cut's voice (`audio/voice.wav`) and its `words.json`.

## 2. Storyboard
Start it while the user reviews the rough cut (tie every beat to words, not to times, so their trims do not break it).
1. Split the approved cut into beats: one idea each, one visual change each.
2. Per beat, in the film's style, into `<film>/storyboard/`: 1-2 stills, and for every main beat a **motion example**:
   a small HTML page that plays its animation in a loop by itself (drawn at the film's size), or a short clip.
   No full render.
3. Write `<film>/storyboard.json`:
   `{"title": "...", "status": "review", "w": 1080, "h": 1920, "audio": "audio/voice.wav", "words": "words.json", "beats": [{"n": 1, "t0": 0, "t1": 5.7, "says": "his words", "shows": "what is on screen and how it moves", "stills": ["storyboard/b01.png"], "motion": "storyboard/b01.html"}]}`
   `audio` is the voice cut from the approved rough cut and `words` its word timings (`{words: [{w, start, end}]}`):
   the page draws them under the beats as one timeline. A `motion` page that has `window.renderOut(t)` follows the
   playhead; any other page or clip just loops.
4. **Every beat follows the script.** Beats are cut on the sentences of the approved cut's `words.json`; each beat's
   `says` is its words, and its motion shows what those words say, timed on those words (the thing he names appears
   on the word that names it). Never reuse a film, a starter or its demo content as the motion without reading what
   it shows: a starter's ending (a call to action) is not this video's ending. Before opening the page, read each
   beat's picture against its words; a beat that does not match is redone, not shown.
5. Open `/` (it opens the step that waits for the user) and stop.
6. "storyboard notes ready": read `storyboard.json`; change only the beats with `review: "change"` (their `note` says
   what), replace their stills and motion, clear their `review` and `note`, set `status` back to `review`, stop again.
7. "storyboard approved" (`status: "approved"`): build the film from the approved beats.

## 3. Edit
1. Build the film as a page that draws any second: `window.renderOut(t)` and `window.READY = true` in `index.html` or
   `comp.html`, with `VW`, `VH`, `FPS` set and the sound in `audio/mix.wav` (or `audio/voice.wav`). Sound effects go
   in once the picture is approved, into the same mix.
2. Open `/`: the Edit step plays the film from its code with its sound, with the beats under it. Stop.
3. "film notes ready": read `notes.json`. Each open note has `t0`/`t1` (seconds), `f0`/`f1` (frames), `beat` and
   `text`. Fix only what each note asks, in the code, set its `done` to true, set `status` to `review`. The open page
   shows the change after a reload. Never render to check a fix.
4. "film approved" (`status: "approved"`): your work is done. Say in one line that the Render step is open and stop; do not render.

## 4. Render (the user's step, never yours)
You never render a film, not even to check it: the user presses **Render** in the Render step, and the server renders
it on this computer (`render.py` here: browsers that draw on the graphics card, the card's encoder, 60 frames a
second, no motion blur, at low priority, with the time left shown on the page; then the sound from
`audio/mix.wav`) into `<film>/out/<film>.mp4`, which plays on that page. Your work ends when the film is approved.
The film page needs nothing more than `renderOut(t)`, `READY`, `VW`, `VH` and its length (`DUR` or `project.json`
`live.dur`). It needs Python with Playwright, and ffmpeg.
