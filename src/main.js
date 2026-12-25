import '@fontsource-variable/anybody/wdth.css';
import '@fontsource-variable/familjen-grotesk/wght.css';
import './style.css';
import { track } from './stats.js';
import { Vector3 } from 'three';
import { R, heightAt } from './world/planet.js';
import { T_ECLIPSE } from './world/sun.js';
import { Match, BOT_NAMES } from './sim/match.js';
import { Stage } from './render/stage.js';
import { gfx } from './render/gfx.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Net, makeCode, isCode } from './net/net.js';
import { BODY_NAMES, BODY_NOTES } from './render/cars.js';
import { WORLDS, DEFAULT_WORLD, worldOf } from './world/worlds.js';

const $ = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const FILL = 7;            // bots top the world up to this many cars
const NEXT = 8, COUNT = 4.5, LOBBY_DELAY = 3.5; // seconds between rounds, countdown, and post-game winner pause
const STEP = 1 / 60;

let stage;
try { stage = new Stage($('#c')); } catch (e) {
  console.error(e); $('#over').hidden = false; $('#over').textContent = 'This game needs WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration on.'; throw e;
}
const ui = new UI(), input = new Input(), sound = new Sound();
const load = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };

const S = { playing: false, lobby: false, online: false, priv: false, me: null, room: null, roomWorld: DEFAULT_WORLD, roundRev: 0, lastResult: null, wins: 0, booted: false, invite: null };
// What the player picked in the menu: car body, paint and world.
const clampInt = (v, n, d) => { v = parseInt(v, 10); return v >= 0 && v < n ? v : d; };
const pick = {
  b: clampInt(Q.get('car') ?? load('ld-b', 0), BODY_NAMES.length, 0),
  c: clampInt(load('ld-c', (Math.random() * 8) | 0), 8, 0),
  w: clampInt(Q.get('world') ?? load('ld-w', DEFAULT_WORLD), WORLDS.length, DEFAULT_WORLD),
};
let net = null, match, acc = 0;
const clock0 = performance.now() / 1000;
// ?film hands the clock to a script, which steps the game one frame at a time to record it (test/film.mjs).
const FILM = Q.has('film'); let filmT = 0;
const now = () => (FILM ? filmT + 1000 : S.online ? net.now() : performance.now() / 1000 - clock0 + 1000);

// ---------- match wiring ----------
function newMatch() {
  match = new Match({ now, emit: (ev) => S.online && net.event(ev), on });
  window.__ld = { match, stage, S, pick, get net() { return net; }, sound, gfx };
}
const mine = (id) => S.me && S.me.id === id;
const near = (p) => S.me ? Math.max(0, 1 - p.distanceTo(S.me.pos) / 110) : 0;

function on(k, x) {
  if (!S.playing && k !== 'finish' && k !== 'round') return;
  const me = S.me;
  if (k === 'fx') {
    if (x.c === me) {
      sound.play(x.type, x.p);
      if (x.type === 'land') stage.shake += Math.min(0.5, x.p * 0.016);
      if (x.type === 'crash' || x.type === 'ram') stage.shake += Math.min(0.9, x.p * 0.022);
    }
    if (x.type === 'crash' || x.type === 'ram') stage.burst(x.c.pos, 16, [2.6, 1.5, 0.6], 16, 0.35, 0.5);
    if (x.type === 'land' && x.p > 14) stage.burst(x.c.pos, 14, [0.2, 0.25, 0.3], 9, 1.6, 0.9, 1);
  } else if (k === 'sear') { if (x.c === me || x.o === me) { sound.play('sear'); stage.shake += 0.5; } stage.burst(x.c.pos, 26, [3.2, 0.8, 0.1], 15, 0.7); }
  else if (k === 'blasted' && x === me) { stage.shake += 1.1; stage.F.uWhite.value = Math.max(stage.F.uWhite.value, 0.2); }
  else if (k === 'dry' && x === me) sound.play('dry');
  else if (k === 'gutter' && x === me) ui.big('Gone cold', 'Your flame went out. The light will relight you.', 1.6);
  else if (k === 'rekindle' && x === me) { ui.big('You are on fire', 'Hunt the runners. Burn one and take their place.', 2.8); stage.snap(me); }
  else if (k === 'event') event(x);
  else if (k === 'finish') finish(x);
  else if (k === 'round') {
    S.told = {}; S.wasIn = false; S.r0 = Math.max(0, match.T); S.burnT = null;
    if (S.priv && S.lobby) {
      if (!x.lobby && !x.endAt && now() - x.startAt < 5) startPlaying();
      else if (!x.lobby && !x.endAt && S.online) net.setWait(true);
    }
    if (S.me) stage.snap(S.me);
  }
}

