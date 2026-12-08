// The chain at the top of every page: Rough cut → Storyboard → Edit → Render. A step opens when it has something to
// show; approving one moves on to the next, which waits (and loads by itself) until Claude has made it.
import { h, api } from './kit.js';
export const STEPS = [['roughcut', 'Rough cut', '/ui/roughcut.html'], ['storyboard', 'Storyboard', '/ui/storyboard.html'], ['edit', 'Edit', '/ui/review.html'], ['render', 'Render', '/ui/render.html']];
const css = `.steps{height:44px;display:flex;align-items:center;gap:6px;padding:0 14px;background:var(--color-paper);border-bottom:1px solid var(--color-rule);font:13px var(--font-body)}
.steps .ttl{font:12px var(--font-outlier);color:var(--color-muted);margin-right:10px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.steps a{display:flex;align-items:center;gap:8px;padding:5px 12px;border-radius:99px;color:var(--color-ink-2);border:1px solid transparent}
.steps a b{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;font:600 11px var(--font-outlier);background:var(--color-paper-3);color:var(--color-muted)}
.steps a.on{border-color:var(--color-accent);color:var(--color-ink)}.steps a.on b{background:var(--color-accent);color:var(--color-accent-ink)}
.steps a.done b{background:var(--color-live);color:var(--color-accent-ink)}.steps a.wait{opacity:.45}
.steps i{width:22px;height:1px;background:var(--color-rule-2)}`;
export async function mountSteps(current) {
  const s = await api('/api/state');
  document.head.append(h('style', {}, css));
  const bar = h('nav', { class: 'steps', 'aria-label': 'Editing steps' }, h('span', { class: 'ttl' }, s.title));
  STEPS.forEach(([key, name, href], i) => {
    const st = s[key], done = st === 'approved';
    if (i) bar.append(h('i'));
    bar.append(h('a', { href, class: (key === current ? 'on ' : '') + (done ? 'done' : st ? '' : 'wait'), title: done ? 'Approved' : st ? 'Waiting for your review' : 'Not made yet', 'aria-current': key === current ? 'step' : null }, h('b', {}, done ? '✓' : String(i + 1)), name));
  });
  document.body.prepend(bar); document.documentElement.style.setProperty('--rc-top', '44px');
  return s;
}
export const next = current => { const i = STEPS.findIndex(x => x[0] === current); return STEPS[i + 1]?.[2] || null; };
export const goNext = (current, ms = 1400) => setTimeout(() => { const n = next(current); if (n) location.href = n; }, ms);
// a step with nothing to show yet: say whose turn it is, and load by itself when Claude has made it
export function waitFor(page, key, text) {
  page.append(h('div', { class: 'empty' }, h('p', { style: { fontSize: '16px', color: 'var(--color-ink)' } }, text), h('p', {}, 'This page loads by itself when it is ready.')));
  const t = setInterval(async () => { try { if ((await api('/api/state'))[key]) { clearInterval(t); location.reload(); } } catch { } }, 3000);
}
