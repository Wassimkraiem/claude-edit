// claude-edit: the review pages of one film, served from its folder so they open in Claude's browser pane.
//   node server.mjs <film folder> [port]        default port 7800
// Nothing is installed and nothing is rendered: the pages read and write small JSON files in the film folder
// (roughcut.json, storyboard.json, notes.json), and Claude reads those files back. The recordings are never changed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import os from 'node:os';
import * as roughcut from './roughcut.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILM = path.resolve(process.argv[2] || '.');
const PORT = +process.argv[3] || 7800;
if (!fs.existsSync(FILM)) { console.error('No such film folder: ' + FILM); process.exit(1); }
const project = { path: FILM, title: path.basename(FILM) };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.woff2': 'font/woff2' };
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const body = req => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 5e6) no(bad('too large', 413)); }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(bad('not JSON')); } }); });

// a file with byte ranges, so a browser can seek in a long recording
function sendFile(req, res, file) {
  let st; try { st = fs.statSync(file); } catch { throw bad('Not found', 404); }
  if (!st.isFile()) throw bad('Not found', 404);
  const head = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    const a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    if (a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...head, 'Content-Length': st.size }); fs.createReadStream(file).pipe(res);
}
const inside = (root, rel) => { const f = path.resolve(root, '.' + path.sep + rel); if (!roughcut.isInside(f, root)) throw bad('Outside the folder', 403); return f; };

// storyboard.json: the agent writes the beats; the page adds each beat's review ("ok" | "change") and note
const SB = path.join(FILM, 'storyboard.json');
function saveStoryboard(b) {
  const j = readJson(SB); if (!j || !Array.isArray(j.beats)) throw bad('This film has no storyboard yet.', 404);
  for (const beat of j.beats) { const r = b.beats?.[beat.n]; if (!r) continue; beat.review = r.review === 'ok' || r.review === 'change' ? r.review : null; beat.note = String(r.note || '').slice(0, 2000); }
  const changes = j.beats.filter(x => x.review === 'change' || x.note).length;
  if (b.approve && j.beats.some(x => x.review === 'change')) throw bad('Some beats are marked "Change": send the notes first.');
  j.status = b.approve ? 'approved' : b.send ? 'changes' : 'review'; j.savedAt = new Date().toISOString();
  fs.writeFileSync(SB, JSON.stringify(j, null, 1)); return { ok: true, status: j.status, changes };
}

// notes.json: the user's notes on the built film, each on one moment or a range of frames
const NOTES = path.join(FILM, 'notes.json');
function saveNotes(b) {
  const keep = readJson(NOTES) || {};
  const notes = (Array.isArray(b.notes) ? b.notes : []).slice(0, 500).map((n, i) => ({ id: n.id || i + 1, t0: +(+n.t0).toFixed(3), t1: +(+(n.t1 ?? n.t0)).toFixed(3), f0: n.f0 | 0, f1: n.f1 | 0, beat: n.beat ?? null, text: String(n.text || '').slice(0, 2000), done: !!n.done }));
  const open = notes.filter(n => !n.done).length;
  if (b.approve && open) throw bad('There are open notes: send them first, or delete them.');
  const j = { ...keep, status: b.approve ? 'approved' : b.send ? 'changes' : 'review', notes, savedAt: new Date().toISOString() };
  fs.writeFileSync(NOTES, JSON.stringify(j, null, 1)); return { ok: true, status: j.status, open };
}