function event(ev) {
  const c = match.cars.get(ev.id), by = match.cars.get(ev.by), me = S.me;
  if (ev.k === 'flare') { const p = new Vector3().fromArray(ev.p); sound.play('flare', 0.25 + 0.75 * near(p)); stage.burst(p, 46, [3.4, 1.8, 0.5], 34, 0.6, 0.8); if (mine(ev.id)) stage.shake += 0.6; }
  if (ev.k === 'well' && mine(ev.id)) { sound.play('well'); stage.burst(me.pos, 20, [0.4, 1.2, 2.4], 10, 0.5, 0.8, 3); }
  if (ev.k !== 'die' || !c) return;
  stage.burst(c.pos, 90, [3.6, 0.9, 0.12], 26, 1.3, 1.5, -6); stage.burst(c.pos, 24, [3, 2.4, 1.4], 40, 0.5, 0.7);
  if (ev.sw) ui.feed(`${ui.name(by)} stole the dark from ${ui.name(c)}`, 's');
  else if (by && by !== c) ui.feed(`${ui.name(by)} fed ${ui.name(c)} to the sun`, 'f');
  else ui.feed(`The sun took ${ui.name(c)}`, 'f');
  if (c === me) { S.burnT ??= match.T; sound.play('burn'); stage.shake += 1.6; stage.F.uWhite.value = 0.8; ui.big('Burned', by && by !== me ? `${by.name} did this.` : 'The sun got you.', 1.6); ui.say('burn'); }
  else if (by === me) { sound.play(ev.sw ? 'steal' : 'win'); if (ev.sw) ui.big('Back in the dark', `You took ${c.name}'s place. Now keep it.`, 2.2, true); else ui.big('Sacrifice', `${c.name} is the sun's problem now.`, 1.6); }
}

