// Friends-only lobby flow. node test/invite.mjs [baseUrl]
// Checks: creator waits in lobby, friend joins lobby and waits for Start, stranger Drive goes elsewhere,
// host starts Round 1, post-game returns to lobby with results, host changes difficulty, invites a 3rd friend,
// and restarts Round 2 on the new difficulty for all three.
import { chromium } from 'playwright-core';
const base = process.argv[2] ?? 'http://127.0.0.1:5199/';
const shotDir = process.env.SHOTS || '';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
let fail = 0; const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) fail++; };
const open = async (url, name, vp = { width: 1180, height: 720 }) => {
  const c = await b.newContext({ viewport: vp, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
  p.on('pageerror', (e) => ok(false, `${name} page error ${e.message}`));
  p.on('console', (m) => { if (['warning', 'error'].includes(m.type()) && !/AudioContext|WebGL|X3595|GPU stall/.test(m.text())) console.log('   ', name, m.type(), m.text()); });
  await p.addInitScript((n) => localStorage.setItem('ld-name', n), name);
  await p.goto(url); await p.waitForFunction(() => window.__ld?.match);
  return p;
};
const state = (p) => p.evaluate(() => ({
  room: __ld.S.room, priv: __ld.S.priv, lobby: __ld.S.lobby, playing: __ld.S.playing,
  players: __ld.net?.players.size, host: __ld.net?.host, world: __ld.match.world.name,
  n: __ld.match.round.n, end: !!__ld.match.round.endAt, url: location.href,
  lobbyVis: !document.querySelector('#lobby').hidden,
  startVis: !document.querySelector('#l-start').hidden,
  startTxt: document.querySelector('#l-start b')?.textContent,
  waitVis: !document.querySelector('#l-wait').hidden,
  waitTxt: document.querySelector('#l-wait-txt')?.textContent,
  resVis: !document.querySelector('#l-result').hidden,
  resTxt: document.querySelector('#l-win')?.textContent,
  wGuest: document.querySelector('#l-wname')?.textContent,
  roster: document.querySelectorAll('#l-players li').length,
  share: !document.querySelector('#share').hidden,
  label: document.querySelector('#room').textContent,
}));

try {
  // 1. Creator makes a private room and waits in the lobby.
  const A = await open(`${base}?world=2&keep`, 'Ada');
  await A.click('#make');
  await A.waitForFunction(() => __ld.S.lobby && __ld.S.room && __ld.match.round.lobby, null, { timeout: 25000 });
  const link = await A.evaluate(() => navigator.clipboard.readText());
  let a = await state(A);
  ok(/^[A-Z]{6}$/.test(a.room) && a.priv && a.lobby && !a.playing, `creator waits in private lobby: ${a.room}`);
  ok(a.lobbyVis && a.startVis && !a.waitVis && a.n === 0, 'creator sees lobby with Start game button before Round 1');
  ok(link === `${base}?join=${a.room}`, `invite link copied: ${link}`);
  ok(a.url.includes(`join=${a.room}`), 'address bar holds the invite code');

  // 2. Friend B opens invite link and waits in the lobby for host to start.
  const B = await open(`${link}&world=0&keep`, 'Bo');
  const menu = await B.evaluate(() => ({ banner: !document.querySelector('#invited').hidden, btn: document.querySelector('#play').textContent, worlds: document.querySelector('#worlds').hidden }));
  ok(menu.banner && /Join friends/.test(menu.btn) && menu.worlds, `friend sees the invite: "${menu.btn}"`);
  await B.click('#play');
  await B.waitForFunction(() => __ld.S.lobby && __ld.net?.players.size === 2 && __ld.match.world.name === 'Cinder', null, { timeout: 25000 });
  await A.waitForFunction(() => __ld.net.players.size === 2 && document.querySelectorAll('#l-players li').length === 2, null, { timeout: 10000 });
  a = await state(A); let bb = await state(B);
  ok(bb.room === a.room && bb.priv && bb.lobby && !bb.playing, `friend waits in lobby: ${bb.room}`);
  ok(!bb.startVis && bb.waitVis && /Ada/.test(bb.waitTxt), `friend waits for host: "${bb.waitTxt}"`);
  ok(bb.wGuest === 'Cinder' && bb.world === 'Cinder' && a.world === 'Cinder', `both see host world Cinder: ${a.world}, ${bb.world}`);
  ok(a.roster === 2 && bb.roster === 2, `both see 2 drivers in lobby: ${a.roster}, ${bb.roster}`);
  if (shotDir) {
    await A.screenshot({ path: `${shotDir}/lobby-host.jpg`, type: 'jpeg', quality: 86 });
    await B.screenshot({ path: `${shotDir}/lobby-guest.jpg`, type: 'jpeg', quality: 86 });
  }

  // 3. Stranger pressing Drive lands in a different public room.
  const C = await open(`${base}?world=2&keep`, 'Cy');
  await C.click('#play'); await C.waitForFunction(() => __ld.S.playing && __ld.S.room, null, { timeout: 25000 });
  const c = await state(C);
  ok(c.room !== a.room && !c.priv && !c.share, `stranger pressing Drive lands elsewhere: ${c.room}`);
  await C.context().close();

  // 4. Creator clicks Start game -> both A and B launch into Round 1.
  await A.click('#l-start');
  await Promise.all([
    A.waitForFunction(() => __ld.S.playing && !__ld.S.lobby && __ld.match.round.n === 1, null, { timeout: 15000 }),
    B.waitForFunction(() => __ld.S.playing && !__ld.S.lobby && __ld.match.round.n === 1, null, { timeout: 15000 }),
  ]);
  a = await state(A); bb = await state(B);
  ok(a.playing && bb.playing && a.n === 1 && bb.n === 1 && bb.world === 'Cinder', 'both launch into Round 1 when host clicks Start game');

  // 5. Round 1 ends -> both return to post-game lobby with results.
  await A.evaluate(() => __ld.match.on('finish', { winner: __ld.net.uid }));
  await Promise.all([
    A.waitForFunction(() => __ld.S.lobby && !__ld.S.playing && !document.querySelector('#l-result').hidden, null, { timeout: 15000 }),
    B.waitForFunction(() => __ld.S.lobby && !__ld.S.playing && !document.querySelector('#l-result').hidden, null, { timeout: 15000 }),
  ]);
  a = await state(A); bb = await state(B);
  ok(a.lobby && bb.lobby && a.resVis && bb.resVis && /You kept/.test(a.resTxt) && /Ada/.test(bb.resTxt), `both return to post-game lobby with results ("${a.resTxt}" / "${bb.resTxt}")`);
  ok(a.startVis && /Play again/.test(a.startTxt) && !bb.startVis && bb.waitVis, `host sees Play again, guest waits`);

  // 6. Host changes difficulty to Lumen (Easy) in post-game lobby -> guest updates live.
  await A.click('#l-worlds label:nth-of-type(1)');
  await B.waitForFunction(() => __ld.match.world.name === 'Lumen' && document.querySelector('#l-wname').textContent === 'Lumen', null, { timeout: 10000 });
  a = await state(A); bb = await state(B);
  ok(a.world === 'Lumen' && bb.world === 'Lumen' && bb.wGuest === 'Lumen', 'host changed difficulty to Lumen and guest synced live');

  // 7. Host copies invite link from post-game lobby and invites a 3rd friend D.
  await A.click('#l-copy');
  const link2 = await A.evaluate(() => navigator.clipboard.readText());
  ok(link2 === link, 'post-game Copy invite link copies the room link');
  const D = await open(`${link2}&keep`, 'Di', { width: 390, height: 740 });
  await D.click('#play');
  await D.waitForFunction(() => __ld.S.lobby && __ld.net?.players.size === 3 && __ld.match.world.name === 'Lumen', null, { timeout: 25000 });
  await A.waitForFunction(() => __ld.net.players.size === 3 && document.querySelectorAll('#l-players li').length === 3, null, { timeout: 10000 });
  if (shotDir) {
    await A.screenshot({ path: `${shotDir}/lobby-postgame.jpg`, type: 'jpeg', quality: 86 });
    await D.screenshot({ path: `${shotDir}/lobby-phone.jpg`, type: 'jpeg', quality: 86 });
  }

  // 8. Host clicks Play again -> all three enter Round 2 on Lumen.
  await A.click('#l-start');
  await Promise.all([
    A.waitForFunction(() => __ld.S.playing && __ld.match.round.n === 2 && __ld.match.world.name === 'Lumen', null, { timeout: 15000 }),
    B.waitForFunction(() => __ld.S.playing && __ld.match.round.n === 2 && __ld.match.world.name === 'Lumen', null, { timeout: 15000 }),
    D.waitForFunction(() => __ld.S.playing && __ld.match.round.n === 2 && __ld.match.world.name === 'Lumen', null, { timeout: 15000 }),
  ]);
  ok(true, 'all 3 drivers entered Round 2 on Lumen after host clicked Play again');

  // 9. Leaving clears invite.
  await B.click('#quit'); await B.waitForTimeout(600);
  const after = await B.evaluate(() => ({ url: location.search, banner: !document.querySelector('#invited').hidden, btn: document.querySelector('#play').textContent }));
  ok(!after.url.includes('join') && !after.banner && /Drive/.test(after.btn), 'leaving clears the invite');
} catch (e) { ok(false, e.message); }
await b.close(); console.log(fail ? `${fail} failed` : 'all passed'); process.exit(fail ? 1 : 0);
