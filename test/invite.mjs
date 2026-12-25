// Friends-only worlds. node test/invite.mjs [baseUrl]
// A opens a private world from the menu. B follows the copied link with a different world picked.
// Checks: link is copied, B lands in A's world on A's planet, a stranger pressing Drive does not.
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://127.0.0.1:5199/';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
const open = async (url, name) => {
  const c = await b.newContext({ viewport: { width: 1000, height: 640 }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
  p.on('pageerror', (e) => ok(false, `${name} page error ${e.message}`));
  await p.addInitScript((n) => localStorage.setItem('ld-name', n), name);
  await p.goto(url); await p.waitForFunction(() => window.__ld?.match);
  return p;
};
const state = (p) => p.evaluate(() => ({ room: __ld.S.room, priv: __ld.S.priv, players: __ld.net?.players.size, world: __ld.match.world.name, url: location.href, share: !document.querySelector('#share').hidden, label: document.querySelector('#room').textContent }));
try {
  const A = await open(`${base}?world=2&keep`, 'Ada');
  await A.click('#make'); await A.waitForFunction(() => __ld.S.playing && __ld.S.room && __ld.match.round.n > 0, null, { timeout: 25000 });
  const link = await A.evaluate(() => navigator.clipboard.readText());
  let a = await state(A);
  ok(/^[A-Z]{6}$/.test(a.room) && a.priv, `private world opened: ${a.room}`);
  ok(link === `${base}?join=${a.room}`, `invite link copied: ${link}`);
  ok(a.url.includes(`join=${a.room}`) && a.share, 'address bar holds the invite, and the copy button shows');

  const B = await open(`${link}&world=0&keep`, 'Bo');
  const menu = await B.evaluate(() => ({ banner: !document.querySelector('#invited').hidden, btn: document.querySelector('#play').textContent, worlds: document.querySelector('#worlds').hidden }));
  ok(menu.banner && /Join friends/.test(menu.btn) && menu.worlds, `friend sees the invite: "${menu.btn}"`);
  await B.click('#play'); await B.waitForFunction(() => __ld.S.playing && __ld.net?.players.size === 2 && __ld.match.round.n > 0, null, { timeout: 25000 });
  await A.waitForFunction(() => __ld.net.players.size === 2, null, { timeout: 10000 });
  a = await state(A); const bb = await state(B);
  ok(bb.room === a.room && bb.priv, `friend is in the same world: ${bb.room}`);
  ok(bb.world === 'Cinder' && a.world === 'Cinder', `both on the host's planet: ${a.world}, ${bb.world}`);
  ok(/Private world/.test(bb.label), `HUD says: ${bb.label}`);

  const C = await open(`${base}?world=2&keep`, 'Cy');
  await C.click('#play'); await C.waitForFunction(() => __ld.S.playing && __ld.S.room, null, { timeout: 25000 });
  const c = await state(C);
  ok(c.room !== a.room && !c.priv && !c.share, `a stranger pressing Drive lands elsewhere: ${c.room}`);
  a = await state(A); ok(a.players === 2, `private world still has two: ${a.players}`);

  await B.click('#quit'); await B.waitForTimeout(600);
  const after = await B.evaluate(() => ({ url: location.search, banner: !document.querySelector('#invited').hidden, btn: document.querySelector('#play').textContent }));
  ok(!after.url.includes('join') && !after.banner && /Drive/.test(after.btn), 'leaving clears the invite');
} catch (e) { ok(false, e.message); }
await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
