// The stats page and the game's statistics, without touching the real database.
// node test/admin.mjs [outDir]   Needs the dev server on 5199.
import { chromium } from 'playwright-core';
const out = process.argv[2], base = process.env.BASE ?? 'http://127.0.0.1:5199/';
let bad = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) bad++; };
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });

// 1. The game sends the right events.
{
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), sent = [];
  await p.route('**/rest/v1/rpc/ld_track', (r) => { sent.push(...r.request().postDataJSON().events); r.fulfill({ status: 204, body: '' }); });
  await p.goto(base + '?stats&go=solo&world=2&car=4'); await p.waitForFunction(() => window.__ld?.S.playing, null, { timeout: 20000 });
  await p.evaluate(() => { const { match: m, S } = __ld; m.round.startAt = m.now() - 30; for (const c of m.cars.values()) if (c !== S.me) { c.state = 'ember'; } });
  await p.waitForFunction(() => __ld.match.round.endAt, null, { timeout: 20000 }); await p.waitForTimeout(3500);
  const kinds = sent.map((e) => e.k), round = sent.find((e) => e.k === 'round'), play = sent.find((e) => e.k === 'play');
  ok(kinds.includes('visit') && kinds.includes('play') && kinds.includes('round'), 'game sent visit, play, round: ' + kinds.join(','));
  ok(play?.m === 'practice' && play.w === 2 && play.b === 4, 'play carries mode, world, car: ' + JSON.stringify(play));
  ok(round?.w === 2 && round.dur > 5 && typeof round.won === 'boolean' && round.n === 1, 'round carries the result: ' + JSON.stringify(round));
  ok(sent.every((e) => /^[a-z0-9]{8,24}$/.test(e.v) && /^[a-z0-9]{8,24}$/.test(e.s)) && !JSON.stringify(sent).includes('Nobody'), 'only random ids, no names');
  await p.close();
  const q = await b.newPage(); let n = 0;
  await q.route('**/rest/v1/rpc/ld_track', (r) => { n++; r.fulfill({ status: 204, body: '' }); });
  await q.goto(base + '?go=solo'); await q.waitForFunction(() => window.__ld?.S.playing, null, { timeout: 20000 }); await q.waitForTimeout(3500);
  ok(n === 0, 'tests and local runs send nothing'); await q.close();
}

// 2. The stats page.
{
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.UTC(2026, 10, 26 + i)).toISOString().slice(0, 10), v = Math.round(20 + i * 2.2 + 14 * Math.sin(i)); return { d, visitors: v, fresh: Math.round(v * 0.6), players: Math.round(v * 0.7), rounds: v * 3 }; });
  const stats = { ok: true, days: 30, at: new Date().toISOString(),
    total: { visitors: 1240, players: 866, plays: 1502, rounds: 4410, wins: 512, minutes: 9480.5, survive: 71.4, crowd: 2.6, together: 1890, invites: 212, shares: 164, arrivals: 301 },
    ever: { visitors: 1810, rounds: 6020, since: '2026-11-01T00:00:00Z' }, today: { visitors: 96, rounds: 311 }, daily: days,
    worlds: [{ w: 0, plays: 420, rounds: 1310, survive: 96.2, wins: 240 }, { w: 1, plays: 810, rounds: 2400, survive: 68.8, wins: 220 }, { w: 2, plays: 272, rounds: 700, survive: 41.5, wins: 52 }],
    cars: [310, 205, 140, 392, 288, 167].map((plays, b) => ({ b, plays })), paints: [240, 130, 95, 180, 310, 220, 160, 167].map((plays, c) => ({ c, plays })),
    modes: [{ m: 'public', plays: 980, rounds: 3000 }, { m: 'private', plays: 390, rounds: 1100 }, { m: 'practice', plays: 132, rounds: 310 }],
    devices: [{ dev: 'desktop', visitors: 790 }, { dev: 'phone', visitors: 450 }],
    refs: [{ ref: 'direct', visitors: 820 }, { ref: 'news.ycombinator.com', visitors: 210 }, { ref: 'reddit.com', visitors: 120 }, { ref: 't.co', visitors: 90 }],
    funnel: { visited: 1240, played: 866, finished: 702, stayed: 388, returned: 214 },
    recent: [{ ts: new Date().toISOString(), v: 'k3xq', k: 'round', m: 'public', w: 1, b: 3, c: 4, n: 3, secs: 88, won: false, dev: null }, { ts: new Date().toISOString(), v: 'k3xq', k: 'play', m: 'public', w: 1, b: 3, c: 4, n: 3 }, { ts: new Date().toISOString(), v: '9fa1', k: 'round', m: 'private', w: 2, b: 0, c: 1, n: 2, secs: 140, won: true }, { ts: new Date().toISOString(), v: '9fa1', k: 'invite' }, { ts: new Date().toISOString(), v: 'k3xq', k: 'visit', dev: 'phone' }] };
  for (const [name, w, h] of [['desk', 1366, 900], ['phone', 390, 844]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } }); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); let asked = null;
    await p.route('**/rest/v1/rpc/ld_stats', (r) => { asked = r.request().postDataJSON(); r.fulfill({ json: asked.p === 'right-password' ? stats : { ok: false } }); });
    await p.goto(base + 'admin.html'); await p.waitForSelector('#signin');
    ok(await p.isHidden('#board'), name + ': numbers are hidden before sign in');
    await p.fill('#u', 'boss'); await p.fill('#p', 'wrong'); await p.click('.go'); await p.waitForFunction(() => /did not match/.test(document.querySelector('#msg').textContent));
    ok(await p.isHidden('#board'), name + ': a wrong password is refused');
    await p.fill('#p', 'right-password'); await p.click('.go'); await p.waitForSelector('#board:not([hidden])');
    ok(asked.u === 'boss' && asked.days === 30, name + ': asks the database with the name, password and period');
    ok((await p.textContent('#kpis')).includes('1,240') && (await p.locator('svg.cols').count()) === 2 && (await p.locator('.bar').count()) > 20, name + ': tiles, two charts and bars are drawn');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ': nothing spills sideways');
    await p.locator('svg.cols .hit').nth(12).hover(); ok(await p.isVisible('#tip'), name + ': hovering a day shows its numbers');
    ok(!errs.length, name + ': no page errors ' + errs.join(' | '));
    if (out) await p.screenshot({ path: `${out}/admin-${name}.jpg`, type: 'jpeg', quality: 72, fullPage: true });
    await p.click('#out'); ok(await p.isHidden('#board') && await p.evaluate(() => !sessionStorage.getItem('ld-admin')), name + ': sign out forgets the password');
    await p.close();
  }
}
await b.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0);