// ---------- host duties ----------
function finish({ winner }) {
  if (S.online && !net.host) return;
  const wc = match.cars.get(winner);
  publish({ ...match.round, endAt: now(), winner, wn: wc?.name?.slice(0, 14) || '' });
}
function publish(r) {
  S.roundRev = Math.max(S.roundRev, +(r.rev || 0)) + 1;
  const next = { ...r, rev: S.roundRev };
  match.setRound(next);
  if (S.online) net.setRound(next).catch(() => {});
  endCheck();
  if (S.lobby) renderLobby();
}
function startRound() {
  if (S.online) syncHumans();
  fillBots();
  // Public worlds keep their initial planet; private worlds use the world picked in the lobby.
  const w = S.priv ? S.roomWorld : (match.round.n ? match.round.w ?? DEFAULT_WORLD : pick.w);
  publish({ n: match.round.n + 1, seed: (Math.random() * 1e9) | 0, startAt: now() + COUNT, first: match.pickFirst(), w });
}
function fillBots() {
  let humans = 0; for (const c of match.cars.values()) if (!c.bot) humans++;
  const want = Q.has('nobots') ? 0 : Math.max(0, FILL - humans);
  for (let i = 0; i < BOT_NAMES.length; i++) {
    const id = 'bot' + i, has = match.cars.has(id);
    if (i < want && !has) addBot(i, true); else if (i >= want && has) match.remove(id);
  }
}
function addBot(i, local) { return match.add({ id: 'bot' + i, name: BOT_NAMES[i], bot: true, local, color: (i * 3 + 1) % 8, body: (i * 5 + 2) % BODY_NAMES.length }); }
function referee() {
  const host = !S.online || net.host;
  if (host !== match.isHost) {
    match.isHost = host;
    for (const c of match.cars.values()) if (c.bot) c.local = host; // take the wheel, or hand it over
  }
  if (!host) return;
  const r = match.round;
  if (S.priv) {
    // Private room: host opens the lobby before Round 1 and waits for manual Start / Play again.
    if (r.n === 0 && !r.lobby && (!S.online || S.roundKnown)) publish({ n: 0, lobby: true, w: S.roomWorld });
    return;
  }
  if (r.startAt === Infinity || r.startAt == null) { if (!S.online || S.roundKnown) startRound(); } else if (r.endAt && now() > r.endAt + NEXT) startRound();
}
let endN = -1;
function snapshotResult(r, withRows = true) {
  const w = match.cars.get(r.winner);
  const winnerName = w?.name || r.wn || null;
  const rows = withRows ? [...match.cars.values()]
    .sort((a, b) => (b.id === r.winner) - (a.id === r.winner) || b.wins - a.wins || b.burns - a.burns || (a.id < b.id ? -1 : 1))
    .map((c) => ({ id: c.id, name: c.name, color: c.color, burns: c.burns, wins: c.wins, winner: c.id === r.winner, me: c === S.me })) : [];
  return { n: r.n, winnerName, wonByMe: !!(S.me && r.winner === S.me.id), world: match.world.name, rows };
}
function endCheck() {
  const r = match.round;
  if (!r.endAt || endN === r.n) return;
  endN = r.n;
  const w = match.cars.get(r.winner);
  if (w?.local) w.wins++;
  const winnerName = w?.name || r.wn || null;
  if (S.priv) S.lastResult = snapshotResult(r, S.playing);
  if (!S.playing) { if (S.lobby) renderLobby(); return; }
  const T = Math.min(match.T, 600), from = S.r0 ?? 0;
  if (S.me && T - from > 5) { // one line of statistics per round played, not for a round that was already over
    let n = 0; for (const c of match.cars.values()) if (!c.bot) n++;
    track('round', { m: mode(), w: match.world.id, b: pick.b, c: pick.c, n, dur: Math.round(T - from), secs: from > 8 ? undefined : Math.round(S.burnT ?? T), won: w === S.me });
  }
  if (w === S.me && w) { S.wins++; ui.big('Last dark', 'You kept it. Everyone else is ash.', 6, true); sound.play('win'); }
  else { ui.big(winnerName || 'Nobody', winnerName ? 'kept the last dark.' : 'The sun wins this one.', 6, true); sound.play('lose'); }
  ui.say('end');
}