// the built film: a page that draws second t with window.renderOut(t) (and sets window.READY), plus its sound
const has = f => fs.existsSync(path.join(FILM, f));
function filmInfo() {
  const pj = readJson(path.join(FILM, 'project.json')) || {}, live = pj.live || {};
  const page = [live.page, 'index.html', 'comp.html', 'film.html'].find(f => f && has(f));
  if (!page) return { none: true };
  let src = ''; for (const f of fs.readdirSync(FILM)) if (/\.(html|js|mjs)$/.test(f) && f !== 'render.js') { try { src += fs.readFileSync(path.join(FILM, f), 'utf8').slice(0, 400000); } catch { } }
  if (!/renderOut/.test(src)) return { none: true };
  const num = (re, d) => { const m = re.exec(src); return m ? +m[1] : d; };
  const audio = [live.audio, 'audio/mix.wav', 'audio/mix.mp3', 'audio/final.wav', 'audio/voice.wav', 'mix.wav'].find(f => f && has(f)) || null;
  return { page, audio, w: num(/\bVW\s*=\s*(\d+)/, 1920), h: num(/\bVH\s*=\s*(\d+)/, 1080), fps: +live.fps || num(/\bFPS\s*=\s*(\d+)/, 30), dur: +live.dur || +pj.render?.env?.DUR || num(/\bDUR\s*=\s*([\d.]+)/, 0) || null };
}
const outputs = () => ['out', 'render', '.'].flatMap(d => { try { return fs.readdirSync(path.join(FILM, d)).filter(f => /\.mp4$/i.test(f) && !/^rec|raw|chunk|carrier/i.test(f)).map(f => { const rel = d === '.' ? f : d + '/' + f, st = fs.statSync(path.join(FILM, rel)); return { file: rel, mb: +(st.size / 1048576).toFixed(1), at: st.mtimeMs }; }); } catch { return []; } }).sort((a, b) => b.at - a.at);

