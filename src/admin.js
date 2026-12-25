// The stats page for the owner. It holds no secrets: the database checks the name and password
// on every request and only then returns numbers. See supabase/analytics.sql.
import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/familjen-grotesk/wght.css';
import './admin.css';
import { RealtimeClient } from '@supabase/realtime-js';
import { backend } from './net/config.js';
import { WORLDS } from './world/worlds.js';

// Same order as render/cars.js. Kept here so this page does not load the 3D engine.
const CARS = ['Wedge', 'Rover', 'Hearse', 'Comet', 'Brute', 'Pup'];
const PAINTS = [['Red', '#ff4d2e'], ['Amber', '#ffb300'], ['Lime', '#c8f031'], ['Mint', '#19e0a4'], ['Sky', '#22b8ff'], ['Violet', '#7a6bff'], ['Pink', '#ff4fa8'], ['Bone', '#f4efe6']];
const MODES = { public: 'With anyone', private: 'With friends', practice: 'Practice' };
const DEVICES = { phone: 'Phone', desktop: 'Desktop' };

const $ = (s) => document.querySelector(s);
const num = (n) => (n == null ? 'n/a' : Number(n).toLocaleString('en'));
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };
const day = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const worldName = (w) => WORLDS[w]?.name ?? `World ${w}`;

let creds = null, days = 30, busy = false;
try { creds = JSON.parse(sessionStorage.getItem('ld-admin')); days = +localStorage.getItem('ld-admin-days') || 30; } catch { /* private window */ }

async function rpc(fn, body) {
  const r = await fetch(`${backend.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: backend.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 404) throw new Error('The stats database is not set up yet. Run supabase/analytics.sql in Supabase first.');
  if (!r.ok) throw new Error('Could not reach the database. Try again in a moment.');
  return r.json();
}

function show(signedIn) { $('#login').hidden = signedIn; $('#board').hidden = !signedIn; }
function signOut(msg = '') {
  creds = null; try { sessionStorage.removeItem('ld-admin'); } catch { /* fine */ }
  live.stop(); show(false); $('#msg').textContent = msg; $('#p').value = '';
}

async function load() {
  if (busy || !creds) return;
  busy = true; $('#refresh').disabled = true; document.querySelector('.go').disabled = true;
  try {
    const d = await rpc('ld_stats', { u: creds.u, p: creds.p, days });
    if (!d?.ok) { signOut('That name and password did not match.'); return; }
    try { sessionStorage.setItem('ld-admin', JSON.stringify(creds)); } catch { /* fine */ }
    show(true); render(d); live.start();
  } catch (e) {
    if ($('#board').hidden) $('#msg').textContent = e.message; else $('#stamp').textContent = e.message;
  } finally { busy = false; $('#refresh').disabled = false; document.querySelector('.go').disabled = false; }
}

// ---------- pieces ----------
const tile = (label, value, sub) => el('div', { className: 'tile' }, el('span', { textContent: label }), el('b', { textContent: value }), sub ? el('i', { textContent: sub }) : null);

/** Horizontal bars. rows: { name, value, tip, swatch } */
function bars(target, rows, none = 'Nothing yet in this period.') {
  target.replaceChildren();
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!max) { target.append(el('p', { className: 'empty', textContent: none })); return; }
  const list = el('div', { className: 'bars' });
  for (const r of rows) {
    const fill = el('div', { className: 'fill' }); fill.style.width = `${(r.value / max) * 100}%`;
    if (!r.value) fill.style.visibility = 'hidden';
    const sw = r.swatch ? el('i', { className: 'sw' }) : null; if (sw) sw.style.background = r.swatch;
    const row = el('div', { className: 'bar' },
      el('div', { className: 'name' }, sw, el('span', { textContent: r.name, title: r.name })),
      el('div', { className: 'track' }, fill, el('span', { className: 'val', textContent: num(r.value) })));
    row.dataset.tip = `${r.name}|${r.tip ?? num(r.value)}`;
    list.append(row);
  }
  target.append(list);
}

const top = (v) => { if (v <= 4) return 4; const p = 10 ** Math.floor(Math.log10(v)); for (const m of [1, 2, 4, 6, 8, 10]) if (v <= m * p) return m * p; return 10 * p; };

/** Columns per day. series: { key, label, cls }. Two series are stacked with a gap between them. */
function cols(target, data, series, unit) {
  target.replaceChildren();
  const total = (d) => series.reduce((a, s) => a + d[s.key], 0);
  const peak = Math.max(0, ...data.map(total));
  if (!peak) { target.append(el('p', { className: 'empty', textContent: 'Nothing yet in this period.' })); return; }
  const W = 560, H = 210, L = 34, R = 6, T = 10, B = 22, pw = W - L - R, ph = H - T - B, max = top(peak);
  const band = pw / data.length, bw = Math.max(1, Math.min(24, band - 2)), y = (v) => T + ph - (v / max) * ph;
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'cols'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${unit} per day. The numbers are in the table below.`);
  const add = (tag, attrs, text) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; svg.append(n); return n; };
  for (const v of [0, max / 2, max]) { add('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }); add('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, num(v)); }
  const every = Math.ceil(data.length / 6);
  data.forEach((d, i) => {
    const x = L + i * band + (band - bw) / 2; let base = 0;
    const live = series.filter((s) => d[s.key] > 0);
    live.forEach((s, j) => {
      const y1 = y(base + d[s.key]), y0 = y(base) - (j ? 2 : 0), h = Math.max(1, y0 - y1), r = j === live.length - 1 ? Math.min(4, bw / 2, h) : 0;
      add('path', { class: s.cls, d: `M${x},${y1 + h}V${y1 + r}q0,${-r} ${r},${-r}H${x + bw - r}q${r},0 ${r},${r}V${y1 + h}Z` });
      base += d[s.key];
    });
    if (i % every === 0 || i === data.length - 1) if (i === data.length - 1 || data.length - 1 - i >= every / 2) add('text', { x: L + i * band + band / 2, y: H - 6, 'text-anchor': 'middle' }, day(d.d));
    add('rect', { class: 'hit', x: L + i * band, y: T, width: band, height: ph, 'data-tip': [day(d.d), ...series.map((s) => `${s.label}: ${num(d[s.key])}`), ...(series.length > 1 ? [`Total: ${num(total(d))}`] : [])].join('|') });
  });
  target.append(svg);
  if (series.length > 1) target.append(el('div', { className: 'legend' }, ...series.map((s) => { const i = el('i'); i.style.background = `var(--series-${s.cls.slice(1)})`; return el('span', {}, i, s.label); })));
  const table = el('table', {}, el('tr', {}, el('th', { textContent: 'Day' }), ...series.map((s) => el('th', { className: 'n', textContent: s.label }))));
  for (const d of [...data].reverse()) table.append(el('tr', {}, el('td', { textContent: day(d.d) }), ...series.map((s) => el('td', { className: 'n', textContent: num(d[s.key]) }))));
  target.append(el('details', {}, el('summary', { textContent: 'Show the numbers' }), el('div', { className: 'scroll' }, table)));
}