// ---------- private lobby ----------
let msgT = 0;
function lobbyMsg(txt) {
  const e = $('#l-msg'); e.textContent = txt;
  clearTimeout(msgT);
  if (txt) msgT = setTimeout(() => { if (e.textContent === txt) e.textContent = ''; }, 5500);
}
function renderLobby() {
  if (!S.lobby) return;
  const r = match.round;
  const inProgress = !!(r.n > 0 && !r.lobby && !r.endAt);
  const players = S.online ? net.players : new Map([[S.me.id, profile()]]);
  const host = !S.online || net.host;
  const hostId = S.online ? net.hostId : S.me.id;
  const uid = S.online ? net.uid : S.me.id;
  ui.lobby({ room: S.room, host, hostId, uid, players, cars: match.cars, worldId: S.roomWorld, round: r, result: S.lastResult, inProgress });
}
function openLobby(msg = '') {
  if (S.priv && S.playing && match.round.endAt) S.lastResult = snapshotResult(match.round, true);
  S.lobby = true; S.playing = false; input.enabled = false;
  stage.mode = 'orbit';
  document.body.classList.remove('playing'); document.body.classList.add('lobby');
  $('#hud').hidden = true; $('#pad').hidden = true; $('#lobby').hidden = false;
  if (S.online && (match.round.n === 0 || match.round.lobby || match.round.endAt)) net.setWait(false);
  for (const [id, c] of [...match.cars]) if (c.bot) match.remove(id);
  if (S.online) syncHumans();
  if (msg) lobbyMsg(msg);
  renderLobby();
}
function startPlaying() {
  S.lobby = false; S.playing = true; stage.mode = 'chase'; input.enabled = true;
  if (S.online) net.setWait(false);
  document.body.classList.remove('lobby'); document.body.classList.add('playing');
  $('#lobby').hidden = true; $('#hud').hidden = false; $('#pad').hidden = !input.coarse;
  $('#share').hidden = !S.priv;
  document.activeElement?.blur();
  if (S.me) stage.snap(S.me);
  stage.F.uWhite.value = 0.6;
}
function syncHumans() {
  if (!S.online) return;
  const activeRun = S.playing && !match.round.endAt;
  for (const [id, p] of net.players) {
    if (id === net.uid) continue;
    const c = match.cars.get(id);
    if (p.away || (p.wait && activeRun)) { if (c) match.remove(id); continue; }
    if (!c) {
      const k = match.add({ id, name: p.n, color: p.c, body: p.b, local: false });
      k.state = match.T > 5 ? 'ember' : 'runner'; k.hide = true;
      k.pos.copy(match.sky.night).multiplyScalar(R + 400); k.shown.copy(k.pos);
      if (S.playing) ui.feed(`${ui.name(k)} arrived`);
    } else {
      c.name = p.n; c.color = p.c; c.body = p.b;
    }
  }
}

// ---------- network wiring ----------
function wireNet() {
  return new Net({
    players() {
      syncHumans();
      if (S.lobby) renderLobby();
    },
    left(id) {
      const c = match.cars.get(id);
      if (c && S.playing) ui.feed(`${ui.name(c)} left`);
      match.remove(id);
      if (S.lobby) renderLobby();
    },
    host(isHost) {
      if (S.priv && S.lobby) {
        if (isHost && S.roundKnown) lobbyMsg('You are now the host.');
        renderLobby();
      }
    },
    round(r) {
      S.roundKnown = true;
      if (!r) return;
      if (r.n < match.round.n && match.round.startAt != null && !match.round.lobby) return;
      S.roundRev = Math.max(S.roundRev, +(r.rev || 0));
      if (S.priv && r.w != null) S.roomWorld = r.w;
      match.setRound(r); endCheck();
      if (S.priv && S.lobby) {
        if (!r.lobby && !r.endAt && now() - r.startAt >= 5) net.setWait(true);
        else if (r.lobby || r.endAt) net.setWait(false);
        renderLobby();
      }
    },
    event(ev, from) { if (['flare', 'die', 'well'].includes(ev?.k)) match.apply(ev); },
    packet(from, list) {
      for (const a of list) {
        const id = a[0];
        if (id !== from && !(id.startsWith('bot') && from === net.hostId)) continue;
        let c = match.cars.get(id);
        if (!c) { if (!id.startsWith('bot')) continue; c = addBot(+id.slice(3), false); }
        if (c.local) continue;
        if (a[1] < (c.nt ?? 0)) continue;
        c.nt = a[1]; c.heard = now();
        (c.np ||= new Vector3()).set(a[2], a[3], a[4]); (c.nv ||= new Vector3()).set(a[5], a[6], a[7]); (c.nf ||= new Vector3()).set(a[8], a[9], a[10]);
        c.heat = a[11]; c.flame = a[12]; const f = a[13];
        if (!(c.lock > now())) c.state = ['runner', 'ember', 'down'][f & 3];
        c.boosting = !!(f & 4); c.drift = f & 8 ? 1 : 0; c.grounded = !!(f & 16); c.input.brake = f & 32 ? 1 : 0;
        c.burns = a[14]; c.wins = a[15]; c.steer = a[16]; c.immune = f & 64 ? match.T + 0.3 : 0; c.hide = false;
      }
    },
  });
}
const r2 = (x) => Math.round(x * 100) / 100;
function pack() {
  const t = Math.round(now() * 1000) / 1000, out = [];
  for (const c of match.cars.values()) {
    if (!c.local) continue;
    const f = ['runner', 'ember', 'down'].indexOf(c.state) | (c.boosting ? 4 : 0) | (c.drift ? 8 : 0) | (c.grounded ? 16 : 0) | (c.input.brake ? 32 : 0) | (c.immune > match.T ? 64 : 0);
    out.push([c.id, t, r2(c.pos.x), r2(c.pos.y), r2(c.pos.z), r2(c.vel.x), r2(c.vel.y), r2(c.vel.z), r2(c.fwd.x), r2(c.fwd.y), r2(c.fwd.z), r2(c.heat), r2(c.flame), f, c.burns, c.wins, r2(c.steer)]);
  }
  return out;
}
const v1 = new Vector3(), v2 = new Vector3();
function moveRemotes(dt) {
  const t = now();
  for (const c of match.cars.values()) {
    if (c.local) continue;
    if (c.bot && t - c.heard > 4) { match.remove(c.id); continue; }
    if (!c.np) continue;
    const age = Math.min(0.4, Math.max(0, t - c.nt));
    v1.copy(c.np).addScaledVector(c.nv, age);
    if (!c.grounded) v1.addScaledVector(v2.copy(v1).normalize(), -20 * age * age);
    const g = R + heightAt(v1.x, v1.y, v1.z);
    if (v1.length() < g || c.grounded) v1.setLength(g);
    if (c.pos.distanceToSquared(v1) > 900) c.pos.copy(v1); else c.pos.addScaledVector(c.nv, dt).lerp(v1, 1 - Math.exp(-dt * 12));
    c.vel.lerp(c.nv, 1 - Math.exp(-dt * 18));
    c.fwd.lerp(c.nf, 1 - Math.exp(-dt * 14)).normalize();
    v2.copy(c.pos).normalize(); c.up.lerp(v2, 1 - Math.exp(-dt * 10)).normalize();
    c.raw = match.sky.exposure(v2); c.yaw = c.steer * 1.4; c.shown.copy(c.pos);
  }
}