// The render: started by the user from the Render step, never by Claude. One at a time, on this computer's graphics card
// (render.py: browsers draw on the card, one capture a frame, the card's encoder). `left` is the estimate the page shows.
const job = { state: 'idle', line: '', file: null, left: null, pct: 0 };
const SPEED = path.join(HERE, '.render-speed.json');   // pixels a second of the last render: the estimate before a render starts
const frames = film => Math.round(film.dur * Math.max(film.fps, 60));
function renderInfo() {
  const film = filmInfo(), sp = readJson(SPEED)?.pxps;
  return { ...job, guess: job.state !== 'running' && sp && !film.none && film.dur ? Math.round(frames(film) * film.w * film.h / sp) : null };
}
function startRender() {
  if (job.state === 'running') return renderInfo();
  const film = filmInfo(); if (film.none || !film.dur) throw bad('No film page with a length to render');
  fs.mkdirSync(path.join(FILM, 'out'), { recursive: true });
  const out = path.join('out', project.title + '.mp4'), fps = Math.max(film.fps, 60), at = Date.now();
  Object.assign(job, { state: 'running', line: 'Starting…', file: null, left: null, pct: 0, at });
  const c = spawn(process.platform === 'win32' ? 'python' : 'python3', [path.join(HERE, 'render.py'), film.page, '--out', out, '--width', film.w, '--height', film.h, '--fps', fps, '--dur', film.dur, ...(film.audio ? ['--audio', film.audio] : [])].map(String), { cwd: FILM, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  try { os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { }   // its browsers inherit it: the render never blocks other work
  let first = 0;
  const say = d => { for (const l of String(d).trim().split(/[\r\n]+/)) { if (!l) continue; job.line = l.slice(-200); const m = /^(\d+)\/(\d+)/.exec(l); if (!m) continue;
    const n = +m[1], N = +m[2]; if (n && !first) first = Date.now();   // the clock starts at the first frame, after the browsers opened
    job.pct = Math.round(100 * n / N); job.left = n > 5 ? Math.round((Date.now() - first) / n * (N - n) / 1000) : null; } };
  c.stdout.on('data', say); c.stderr.on('data', say);
  const end = code => { if (job.state !== 'running') return; const secs = (Date.now() - at) / 1000;
    if (code) return Object.assign(job, { state: 'error', left: null });
    try { fs.writeFileSync(SPEED, JSON.stringify({ pxps: frames(film) * film.w * film.h / secs })); } catch { }
    Object.assign(job, { state: 'done', line: 'Done in ' + Math.round(secs) + ' s', file: out, left: 0, pct: 100 }); };
  c.on('error', e => { job.line = e.message; end(1); }); c.on('close', end);
  return renderInfo();
}

// waveform of a recording for the timeline: Int8 [min, max] pairs, 100 per second (mono, 8 kHz, 80 samples each)
const peakCache = new Map();
function peaks(file) {
  const st = fs.statSync(file), key = file + st.mtimeMs + st.size;
  if (!peakCache.has(key)) peakCache.set(key, new Promise((ok, no) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }), out = []; let rest = Buffer.alloc(0);
    ff.stdout.on('data', c => { const b = Buffer.concat([rest, c]), n = Math.floor(b.length / 320); for (let i = 0; i < n; i++) { let lo = 1, hi = -1; for (let j = 0; j < 80; j++) { const v = b.readFloatLE(i * 320 + j * 4); if (v < lo) lo = v; if (v > hi) hi = v; } out.push(lo, hi); } rest = b.subarray(n * 320); });
    ff.on('error', () => no(bad('ffmpeg is needed for the waveform', 500)));
    ff.on('close', code => code ? no(bad('ffmpeg could not read the sound', 500)) : ok(Buffer.from(Int8Array.from(out, v => Math.max(-127, Math.min(127, Math.round(v * 127)))).buffer)));
  }).catch(e => { peakCache.delete(key); throw e; }));
  return peakCache.get(key);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/') return sendFile(req, res, path.join(HERE, 'ui', 'index.html'));
  if (p.startsWith('/ui/')) return sendFile(req, res, inside(path.join(HERE, 'ui'), p.slice(4)));
  if (p.startsWith('/film/')) return sendFile(req, res, inside(FILM, p.slice(6)));
  if (p === '/media') { const f = path.resolve(url.searchParams.get('p') || ''); if (!roughcut.isInside(f, FILM)) throw bad('Outside the film folder', 403); return sendFile(req, res, f); }
  if (p === '/api/project/film') return json({ title: project.title, path: FILM });
  if (p === '/api/state') { const film = filmInfo(), outs = outputs(); return json({ title: project.title, path: FILM, roughcut: readJson(path.join(FILM, 'roughcut.json'))?.status || null, storyboard: readJson(SB)?.status || null, edit: film.none ? null : readJson(NOTES)?.status || 'review', render: outs.length ? 'approved' : null }); }
  if (p === '/api/film') return json({ ...filmInfo(), beats: readJson(SB)?.beats || [] });
  if (p === '/api/notes') return json(req.method === 'POST' ? saveNotes(await body(req)) : readJson(NOTES) || { status: 'review', notes: [] });
  if (p === '/api/outputs') return json({ outputs: outputs() });
  if (p === '/api/render') return json(req.method === 'POST' ? startRender() : renderInfo());
  if (p === '/api/media/peaks') { const f = url.searchParams.get('f') ? inside(FILM, url.searchParams.get('f')) : path.resolve(url.searchParams.get('p') || ''); if (!roughcut.isInside(f, FILM)) throw bad('Outside the film folder', 403); const b = await peaks(f); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.length }); return res.end(b); }
  if (p === '/api/project/film/roughcut') return json(req.method === 'POST' ? roughcut.save(project, await body(req)) : roughcut.read(project) || { none: true });
  if (p === '/api/project/film/roughcut/approve' && req.method === 'POST') return json(roughcut.approve(project, await body(req)));
  if (p === '/api/media/proxy') return json({ state: 'none' });
  if (p === '/api/storyboard') { if (req.method === 'POST') return json(saveStoryboard(await body(req))); const j = readJson(SB); return json(j ? { ...j, words: roughcut.wordsOf(FILM, j.words), audio: j.audio && has(j.audio) ? j.audio : null } : { none: true }); }
  throw bad('Not found', 404);
}
http.createServer((req, res) => handle(req, res).catch(e => { res.writeHead(e.code >= 400 && e.code < 600 ? e.code : 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }))
  .listen(PORT, '127.0.0.1', () => console.log(`claude-edit: ${project.title} at http://127.0.0.1:${PORT}/`));