function render(d) {
  const t = d.total, f = d.funnel;
  document.querySelectorAll('.range button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.days === d.days)));
  $('#stamp').textContent = `Last ${d.days} days. Updated ${new Date(d.at).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}. ${num(d.ever.visitors)} visitors and ${num(d.ever.rounds)} rounds since the start.`;

  $('#kpis').replaceChildren(
    tile('Visitors', num(t.visitors), `${num(d.today.visitors)} today`),
    tile('Players', num(t.players), `${pct(t.players, t.visitors)} of visitors`),
    tile('Rounds played', num(t.rounds), `${num(d.today.rounds)} today`),
    tile('Minutes driven', num(Math.round(t.minutes)), t.players ? `${(t.minutes / t.players).toFixed(1)} per player` : ''),
    tile('Seconds in the dark', t.survive == null ? 'n/a' : num(Math.round(t.survive)), 'average, before the sun wins'),
    tile('Win rate', pct(t.wins, t.rounds), `${num(t.wins)} rounds won`),
  );

  const daily = d.daily.map((x) => ({ ...x, back: Math.max(0, x.visitors - x.fresh) }));
  cols($('#c-visitors'), daily, [{ key: 'fresh', label: 'New', cls: 's1' }, { key: 'back', label: 'Returning', cls: 's2' }], 'Visitors');
  cols($('#c-rounds'), daily, [{ key: 'rounds', label: 'Rounds', cls: 's1' }], 'Rounds');

  const step = (name, v) => ({ name, value: v, tip: `${num(v)} of ${num(f.visited)} visitors (${pct(v, f.visited)})` });
  bars($('#c-funnel'), [step('Opened the game', f.visited), step('Started a game', f.played), step('Finished a round', f.finished), step('Played 3 or more rounds', f.stayed), step('Came back another day', f.returned)]);

  const by = (list, key) => new Map(list.map((x) => [x[key], x]));
  const worlds = by(d.worlds, 'w');
  bars($('#c-worlds'), WORLDS.map((w) => ({ name: `${w.name} (${w.level})`, value: worlds.get(w.id)?.plays ?? 0 })));
  const wt = el('table', {}, el('tr', {}, ...['World', 'Rounds', 'Avg seconds', 'Win rate'].map((h, i) => el('th', { className: i ? 'n' : '', textContent: h }))));
  for (const w of WORLDS) { const x = worlds.get(w.id) ?? {}; wt.append(el('tr', {}, el('td', { textContent: w.name }), el('td', { className: 'n', textContent: num(x.rounds ?? 0) }), el('td', { className: 'n', textContent: x.survive == null ? 'n/a' : num(Math.round(x.survive)) }), el('td', { className: 'n', textContent: pct(x.wins ?? 0, x.rounds ?? 0) }))); }
  $('#t-worlds').replaceChildren(wt);

  const cars = by(d.cars, 'b'), paints = by(d.paints, 'c'), modes = by(d.modes, 'm'), devs = by(d.devices, 'dev');
  bars($('#c-cars'), CARS.map((name, i) => ({ name, value: cars.get(i)?.plays ?? 0 })));
  bars($('#c-paints'), PAINTS.map(([name, swatch], i) => ({ name, swatch, value: paints.get(i)?.plays ?? 0 })));
  bars($('#c-modes'), Object.entries(MODES).map(([k, name]) => ({ name, value: modes.get(k)?.plays ?? 0, tip: `${num(modes.get(k)?.plays ?? 0)} games, ${num(modes.get(k)?.rounds ?? 0)} rounds` })));
  bars($('#c-devices'), Object.entries(DEVICES).map(([k, name]) => ({ name, value: devs.get(k)?.visitors ?? 0 })));
  bars($('#c-refs'), d.refs.map((r) => ({ name: r.ref === 'direct' ? 'Direct' : r.ref, value: r.visitors })));

  $('#friends').replaceChildren(
    tile('Private worlds opened', num(t.invites)),
    tile('Invite links shared', num(t.shares)),
    tile('Arrived by a link', num(t.arrivals), 'visitors'),
    tile('Rounds with company', num(t.together), `${pct(t.together, t.rounds)} of rounds`),
    tile('People per online round', t.crowd == null ? 'n/a' : String(t.crowd), 'average'),
  );

  const what = (r) => ({ visit: 'Opened the game', play: `Started: ${(MODES[r.m] ?? 'a game').toLowerCase()}`, round: 'Finished a round', invite: 'Opened a private world', share: 'Shared an invite link' })[r.k] ?? r.k;
  const result = (r) => (r.k !== 'round' ? '' : r.won ? 'Won' : r.secs == null ? 'Joined late' : `${Math.round(r.secs)} s in the dark`);
  const rt = el('table', {}, el('tr', {}, ...['When', 'Driver', 'What', 'World', 'Car', 'People', 'Result'].map((h) => el('th', { textContent: h }))));
  for (const r of d.recent) rt.append(el('tr', {}, ...[new Date(r.ts).toLocaleString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), r.v, what(r), r.w == null ? '' : worldName(r.w), r.b == null ? '' : CARS[r.b] ?? '', r.n ?? '', result(r)].map((x) => el('td', { textContent: String(x) }))));
  $('#recent').replaceChildren(d.recent.length ? rt : el('p', { className: 'empty', textContent: 'Nothing has happened yet. Open the game and play a round.' }));
}