// ---------- joining and leaving ----------
const mode = () => (S.online ? (S.priv ? 'private' : 'public') : 'practice');
const profile = () => ({ n: ($('#name').value.trim() || 'Nobody').slice(0, 14), c: pick.c, b: pick.b });
// A private world is reached by its link. Nobody finds it by pressing Drive.
const inviteLink = (code) => `${location.origin}${location.pathname}?join=${code}`;
const setUrl = (code) => { const q = new URLSearchParams(location.search); code ? q.set('join', code) : q.delete('join'); const s = q.toString(); history.replaceState(null, '', location.pathname + (s ? '?' + s.replace(/=(?=&|$)/g, '') : '')); };
async function share(quiet) {
  const url = inviteLink(S.room);
  if (!quiet) track('share');
  try {
    if (!quiet && input.coarse && navigator.share) { await navigator.share({ title: 'LAST DARK', text: 'Outrun the sun with me.', url }); return true; }
    await navigator.clipboard.writeText(url);
    if (!quiet) { if (S.lobby) lobbyMsg('Invite link copied. Send it to your friends.'); else ui.feed('Invite link copied. Send it to your friends.', 's'); }
    return true;
  } catch (e) { if (e?.name !== 'AbortError' && !quiet) prompt('Send this link to your friends:', url); }
}
const within = (p, sec) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), sec * 1000))]);
async function enter(how, code) {
  const p = profile(), st = $('#status');
  save('ld-name', p.n); save('ld-c', p.c); save('ld-b', p.b); save('ld-w', pick.w);
  sound.start();
  document.querySelectorAll('#form button').forEach((b) => (b.disabled = true));
  try {
    let id = 'me';
    S.priv = how !== 'quick' && how !== 'solo';
    S.roomWorld = pick.w; S.roundRev = 0; S.lastResult = null;
    if (Net.available(Q) && how !== 'solo') {
      st.textContent = 'Looking for a planet';
      net ||= wireNet();
      if (!net.uid) await within(net.connect(Q), 12);
      S.online = true; S.roundKnown = false; endN = -1;
      newMatch(); match.isHost = false; id = net.uid;
      S.me = match.add({ id, name: p.n, color: p.c, body: p.b });
      const pos = roomSpawn(); S.me.pos.copy(pos);
      if (how === 'quick') S.room = await within(net.quick(p, pick.w), 12);
      else { S.room = code; if (!(await within(net.join(code, p, false, pick.w), 12))) throw new Error('That world is full. Eight cars is the limit.'); }
      if (S.priv) setUrl(code);
    } else {
      S.online = false; S.priv = false; newMatch(); S.room = null; endN = -1;
      S.me = match.add({ id, name: p.n, color: p.c, body: p.b });
    }
    S.me.auto = Q.has('auto');
    st.textContent = '';
    track('play', { m: mode(), w: S.priv ? S.roomWorld : pick.w, b: p.b, c: p.c, n: S.online ? net.players.size : 1 });
    if (S.priv) {
      const r = match.round;
      const starting = r.n > 0 && !r.lobby && !r.endAt && now() - r.startAt < 5;
      if (starting) { startPlaying(); referee(); }
      else {
        openLobby();
        if (r.n > 0 && !r.lobby && !r.endAt && S.online) net.setWait(true);
        referee();
        renderLobby();
      }
    } else {
      startPlaying();
      referee();
    }
  } catch (e) {
    console.warn(e);
    net?.leave().catch(() => {}); S.online = false; S.priv = false; S.lobby = false;
    if (how === 'quick') { // no servers: play anyway
      enter('solo').then(() => ui.feed('Could not reach the servers. This is a practice world.', 'f')); return;
    }
    st.textContent = e.message?.startsWith('That world') ? e.message : 'Could not reach that world. Try again in a moment.';
    attract();
  }
  document.querySelectorAll('#form button').forEach((b) => (b.disabled = false));
}
const roomSpawn = () => match.sky.night.clone().multiplyScalar(R + 30);
async function leave() {
  if (!S.playing && !S.lobby) return;
  S.playing = false; S.lobby = false; input.enabled = false;
  document.body.classList.remove('playing', 'lobby');
  $('#hud').hidden = true; $('#pad').hidden = true; $('#lobby').hidden = true;
  if (S.online) { const n = net; S.online = false; n.leave(); }
  if (S.priv) { S.priv = false; S.room = null; S.lastResult = null; setInvite(null); }
  attract();
}
// Behind the menu, bots play a real round on a real planet.
function attract() {
  S.me = null; S.online = false; stage.mode = 'orbit'; endN = -1;
  newMatch(); fillBots();
  match.setRound({ n: 1, seed: (Math.random() * 1e9) | 0, startAt: now() - 1, first: match.pickFirst(), w: pick.w });
}

