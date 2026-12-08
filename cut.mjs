#!/usr/bin/env node
// The voice of the approved rough cut and its word timings: node cut.mjs <film folder>
// Reads roughcut.json (V1, the main track) and writes audio/voice.wav (the kept pieces end to end, the voice itself
// untouched) and words.json ({words: [{w, start, end}]} on the cut's own clock) for the storyboard and the film.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as roughcut from './roughcut.mjs';

const film = path.resolve(process.argv[2] || '.');
const rc = roughcut.read({ path: film });
if (!rc?.v1?.length) { console.error('No rough cut with a main track in ' + film); process.exit(1); }
if (rc.status !== 'approved') console.error('Note: this rough cut is not approved yet.');
const ids = [...new Set(rc.v1.map(c => c.src))], words = [];
let at = 0;
// shortcut: one filter per piece on the command line, fine up to a few hundred pieces; write a filter file if a cut ever needs more
const parts = rc.v1.map((c, k) => {
  for (const [s, e, w] of rc.sources[c.src].words) { const mid = (+s + +e) / 2; if (mid >= c.in && mid < c.out) words.push({ w, start: +(Math.max(s, c.in) - c.in + at).toFixed(3), end: +(Math.min(e, c.out) - c.in + at).toFixed(3) }); }
  at += c.out - c.in;
  return `[${ids.indexOf(c.src)}:a]atrim=${c.in}:${c.out},asetpts=PTS-STARTPTS[a${k}]`;
});
fs.mkdirSync(path.join(film, 'audio'), { recursive: true });
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...ids.flatMap(id => ['-i', rc.sources[id].path]),
  '-filter_complex', parts.join(';') + ';' + rc.v1.map((_, k) => `[a${k}]`).join('') + `concat=n=${rc.v1.length}:v=0:a=1[out]`,
  '-map', '[out]', '-ar', '48000', '-ac', '1', path.join(film, 'audio', 'voice.wav')], { stdio: 'inherit' });
if (r.status) process.exit(r.status || 1);
fs.writeFileSync(path.join(film, 'words.json'), JSON.stringify({ dur: +at.toFixed(3), words }));
console.log(`audio/voice.wav and words.json: ${rc.v1.length} pieces, ${at.toFixed(2)} s, ${words.length} words`);
