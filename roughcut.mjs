// Rough cut: the agent's first cut of the raw recordings, which the user fixes on a timeline before any graphics exist.
// It lives in the film folder as roughcut.json (format: ROUGHCUT.md). The recordings are never changed: the file
// is only a list of kept pieces, so every cut can be undone. The page saves the user's edit list (v1, v2) here;
// "approve" marks it done for the agent, which reads it back with hub_roughcut.
import fs from 'node:fs';
import path from 'node:path';
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, j) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(j, null, 1)); fs.renameSync(t, f); };
export const isInside = (child, parent) => { const r = path.relative(parent, child); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };

export const FILE = 'roughcut.json';
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
const num = (x, what) => { const n = +x; if (!Number.isFinite(n) || n < 0) throw bad(`${what} must be a number of seconds ≥ 0`); return +n.toFixed(3); };

// a source's file, resolved inside the film folder (relative paths) or anywhere the hub may serve (absolute)
export function sourcePath(dir, file) {
  const f = path.isAbsolute(file) ? file : path.resolve(dir, file);
  if (!path.isAbsolute(file) && !isInside(f, dir)) throw bad(`source "${file}" leaves the film folder`);
  return f;
}

// check an edit list against the sources; returns a clean copy (unknown keys dropped, numbers rounded)
export function cleanCut(cut, sources) {
  if (!cut || typeof cut !== 'object') throw bad('missing edit list');
  const piece = (c, i, track) => {
    const s = sources[c?.src]; if (!s) throw bad(`${track}[${i}]: unknown source "${c?.src}"`);
    const a = num(c.in, `${track}[${i}].in`), b = num(c.out, `${track}[${i}].out`);
    if (!(b > a)) throw bad(`${track}[${i}]: out must be after in`);
    if (s.dur && b > s.dur + 0.05) throw bad(`${track}[${i}]: out ${b} is past the end of "${c.src}" (${s.dur} s)`);
    return track === 'v2' ? { src: c.src, in: a, out: b, at: num(c.at, `${track}[${i}].at`) } : { src: c.src, in: a, out: b };
  };
  const v1 = Array.isArray(cut.v1) ? cut.v1.map((c, i) => piece(c, i, 'v1')) : [];
  const v2 = Array.isArray(cut.v2) ? cut.v2.map((c, i) => piece(c, i, 'v2')) : [];
  if (v1.length > 5000 || v2.length > 5000) throw bad('too many pieces');
  return { v1, v2 };
}
export const lengthOf = cut => Math.max(cut.v1.reduce((t, c) => t + c.out - c.in, 0), ...cut.v2.map(c => c.at + c.out - c.in), 0);

// words drawn on the clips: inline [[start, end, word]] or a transcript file ({words:[{t|w|word, s|start, e|end}]})
export function wordsOf(dir, w) {
  if (Array.isArray(w)) return w;
  if (typeof w !== 'string' || !w) return [];
  let j; try { j = readJson(sourcePath(dir, w)); } catch { return []; }
  const list = Array.isArray(j) ? j : j?.words || [];
  return list.map(x => Array.isArray(x) ? x : [x.s ?? x.start, x.e ?? x.end, String(x.t ?? x.w ?? x.word ?? '').trim()]).filter(x => Number.isFinite(+x[0]) && Number.isFinite(+x[1]));
}

export function read(p) {
  const f = path.join(p.path, FILE);
  if (!fs.existsSync(f)) return null;
  const j = readJson(f); if (!j || typeof j.sources !== 'object') throw bad(`${FILE} is not valid (see ROUGHCUT.md)`, 422);
  const sources = {};
  for (const [id, s] of Object.entries(j.sources)) {
    const file = sourcePath(p.path, String(s.file || ''));
    sources[id] = { ...s, path: file, exists: fs.existsSync(file), words: wordsOf(p.path, s.words) };
  }
  return { ...j, sources, status: j.status || 'review' };
}

function write(p, j) {
  const f = path.join(p.path, FILE), keep = readJson(f) || {};
  writeJson(f, { ...keep, ...j });
}

// the user's edits from the page; the agent's first cut stays in "claude" (written by the agent) for "Claude's cut"
export function save(p, body) {
  const j = read(p); if (!j) throw bad('This film has no rough cut yet.', 404);
  const cut = cleanCut(body, j.sources);
  write(p, { v1: cut.v1, v2: cut.v2, status: j.status === 'approved' ? 'review' : j.status, savedAt: new Date().toISOString() });
  return { ok: true, length: +lengthOf(cut).toFixed(3) };
}

export function approve(p, body) {
  const j = read(p); if (!j) throw bad('This film has no rough cut yet.', 404);
  const cut = body?.v1 ? cleanCut(body, j.sources) : cleanCut(j, j.sources);
  if (!cut.v1.length) throw bad('The cut is empty.');
  write(p, { v1: cut.v1, v2: cut.v2, status: 'approved', approvedAt: new Date().toISOString() });
  return { ok: true, length: +lengthOf(cut).toFixed(3) };
}

export function routes(route, readBody, project) {
  const proj = id => { const p = project(id); if (!p) throw bad('Project not found', 404); return p; };
  route('GET', '/api/project/:id/roughcut', (req, url, { id }) => read(proj(id)) || { none: true });
  route('POST', '/api/project/:id/roughcut', async (req, url, { id }) => save(proj(id), await readBody(req)));
  route('POST', '/api/project/:id/roughcut/approve', async (req, url, { id }) => approve(proj(id), await readBody(req)));
}