// ---------- the menu: car, paint, world, friends ----------
// The showroom loads after the game, so a problem with it can never block the menu.
let garage = null;
import('./render/garage.js').then((m) => { garage = new m.Garage($('#car')); garage.set(pick.b, pick.c); }).catch((e) => { console.warn('garage', e); $('#car').hidden = true; });
function showCar() {
  $('#carname').textContent = BODY_NAMES[pick.b]; $('#carnote').textContent = BODY_NOTES[pick.b];
  garage?.set(pick.b, pick.c);
  if (S.lobby && S.me) {
    S.me.body = pick.b; S.me.color = pick.c;
    if (S.online) net.setProfile(profile());
    renderLobby();
  }
}
function turnCar(d) { pick.b = (pick.b + d + BODY_NAMES.length) % BODY_NAMES.length; save('ld-b', pick.b); showCar(); }
function showWorld() {
  const w = worldOf(pick.w);
  $('#worldnote').textContent = w.note; document.body.dataset.world = w.name.toLowerCase();
}
/** Arriving by a friend's link changes what Drive does. */
function setInvite(code) {
  S.invite = code; setUrl(code);
  $('#invited').hidden = !code; $('#worlds').hidden = $('#worldnote').hidden = !!code; document.querySelector('.private').hidden = !!code || !Net.available(Q);
  $('#play').classList.toggle('invite', !!code);
  $('#play').innerHTML = code ? `<b>Join friends</b><i>private world ${code}</i>` : '<b>Drive</b><i>with anyone online</i>';
}