// ---------- who is on the public worlds right now ----------
const live = {
  client: null, ch: null,
  start() {
    if (this.client) return;
    this.client = new RealtimeClient(`${backend.url.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: backend.key } });
    this.client.connect();
    this.ch = this.client.channel('ld2-lobby');
    this.ch.on('presence', { event: 'sync' }, () => this.draw()).subscribe();
    this.draw();
  },
  stop() { this.client?.disconnect(); this.client = this.ch = null; },
  draw() {
    const rooms = new Map();
    for (const l of Object.values(this.ch?.presenceState() ?? {})) for (const v of l) if (/^[A-Z]{4}$/.test(v.room) && v.n > 0) rooms.set(v.room, { n: Math.max(rooms.get(v.room)?.n ?? 0, Math.min(8, v.n | 0)), w: v.w });
    const people = [...rooms.values()].reduce((a, r) => a + r.n, 0), box = $('#live');
    box.classList.toggle('on', people > 0);
    box.replaceChildren(el('i', { className: 'dot' }),
      el('b', { textContent: people ? `${people} ${people === 1 ? 'driver' : 'drivers'} on ${rooms.size} public ${rooms.size === 1 ? 'world' : 'worlds'} right now` : 'Nobody is on a public world right now' }),
      ...[...rooms].map(([code, r]) => el('span', { className: 'room', textContent: `${worldName(r.w)} ${code}: ${r.n}` })),
      el('span', { className: 'dim', textContent: 'Private worlds are not listed.' }));
  },
};

// ---------- hover notes ----------
const tip = $('#tip');
addEventListener('pointermove', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) { tip.hidden = true; return; }
  const [head, ...lines] = t.dataset.tip.split('|');
  tip.replaceChildren(el('b', { textContent: head }), ...lines.map((l) => el('span', { textContent: l, style: 'display:block' })));
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, e.clientX + 14))}px`;
  tip.style.top = `${e.clientY + 18 + h > innerHeight ? e.clientY - h - 12 : e.clientY + 18}px`;
});
addEventListener('pointerleave', () => { tip.hidden = true; }, true);

// ---------- controls ----------
$('#signin').addEventListener('submit', (e) => { e.preventDefault(); creds = { u: $('#u').value.trim(), p: $('#p').value }; $('#msg').textContent = 'Checking'; load(); });
document.querySelectorAll('.range button').forEach((b) => b.addEventListener('click', () => { days = +b.dataset.days; try { localStorage.setItem('ld-admin-days', days); } catch { /* fine */ } load(); }));
$('#refresh').addEventListener('click', load);
$('#out').addEventListener('click', () => signOut());
show(false);
if (creds?.u && creds?.p) load();
