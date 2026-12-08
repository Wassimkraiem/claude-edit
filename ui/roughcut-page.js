// Rough cut page (#/roughcut/<project id>): the agent's first cut of the raw recordings on a timeline the user fixes
// by hand, like a trim in Premiere or CapCut: C cuts at the mouse (twice = selects the piece between), Delete removes
// it and closes the gap, dragging a clip's edge trims it or pulls back what was cut, dragging a clip moves it or puts
// it on the other track. V1 = the voice/camera track (gapless), V2 = clips on top (screen recordings). Every change is
// saved to the film's roughcut.json (server/roughcut.js); the recordings themselves are never touched.
import { h, api, toast, TC } from './kit.js';
import { goNext } from './steps.js';

const LEFT = 64, RY = 26, L2 = [36, 62], L1 = [112, 118], MIN = 0.1;
const COLS = ['oklch(62% 0.09 230)', 'oklch(58% 0.12 300)', 'oklch(60% 0.11 160)', 'oklch(62% 0.12 60)', 'oklch(60% 0.12 10)'];
const dur = c => c.out - c.in;
const fmt = t => TC(Math.max(0, t));

export async function roughcutPage(page, id) {
  page.style.cssText = 'padding:0;max-width:none';
  const [proj, rc] = await Promise.all([api(`/api/project/${id}?lite=1`), api(`/api/project/${id}/roughcut`)]);
  if (rc.none) { page.append(h('div', { class: 'empty' }, `"${proj.title}" has no rough cut yet. Ask the agent to cut the recordings first (it writes roughcut.json).`)); return; }
  const S = rc.sources, ids = Object.keys(S);
  ids.forEach((k, i) => { S[k].col = COLS[i % COLS.length]; S[k].name ||= k; S[k].dur = +S[k].dur || 0; S[k].words = (S[k].words || []).map(([s, e, w]) => ({ s: +s, e: +e, w })); });
  let uid = 1;
  const load = cut => (cut?.v1 || []).map(c => ({ id: uid++, src: c.src, in: +c.in, out: +c.out, track: 0 })).concat((cut?.v2 || []).map(c => ({ id: uid++, src: c.src, in: +c.in, out: +c.out, track: 1, start: +c.at })));
  let clips = load(rc), view = 'after', hist = [], fut = [], status = rc.status;
  const v1 = () => clips.filter(c => c.track === 0);
  const layout = () => { let t = 0; v1().forEach(c => { c.start = t; t += dur(c); }); return t; };
  const total = () => Math.max(layout(), ...clips.filter(c => c.track === 1).map(c => c.start + dur(c)), 0.1);
  const editList = () => { layout(); return { v1: v1().map(c => ({ src: c.src, in: +c.in.toFixed(3), out: +c.out.toFixed(3) })), v2: clips.filter(c => c.track === 1).map(c => ({ src: c.src, in: +c.in.toFixed(3), out: +c.out.toFixed(3), at: +c.start.toFixed(3) })) }; };

  // ---------- saving: every change goes to roughcut.json shortly after it is made
  let saveTimer = null;
  const saveNow = async () => { clearTimeout(saveTimer); saveTimer = null; try { await api(`/api/project/${id}/roughcut`, { method: 'POST', body: editList() }); setStatus(status === 'approved' ? 'review' : status, 'saved'); } catch (e) { setStatus(status, 'not saved: ' + e.message); } };
  const changed = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 600); setStatus(status, 'saving…'); draw(); };
  const snap = () => { hist.push(JSON.stringify(clips)); if (hist.length > 300) hist.shift(); fut = []; };
  const restoreFrom = (from, to) => { if (!from.length) return; to.push(JSON.stringify(clips)); clips = JSON.parse(from.pop()); sel.clear(); changed(); };
  const undo = () => restoreFrom(hist, fut), redo = () => restoreFrom(fut, hist);
  function merge() {   // V1 neighbours that are one continuous piece of the same file again become one clip
    const v = v1(); for (let i = v.length - 1; i > 0; i--) { const p = v[i - 1], c = v[i]; if (p.src === c.src && Math.abs(p.out - c.in) < 0.02) { p.out = c.out; clips.splice(clips.indexOf(c), 1); } }
  }
  // what the cut leaves out of each source used on V1 (drawn as stripes in Before, as marks between V1 clips)
  function removed(src) {
    const iv = v1().filter(c => c.src === src).map(c => [c.in, c.out]).sort((a, b) => a[0] - b[0]), r = []; let p = 0;
    iv.forEach(([a, b]) => { if (a > p + 0.02) r.push([p, a]); p = Math.max(p, b); }); if (S[src].dur && p < S[src].dur - 0.02) r.push([p, S[src].dur]); return r;
  }

  // ---------- page
  const statusEl = h('span', { class: 'rc-status' });
  function setStatus(st, note) { status = st; statusEl.textContent = (st === 'approved' ? '✓ approved' : 'in review') + (note ? ' · ' + note : ''); statusEl.classList.toggle('ok', st === 'approved'); }
  const seg = h('div', { class: 'rc-seg' }, ...['before', 'after'].map(v => h('button', { 'data-v': v, class: v === view ? 'on' : '', onclick: () => setView(v) }, v === 'before' ? 'Before' : 'After')));
  const stage = h('div', { class: 'rc-stage' }), tcEl = h('span', { class: 'rc-tc' }, '0:00.00'), modeEl = h('span', { class: 'rc-mode' }, 'AFTER');
  const vids = {};
  for (const k of ids) {
    const v = h('video', { playsinline: true, preload: 'auto', 'data-src': k });
    v.src = '/media?p=' + encodeURIComponent(S[k].path);
    api('/api/media/proxy?p=' + encodeURIComponent(S[k].path)).then(st => { if (st.state === 'ready') { const t = v.currentTime; v.src = st.url; v.currentTime = t; } }).catch(() => { });
    v.addEventListener('loadedmetadata', () => { if (!S[k].dur) { S[k].dur = +v.duration.toFixed(3); draw(); } });
    vids[k] = v; stage.append(v);
  }
  stage.append(tcEl, modeEl);
  const hint = h('div', { class: 'rc-hint', hidden: true }, 'Press C again to close the selection · Esc cancels');
  const cv = h('canvas', { class: 'rc-tl' }), g = cv.getContext('2d');
  const bin = h('div', { class: 'rc-bin' }, h('h3', {}, 'Media'), ...ids.map(k => {
    const m = h('div', { class: 'rc-media', title: 'Drag onto the timeline' }, h('i', { style: { background: S[k].col } }), h('b', {}, S[k].name), h('small', {}, `${S[k].dur ? S[k].dur.toFixed(1) + ' s' : ''}${S[k].exists ? '' : ' · file missing'}`));
    m.onpointerdown = e => dragFromBin(e, k); return m;
  }), h('p', {}, 'V2 plays on top of V1; the camera goes to the corner.'));
  const approveBtn = h('button', { class: 'primary', onclick: approve }, 'Approve rough cut');
  page.append(h('div', { class: 'rc' },
    h('header', {}, h('h1', {}, 'Rough cut'), h('a', { href: '/', class: 'rc-film' }, proj.title), seg, statusEl, h('span', { class: 'sp' }),
      h('button', { onclick: undo, title: 'Ctrl+Z' }, '↶ Undo'), h('button', { onclick: redo, title: 'Ctrl+Shift+Z' }, '↷ Redo'),
      rc.claude ? h('button', { onclick: () => { snap(); clips = load(rc.claude); sel.clear(); changed(); }, title: "Go back to the agent's first cut (undo brings yours back)" }, 'Agent\'s cut') : null, approveBtn),
    h('div', { class: 'rc-mid' }, bin, h('div', { class: 'rc-preview' }, stage)),
    h('div', { class: 'rc-tlwrap' }, cv, hint),
    h('footer', {}, ...[['C', 'cut at the mouse (twice = select a piece)'], ['Del', 'remove, the gap closes'], ['drag an edge', 'trim / pull back what was cut'], ['drag a clip', 'move / other track'], ['Space', 'play'], ['Ctrl+wheel', 'zoom'], ['wheel', 'scroll'], ['Ctrl+Z', 'undo']].map(([k, t]) => h('span', {}, h('kbd', {}, k), t)))));
  setStatus(status);

  // ---------- timeline
  let pps = 20, scroll = 0, T = 0, playing = false, mouse = null, pendingC = null, sel = new Set(), drag = null;
  const X = t => LEFT + (t - scroll) * pps, Tm = x => (x - LEFT) / pps + scroll;
  const beforeSrcs = () => [...new Set(v1().map(c => c.src))];
  const beforeLen = () => Math.max(0.1, ...beforeSrcs().map(k => S[k].dur || 0));
  const peaks = {};
  for (const k of ids) fetch('/api/media/peaks?p=' + encodeURIComponent(S[k].path)).then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) { const a = new Int8Array(b); peaks[k] = a; draw(); } }).catch(() => { });
  function fit() { const r = cv.parentElement.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio; cv.style.height = r.height + 'px'; g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); pps = Math.max(2, (r.width - LEFT - 40) / (view === 'before' ? beforeLen() : total())); scroll = 0; draw(); }
  const rr = (x, y, w, hh, r) => { g.beginPath(); g.roundRect(x, y, w, hh, Math.max(0, Math.min(r, w / 2))); };
  function wave(src, x0, y, w, hh, a, b, col) {
    const pk = peaks[src]; if (!pk) return; g.fillStyle = col;
    const x1 = Math.max(x0, LEFT), x2 = Math.min(x0 + w, cv.width / devicePixelRatio);
    for (let x = x1; x < x2; x += 2) { const s = a + ((x - x0) / w) * (b - a), i = Math.floor(s * 100) * 2, p = Math.max(Math.abs(pk[i] || 0), Math.abs(pk[i + 1] || 0)) / 127, v = Math.max(1, Math.min(hh, p * hh * 1.4)); g.fillRect(x, y + hh / 2 - v / 2, 1.4, v); }
  }
  const clipRect = c => { const [y, hh] = c.track === 1 ? L2 : L1; return [X(c.start), y, dur(c) * pps, hh]; };
  function draw() {
    const W = cv.width / devicePixelRatio, H = cv.height / devicePixelRatio; if (!W) return; g.clearRect(0, 0, W, H); layout();
    g.fillStyle = 'oklch(16% 0.03 290)'; g.fillRect(0, 0, W, RY); g.font = '11px Geist Mono, monospace'; g.fillStyle = 'oklch(69% 0.026 295)';
    const stepT = [0.5, 1, 2, 5, 10, 30, 60, 120, 300].find(s => s * pps > 70) || 600;
    for (let t = Math.floor(scroll / stepT) * stepT; X(t) < W; t += stepT) { if (X(t) < LEFT) continue; g.fillRect(X(t), RY - 8, 1, 8); g.fillText(fmt(t).replace(/\.\d\d$/, ''), X(t) + 4, 15); }
    g.font = '600 11px Geist Mono, monospace';
    if (view === 'before') {
      const srcs = beforeSrcs(), lh = Math.min(110, (H - RY - 40) / Math.max(1, srcs.length) - 10);
      srcs.forEach((k, i) => { const y = RY + 14 + i * (lh + 10), w = (S[k].dur || 0) * pps;
        g.fillStyle = 'oklch(69% 0.026 295)'; g.fillText(S[k].name.slice(0, 8), 8, y + 18);
        g.save(); rr(X(0), y, w, lh, 8); g.fillStyle = S[k].col; g.globalAlpha = .55; g.fill(); g.clip(); g.globalAlpha = 1; wave(k, X(0), y + 8, w, lh - 16, 0, S[k].dur, 'oklch(92% 0.03 230 / .75)');
        for (const [a, b] of removed(k)) { const x0 = X(a), ww = (b - a) * pps; g.fillStyle = 'oklch(45% 0.16 20 / .6)'; g.fillRect(x0, y, ww, lh); g.strokeStyle = 'oklch(72% 0.15 12 / .55)'; g.lineWidth = 2; for (let q = -lh; q < ww; q += 10) { g.beginPath(); g.moveTo(x0 + q, y + lh); g.lineTo(x0 + q + lh, y); g.stroke(); } }
        g.restore(); });
      g.fillStyle = 'oklch(69% 0.026 295)'; g.font = '12px Geist, sans-serif'; g.fillText('The whole recording. Striped = left out by the cut. Fix cuts in After by dragging clip edges.', LEFT, H - 10);
    } else {
      g.fillStyle = 'oklch(69% 0.026 295)'; g.fillText('V2', 22, L2[0] + 22); g.fillText('V1', 22, L1[0] + 30); g.font = '10px Geist Mono, monospace'; g.fillText('+ voice', 14, L1[0] + 46);
      g.fillStyle = 'oklch(16% 0.03 290)'; g.fillRect(LEFT, L2[0], W, L2[1]); g.fillRect(LEFT, L1[0], W, L1[1]);
      for (const c of clips) { const [x, y, w, hh] = clipRect(c); if (x > W || x + w < LEFT) continue; const s = S[c.src];
        g.save(); rr(x + 1, y, w - 2, hh, 6); g.fillStyle = s.col; g.globalAlpha = .9; g.fill(); g.clip(); g.globalAlpha = 1;
        if (c.track === 0) wave(c.src, x + 1, y + 36, w - 2, hh - 42, c.in, c.out, 'oklch(92% 0.03 230 / .75)');
        g.fillStyle = '#fff'; g.font = '11px Geist Mono, monospace'; g.fillText(`${s.name} ${c.in.toFixed(1)}–${c.out.toFixed(1)}`, x + 7, y + 15);
        if (s.words.length && pps > 40) { g.font = '13px Geist, sans-serif'; g.direction = 'rtl'; for (const wd of s.words) if (wd.s >= c.in - 0.01 && wd.e <= c.out + 0.01) g.fillText(wd.w, x + (wd.e - c.in) * pps, y + 31); g.direction = 'ltr'; }
        g.restore();
        if (sel.has(c.id)) { rr(x + 1, y, w - 2, hh, 6); g.strokeStyle = 'oklch(80% 0.15 62)'; g.lineWidth = 2.5; g.stroke(); g.fillStyle = 'oklch(80% 0.15 62)'; g.fillRect(x + 1, y + 6, 4, hh - 12); g.fillRect(x + w - 5, y + 6, 4, hh - 12); } }
      // a red mark where the cut left something out (numbered, so "cut 4" can be named to the agent)
      let n = 0; v1().forEach((c, i) => { const p = v1()[i - 1]; const gap = !p ? c.in > 0.05 : p.src !== c.src || Math.abs(p.out - c.in) > 0.02; if (!gap) return; n++;
        const x = X(c.start); if (x < LEFT - 10 || x > W) return; g.fillStyle = 'oklch(72% 0.15 12)'; g.fillRect(x - 1, L1[0] - 6, 2, L1[1] + 6); rr(x - 11, L1[0] - 21, 22, 15, 4); g.fill(); g.fillStyle = 'oklch(14% 0.028 290)'; g.font = '600 10px Geist Mono, monospace'; g.textAlign = 'center'; g.fillText(n, x, L1[0] - 10); g.textAlign = 'left'; });
      if (pendingC) { g.setLineDash([5, 4]); g.strokeStyle = 'oklch(80% 0.15 62)'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(pendingC.t), RY); g.lineTo(X(pendingC.t), H); g.stroke(); g.setLineDash([]);
        if (mouse) { const a = Math.min(pendingC.t, Tm(mouse.x)), b = Math.max(pendingC.t, Tm(mouse.x)); g.fillStyle = 'oklch(80% 0.15 62 / .15)'; g.fillRect(X(a), RY, (b - a) * pps, H); } }
      g.fillStyle = 'oklch(69% 0.026 295)'; g.font = '12px Geist, sans-serif'; g.fillText(`length ${fmt(total())} · ${v1().length} clips`, LEFT, H - 10);
    }
    if (mouse && mouse.x > LEFT && !drag) { g.strokeStyle = '#ffffff55'; g.lineWidth = 1; g.beginPath(); g.moveTo(mouse.x, RY); g.lineTo(mouse.x, H); g.stroke(); g.fillStyle = '#fff'; g.font = '10px Geist Mono, monospace'; g.fillText(fmt(Tm(mouse.x)), mouse.x + 4, RY + 12); }
    const px = X(T); g.fillStyle = 'oklch(72% 0.15 12)'; g.fillRect(px - 1, 0, 2, H); g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 6, 0); g.lineTo(px, 8); g.fill();
  }

  // ---------- editing
  function hit(mx, my) {
    if (view !== 'after') return null;
    for (const c of [...clips].reverse()) { const [x, y, w, hh] = clipRect(c); if (mx >= x && mx <= x + w && my >= y && my <= y + hh) return { c, edge: mx - x < 8 ? 'l' : x + w - mx < 8 ? 'r' : null }; }
    return null;
  }
  const laneAt = my => my >= L2[0] && my <= L2[0] + L2[1] ? 1 : my >= L1[0] - 6 && my <= L1[0] + L1[1] + 6 ? 0 : -1;
  function splitAt(t, lane) {
    layout(); const c = clips.find(c => c.track === lane && t > c.start + 0.04 && t < c.start + dur(c) - 0.04); if (!c) return false;
    const s = c.in + (t - c.start), n = { ...c, id: uid++, in: s }; c.out = s; if (lane === 1) n.start = t; clips.splice(clips.indexOf(c) + 1, 0, n); return true;
  }
  function pressC() {
    if (view !== 'after' || !mouse) return; const t = Tm(mouse.x), lane = laneAt(mouse.y) === 1 ? 1 : 0;
    snap();
    if (!pendingC) { if (!splitAt(t, lane)) { hist.pop(); return; } pendingC = { t, lane }; hint.hidden = false; }
    else { splitAt(t, pendingC.lane); layout(); const a = Math.min(pendingC.t, t), b = Math.max(pendingC.t, t); sel = new Set(clips.filter(c => c.track === pendingC.lane && c.start >= a - 0.03 && c.start + dur(c) <= b + 0.03).map(c => c.id)); pendingC = null; hint.hidden = true; }
    changed();
  }
  function del() { if (!sel.size) return; snap(); clips = clips.filter(c => !sel.has(c.id)); sel.clear(); merge(); changed(); }
  const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.onpointermove = e => { mouse = pos(e);
    if (drag) { const dt = (mouse.x - drag.x0) / pps, c = drag.c, max = S[c.src].dur || Infinity;
      if (drag.edge === 'l') { c.in = Math.min(c.out - MIN, Math.max(0, drag.o.in + dt)); if (c.track === 1) c.start = Math.max(0, drag.o.start + (c.in - drag.o.in)); }
      else if (drag.edge === 'r') c.out = Math.max(c.in + MIN, Math.min(max, drag.o.out + dt));
      else { if (Math.abs(mouse.x - drag.x0) > 3 || Math.abs(mouse.y - drag.y0) > 3) drag.moved = true; if (c.track === 1 && laneAt(mouse.y) !== 0) c.start = Math.max(0, drag.o.start + dt); }
    } else { const hh = hit(mouse.x, mouse.y); cv.style.cursor = hh?.edge ? 'ew-resize' : hh ? 'grab' : 'default'; }
    draw(); };
  cv.onpointerleave = () => { mouse = null; draw(); };
  cv.onpointerdown = e => {
    const { x, y } = pos(e); cv.setPointerCapture(e.pointerId);
    if (y < RY || view !== 'after') { seekTo(Tm(x)); return; }
    const hh = hit(x, y);
    if (!hh) { sel.clear(); seekTo(Tm(x)); return; }
    if (e.shiftKey) sel.has(hh.c.id) ? sel.delete(hh.c.id) : sel.add(hh.c.id); else if (!sel.has(hh.c.id)) sel = new Set([hh.c.id]);
    snap(); drag = { c: hh.c, edge: hh.edge, x0: x, y0: y, o: { ...hh.c } }; draw();
  };
  cv.onpointerup = () => {
    if (!drag) return; const c = drag.c, o = drag.o;
    if (!drag.edge && drag.moved && mouse) { const lane = laneAt(mouse.y), t = Tm(mouse.x);
      if (lane === 1) { const was = c.track; c.track = 1; c.start = Math.max(0, was === 1 ? c.start : t); }
      else if (lane === 0) { clips.splice(clips.indexOf(c), 1); c.track = 0; delete c.start; layout(); const at = v1().find(x => x.start + dur(x) / 2 > t); clips.splice(at ? clips.indexOf(at) : clips.length, 0, c); }
    }
    const same = c.in === o.in && c.out === o.out && c.track === o.track && (c.track === 0 ? !drag.moved : c.start === o.start);
    drag = null;
    if (same) { hist.pop(); draw(); return; }
    merge(); changed();
  };
  cv.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey) { const t = mouse ? Tm(mouse.x) : T; pps = Math.min(600, Math.max(1, pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); if (mouse) scroll = Math.max(0, t - (mouse.x - LEFT) / pps); } else scroll = Math.max(0, scroll + (e.deltaY + e.deltaX) / pps); draw(); }, { passive: false });
  function dragFromBin(e, k) {
    e.preventDefault(); const gh = h('div', { class: 'rc-ghost' }, S[k].name); document.body.append(gh);
    const mv = ev => { gh.style.left = ev.clientX + 10 + 'px'; gh.style.top = ev.clientY + 10 + 'px'; };
    const up = ev => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); gh.remove();
      const r = cv.getBoundingClientRect(), lane = laneAt(ev.clientY - r.top); if (view !== 'after' || lane < 0 || ev.clientX < r.left + LEFT || ev.clientX > r.right) return;
      snap(); const t = Tm(ev.clientX - r.left), n = { id: uid++, src: k, in: 0, out: Math.min(S[k].dur || 5, lane === 1 ? 6 : S[k].dur || 5), track: lane };
      if (lane === 1) { n.start = Math.max(0, t); clips.push(n); } else { layout(); const at = v1().find(x => x.start + dur(x) / 2 > t); clips.splice(at ? clips.indexOf(at) : clips.length, 0, n); }
      changed(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); mv(e);
  }
  const onKey = e => {
    if (e.target.closest?.('input,textarea,[contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'c' && !e.ctrlKey && !e.metaKey) pressC();
    else if (k === 'delete' || k === 'backspace') { e.preventDefault(); del(); }
    else if (k === 'escape') { pendingC = null; hint.hidden = true; sel.clear(); draw(); }
    else if (k === ' ') { e.preventDefault(); toggle(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  };
  addEventListener('keydown', onKey);

  // ---------- playback: After plays the edit (jumping over the cuts), Before plays the first V1 source as recorded
  function setView(v) { view = v; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); modeEl.textContent = v.toUpperCase(); modeEl.classList.toggle('before', v === 'before'); stop(); T = 0; pendingC = null; hint.hidden = true; fit(); sync(true); }
  function stop() { playing = false; Object.values(vids).forEach(v => v.pause()); }
  function seekTo(t) { T = Math.max(0, Math.min(view === 'before' ? beforeLen() : total(), t)); sync(true); draw(); }
  function toggle() { if (playing) stop(); else { playing = true; last = performance.now(); } }
  function show(main, top) { for (const [k, v] of Object.entries(vids)) { v.classList.toggle('on', k === main || k === top); v.classList.toggle('top', k === top); v.classList.toggle('corner', k === main && !!top); if (k !== main && k !== top) v.pause(); } }
  // A seek takes ~150 ms on a big recording: never start another while one runs, or the player chases the clock and swallows the words after every join.
  function follow(v, s, force, tol = 0.15) { if (force || (!v.seeking && Math.abs(v.currentTime - s) > tol)) v.currentTime = s; if (playing && v.paused) v.play().catch(() => { }); else if (!playing && !v.paused) v.pause(); }
  function sync(force) {
    if (view === 'before') { const k = beforeSrcs()[0]; if (!k) return; show(k, null); vids[k].muted = false; follow(vids[k], T, force); return; }
    layout(); const c1 = v1().find(c => T >= c.start && T < c.start + dur(c)), c2 = clips.find(c => c.track === 1 && T >= c.start && T < c.start + dur(c));
    const top = c2 && c2.src !== c1?.src ? c2.src : null;
    show(c1?.src || null, top);
    if (c1) { vids[c1.src].muted = false; follow(vids[c1.src], c1.in + T - c1.start, force, c1 !== lastC1 ? 0.03 : 0.15); } lastC1 = c1;
    if (top) { vids[top].muted = true; follow(vids[top], c2.in + T - c2.start, force); }
  }
  let last = performance.now(), raf = 0, lastC1 = null;
  const seeking = () => Object.values(vids).some(v => v.classList.contains('on') && !v.muted && v.seeking);
  function tick(now) { const dt = (now - last) / 1000; last = now;
    if (playing) { if (!seeking()) T += dt; /* the clock waits for a seek, so no speech is skipped */ const end = view === 'before' ? beforeLen() : total(); if (T >= end) { T = end; stop(); } sync(false);
      const W = cv.width / devicePixelRatio; if (X(T) > W - 40) scroll += (W - LEFT - 80) / pps; draw(); }
    tcEl.textContent = fmt(T); raf = requestAnimationFrame(tick); }
  raf = requestAnimationFrame(tick);

  async function approve() {
    approveBtn.disabled = true;
    try {
      clearTimeout(saveTimer); const r = await api(`/api/project/${id}/roughcut/approve`, { method: 'POST', body: editList() }); setStatus('approved', `${fmt(r.length)} long`);
      const msg = `Rough cut approved (${fmt(r.length)}). Go on to the storyboard.`;
      try { await navigator.clipboard.writeText(msg); } catch { }
      toast('Approved. Claude carries on in the chat; the storyboard opens here when it is ready.');
      goNext('roughcut', 2200);
    } catch (e) { toast(e.message, true); } finally { approveBtn.disabled = false; }
  }

  const ro = new ResizeObserver(fit); ro.observe(cv.parentElement);
  fit(); sync(true);
  return () => { removeEventListener('keydown', onKey); cancelAnimationFrame(raf); ro.disconnect(); stop(); if (saveTimer) saveNow(); };
}