$('#name').value = load('ld-name', '');
document.querySelector(`[name=c][value="${pick.c}"]`).checked = true;
document.querySelector(`[name=w][value="${pick.w}"]`).checked = true;
$('#paints').addEventListener('change', (e) => { pick.c = +e.target.value; save('ld-c', pick.c); showCar(); });
$('#worlds').addEventListener('change', (e) => { pick.w = +e.target.value; save('ld-w', pick.w); showWorld(); if (!S.playing && !S.lobby) attract(); });
$('#l-worlds').addEventListener('change', (e) => {
  if (!S.priv || !S.lobby || (S.online && !net.host)) return;
  const w = +e.target.value;
  pick.w = w; save('ld-w', w); S.roomWorld = w;
  showWorld();
  const rad = document.querySelector(`[name=w][value="${w}"]`); if (rad) rad.checked = true;
  publish({ ...match.round, w });
});
$('#l-start').addEventListener('click', () => {
  if (!S.priv || !S.lobby || (S.online && !net.host)) return;
  const r = match.round;
  if (r.n > 0 && !r.lobby && !r.endAt) return;
  sound.start();
  startRound();
});
$('#l-copy').addEventListener('click', () => share());
$('#l-leave').addEventListener('click', leave);
$('#prev').addEventListener('click', () => turnCar(-1)); $('#next').addEventListener('click', () => turnCar(1));
$('#form').addEventListener('submit', (e) => { e.preventDefault(); S.invite ? enter('join', S.invite) : enter('quick'); });
$('#join').addEventListener('click', () => { const c = $('#code').value.trim().toUpperCase(); if (isCode(c)) enter('join', c); else { $('#status').textContent = 'Type the code your friend sent you, or open their link.'; $('#code').focus(); } });
// Friends only: a fresh private world. The link is copied while the click still counts as yours.
$('#make').addEventListener('click', async () => {
  const code = makeCode(6); S.room = code; track('invite');
  const copied = await share(true);
  await enter('join', code);
  if (S.lobby && S.priv) lobbyMsg(copied ? 'Invite link copied. Send it to your friends.' : 'Press "Copy invite link" to bring your friends in.');
});
$('#share').addEventListener('click', () => share());
$('#decline').addEventListener('click', () => { setInvite(null); $('#status').textContent = ''; });
$('#quit').addEventListener('click', leave);
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Escape') leave(); if (e.code === 'KeyM') sound.mute(!sound.muted);
  if (e.code === 'KeyG') { const on = gfx.toggle(); if (S.playing) ui.feed(on ? 'Graphics: new look. Press G for the old one.' : 'Graphics: old look. Press G for the new one.', 's'); }
  if (!S.playing && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) turnCar(e.code === 'ArrowLeft' ? -1 : 1);
});
addEventListener('contextmenu', (e) => { if (S.playing) e.preventDefault(); });
showCar(); showWorld();
{ // an invite link looks like ?join=CODE. Older links used #CODE.
  const c = (Q.get('join') ?? location.hash.slice(1)).toUpperCase();
  if (isCode(c) && Net.available(Q)) { if (location.hash) history.replaceState(null, '', location.pathname + location.search); setInvite(c); }
}
{ // where they came from, if another site sent them
  let ref; try { const h = new URL(document.referrer).hostname; if (h !== location.hostname) ref = h; } catch { /* no referrer */ }
  track('visit', { dev: input.coarse ? 'phone' : 'desktop', ref, inv: !!S.invite });
}
if (!Net.available(Q)) { document.querySelector('.private').hidden = true; $('#status').textContent = 'Online play is not connected yet. You will drive against bots.'; }

