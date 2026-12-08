// Waits for the user's decision on one step, so the conversation carries on by itself:
//   node wait.mjs <film folder> roughcut|storyboard|edit      (run it in the background)
// It exits when the step's file says "approved" or "changes" (notes sent), and prints which.
import fs from 'node:fs';
import path from 'node:path';
const [film, step] = process.argv.slice(2), file = { roughcut: 'roughcut.json', storyboard: 'storyboard.json', edit: 'notes.json' }[step];
if (!film || !file) { console.error('usage: node wait.mjs <film folder> roughcut|storyboard|edit'); process.exit(2); }
const status = () => { try { return JSON.parse(fs.readFileSync(path.join(film, file), 'utf8')).status; } catch { return null; } };
const t = setInterval(() => { const s = status(); if (s === 'approved' || s === 'changes') { clearInterval(t); console.log(`${step}: ${s === 'approved' ? 'approved by the user' : 'the user sent notes'} (${path.join(film, file)})`); } }, 1000);