// A hidden tab stops driving, so it steps out of the world until it is back.
// Stay present while waiting in a private lobby (e.g. switching tabs to paste an invite link).
document.addEventListener('visibilitychange', () => {
  if (!S.online || Q.has('keep') || S.lobby) return;
  net.setAway(document.hidden);
  if (!document.hidden && S.me && match.T > 5 && !match.round.endAt) match.spawn(S.me, 0, 1, true);
});
addEventListener('pagehide', () => { if (S.online) net.leave(); });

// ---------- story beats ----------
function beats(T) {
  const t = (S.told ||= {}), me = S.me;
  const once = (k, f) => { if (!t[k]) { t[k] = 1; f(); } };
  if (match.round.endAt) return;
  if (T < 0) { const n = Math.ceil(-T); if (n <= 3) once('c' + n, () => { ui.big(String(n), me.state === 'ember' ? 'The sun picked you. Hunt them.' : 'Stay in the dark.', 0.9); sound.play('count'); }); return; }
  if (T < 2) once('go', () => { ui.big(me.state === 'ember' ? 'Burn them' : 'Drive', '', 1.1); sound.play('go'); });
  if (T > 5) once('say', () => ui.say('start'));
  if (T > T_ECLIPSE - 22 && T < T_ECLIPSE) once('warn', () => ui.big('The night is ending', 'An eclipse is coming. The green ring on your map shows where it lands.', 4.2));
  if (T > T_ECLIPSE - 3 && T < T_ECLIPSE + 20) once('ecl', () => { ui.big('Eclipse', me.state === 'runner' ? 'Get into the moon\'s shadow. Go.' : 'They have to cross the light. Be there.', 3.2, true); sound.play('eclipse'); });
  if (T > T_ECLIPSE + 5) once('ecls', () => ui.say('eclipse'));
  if (T > T_ECLIPSE + 40) once('late', () => ui.say('late'));
  if (me.state === 'runner') {
    if (me.heat > 0.78) ui.say('hot', 9); else if (me.shade && me.raw > 0.5) ui.say('shade', 16); else if (me.exposure > 0.6) ui.say('lit', 14);
  }
}

// ---------- loop ----------
let last = performance.now();
const prev = new Map();
function frame(ms) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (ms - last) / 1000); last = ms;
  tick(dt, ms / 1000);
}
function tick(dt, time) {
  referee();
  if (!S.lobby) {
    if (S.me && !S.me.auto) input.read(S.me.input);
    acc = Math.min(acc + dt, 0.1);
    while (acc >= STEP) {
      for (const c of match.cars.values()) if (c.local) (c.prev ||= new Vector3()).copy(c.pos);
      match.step(STEP); acc -= STEP;
    }
    for (const c of match.cars.values()) if (c.local && c.prev) { if (c.prev.distanceToSquared(c.pos) > 25) c.shown.copy(c.pos); else c.shown.lerpVectors(c.prev, c.pos, acc / STEP); }
    if (S.online) { moveRemotes(dt); net.pump(dt, pack); }
    if (S.priv && S.playing && match.round.endAt && now() >= match.round.endAt + LOBBY_DELAY) openLobby();
  } else {
    match.sky.update(0);
  }
  if (!S.playing && !S.lobby && !S.online && match.round.endAt && now() > match.round.endAt + 3) attract();
  stage.frame(match, S.me, dt, time);
  if (S.playing) {
    beats(match.T);
    const d = S.online ? net.stats() : null;
    ui.update(match, S.me, d ? (S.priv ? `Private world <b>${d.room}</b>, ${d.players} here` : `${match.world.name} <b>${d.room}</b>, ${d.players} online`) : `Practice on ${match.world.name}`, S.priv);
    ui.way(match, S.me);
  }
  else garage?.frame(dt, time);
  sound.update(S.me, match, S.playing);
  if (!FILM) stage.tune(dt);
}
newMatch(); attract();
if (Q.has('go')) enter(Q.get('go') || 'quick', Q.get('room'));
if (FILM) window.__film = { step(dt) { filmT += dt; tick(dt, filmT); } }; else requestAnimationFrame(frame);
