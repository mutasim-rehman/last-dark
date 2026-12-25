// Multiplayer. Firebase Realtime Database finds the players, holds the round, and passes
// the WebRTC handshakes. Car positions then go browser to browser. Any pair that cannot
// connect directly falls back to the database.
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, connectAuthEmulator, inMemoryPersistence, setPersistence } from 'firebase/auth';
import {
  getDatabase, connectDatabaseEmulator, ref, get, set, update, remove, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  onDisconnect, serverTimestamp, query, orderByChild, startAt, limitToLast, goOffline,
} from 'firebase/database';
import { firebaseConfig } from './config.js';

export const MAX_PLAYERS = 8;
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
export const makeCode = () => Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');

export class Net {
  constructor(on) {
    this.on = on; this.off = []; this.peers = new Map(); this.players = new Map();
    this.skew = 0; this.uid = null; this.room = null; this.hostId = null; this.seen = new Set(); this.evs = []; this.evN = 0; this.acc = 0; this.dbAcc = 0;
  }
  now() { return (Date.now() + this.skew) / 1000; }
  get host() { return this.hostId === this.uid; }

  static available(params) { return params.has('emu') || !!firebaseConfig; }

  async connect(params) {
    const emu = params.has('emu');
    const app = initializeApp(emu ? { apiKey: 'demo', projectId: 'demo-last-dark', databaseURL: 'http://127.0.0.1:9000?ns=demo-last-dark-default-rtdb' } : firebaseConfig);
    const auth = getAuth(app);
    if (emu) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    // Every tab is its own player.
    await setPersistence(auth, inMemoryPersistence);
    this.db = getDatabase(app);
    if (emu) connectDatabaseEmulator(this.db, '127.0.0.1', 9000);
    this.uid = (await signInAnonymously(auth)).user.uid;
    onValue(ref(this.db, '.info/serverTimeOffset'), (s) => { this.skew = s.val() || 0; });
    this.noRtc = params.has('nortc');
  }

  async quick(profile) {
    const s = await get(query(ref(this.db, 'lobby'), orderByChild('at'), startAt(Date.now() + this.skew - 25000), limitToLast(30)));
    const open = [];
    s.forEach((c) => { const v = c.val(); if (v.n > 0 && v.n < MAX_PLAYERS) open.push([c.key, v.n]); });
    open.sort((a, b) => b[1] - a[1]);
    for (const [code] of open) if (await this.join(code, profile, true)) return code;
    const code = makeCode();
    await this.join(code, profile, true);
    return code;
  }

  async join(code, profile, pub) {
    const base = `rooms/${code}`, r = (p) => ref(this.db, `${base}/${p}`);
    const cur = (await get(r('p'))).val() || {};
    if (Object.keys(cur).length >= MAX_PLAYERS) return false;
    this.room = code; this.pub = pub; this.r = r;
    // Clean up after ourselves even if the tab dies.
    await Promise.all(['p', 's', 'ev', 'sig'].map((k) => onDisconnect(r(`${k}/${this.uid}`)).remove()));
    await set(r(`p/${this.uid}`), { ...profile, j: serverTimestamp() });

    const watch = (q, kind, fn) => this.off.push(kind(q, fn));
    watch(r('p'), onValue, (s) => {
      const list = s.val() || {};
      if (!list[this.uid]) return;
      for (const id of [...this.players.keys()]) if (!list[id]) { this.players.delete(id); this.drop(id); }
      for (const [id, p] of Object.entries(list)) {
        this.players.set(id, p);
        if (id !== this.uid && !this.peers.has(id)) this.link(id);
      }
      this.elect(); this.on.players(this.players);
    });
    watch(r('round'), onValue, (s) => { if (s.val()) this.on.round(JSON.parse(s.val())); else this.on.round(null); });
    const state = (s) => { if (s.key !== this.uid && !this.peers.get(s.key)?.fast) this.packet(s.key, s.val()); };
    watch(r('s'), onChildAdded, state); watch(r('s'), onChildChanged, state);
    const evs = (s) => { if (s.key !== this.uid) for (const e of JSON.parse(s.val())) this.gotEvent(s.key, e, true); };
    // Whatever happened before we arrived is history, not news.
    for (const [id, l] of Object.entries((await get(r('ev'))).val() || {})) for (const e of JSON.parse(l)) this.seen.add(`${id}:${e.i}`);
    watch(r('ev'), onChildAdded, evs); watch(r('ev'), onChildChanged, evs);
    watch(r(`sig/${this.uid}`), onChildAdded, (from) => {
      this.off.push(onChildAdded(from.ref, (m) => { if (this.seen.has(m.key)) return; this.seen.add(m.key); this.signal(from.key, JSON.parse(m.val())); remove(m.ref); }));
    });
    this.beat = setInterval(() => this.heartbeat(), 8000);
    return true;
  }

  elect() {
    const ids = [...this.players].filter(([, p]) => !p.away).sort((a, b) => (a[1].j - b[1].j) || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
    const h = ids[0] ?? null;
    if (h !== this.hostId) { this.hostId = h; this.on.host(this.host); if (this.host) this.heartbeat(); }
    // The last one out turns off the lights.
    const alone = this.players.size === 1;
    if (alone !== this.alone) {
      this.alone = alone;
      for (const p of [this.r('round'), ref(this.db, `lobby/${this.room}`)]) alone ? onDisconnect(p).remove() : onDisconnect(p).cancel();
    }
    if (this.host && this.wasN !== this.players.size) { this.wasN = this.players.size; this.heartbeat(); }
  }
  heartbeat() {
    if (!this.host || !this.pub) return;
    set(ref(this.db, `lobby/${this.room}`), { n: this.players.size, at: serverTimestamp() }).catch(() => {});
  }
  setRound(r) { return set(this.r('round'), JSON.stringify(r)); }
  setAway(a) { if (this.room) update(this.r(`p/${this.uid}`), { away: a }); }

  // --- browser to browser ---
  link(id) {
    const P = { id, fast: false, q: [] };
    this.peers.set(id, P);
    if (this.noRtc || typeof RTCPeerConnection === 'undefined') return;
    const pc = (P.pc = new RTCPeerConnection(ICE));
    pc.onicecandidate = (e) => { if (e.candidate) this.send(id, { t: 'c', d: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) P.fast = false; else if (pc.connectionState === 'connected' && P.s?.readyState === 'open') P.fast = true; };
    const wire = (ch) => {
      if (ch.label === 's') P.s = ch; else P.e = ch;
      ch.onopen = () => { if (P.s?.readyState === 'open' && P.e?.readyState === 'open') { P.fast = true; } };
      ch.onclose = () => { P.fast = false; };
      ch.onmessage = (m) => (ch.label === 's' ? this.packet(id, m.data) : this.gotEvent(id, JSON.parse(m.data)));
    };
    if (this.uid < id) {
      wire(pc.createDataChannel('s', { ordered: false, maxRetransmits: 0 })); wire(pc.createDataChannel('e'));
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => this.send(id, { t: 'o', d: pc.localDescription.sdp })).catch(() => {});
    } else pc.ondatachannel = (e) => wire(e.channel);
  }
  send(id, m) { set(push(this.r(`sig/${id}/${this.uid}`)), JSON.stringify(m)).catch(() => {}); }
  async signal(id, m) {
    if (!this.peers.has(id)) this.link(id);
    const P = this.peers.get(id), pc = P.pc;
    if (!pc) return;
    try {
      if (m.t === 'c') { if (pc.remoteDescription) await pc.addIceCandidate(m.d); else P.q.push(m.d); return; }
      await pc.setRemoteDescription({ type: m.t === 'o' ? 'offer' : 'answer', sdp: m.d });
      for (const c of P.q.splice(0)) await pc.addIceCandidate(c);
      if (m.t === 'o') { await pc.setLocalDescription(await pc.createAnswer()); this.send(id, { t: 'a', d: pc.localDescription.sdp }); }
    } catch (e) { console.warn('peer link', e.message); }
  }
  drop(id) { const P = this.peers.get(id); P?.pc?.close(); this.peers.delete(id); this.on.left(id); }

  packet(from, str) { try { this.on.packet(from, JSON.parse(str)); } catch { /* a torn packet is just a late one */ } }
  gotEvent(from, e) {
    const k = `${from}:${e.i}`;
    if (this.seen.has(k)) return;
    this.seen.add(k); if (this.seen.size > 800) this.seen.delete(this.seen.values().next().value);
    this.on.event(e.e, from);
  }
  event(ev) {
    if (!this.room) return;
    const m = { i: `${Date.now().toString(36)}${this.evN++}`, e: ev };
    let slow = false;
    for (const P of this.peers.values()) if (P.fast) { try { P.e.send(JSON.stringify(m)); } catch { slow = true; } } else slow = true;
    this.evs.push(m); if (this.evs.length > 8) this.evs.shift();
    if (slow) set(this.r(`ev/${this.uid}`), JSON.stringify(this.evs)).catch(() => {});
  }
  /** Call every frame. make() builds the packet only when one is due. */
  pump(dt, make) {
    if (!this.room || !this.peers.size) return;
    this.acc += dt; this.dbAcc += dt;
    if (this.acc < 1 / 18) return;
    this.acc = 0;
    let str = null, slow = false;
    for (const P of this.peers.values()) {
      if (P.fast) { str ??= JSON.stringify(make()); if (P.s.bufferedAmount < 20000) try { P.s.send(str); } catch { slow = true; } } else if (!this.players.get(P.id)?.away) slow = true;
    }
    if (slow && this.dbAcc > 1 / 6) { this.dbAcc = 0; set(this.r(`s/${this.uid}`), str ?? JSON.stringify(make())).catch(() => {}); }
  }
  stats() { return { room: this.room, players: this.players.size, direct: [...this.peers.values()].filter((p) => p.fast).length, host: this.host }; }
  async leave() {
    if (!this.room) return;
    clearInterval(this.beat);
    for (const f of this.off.splice(0)) f();
    for (const id of [...this.peers.keys()]) { this.peers.get(id).pc?.close(); this.peers.delete(id); }
    const last = this.players.size <= 1, room = this.room;
    if (last) await Promise.all([remove(this.r('round')), remove(ref(this.db, `lobby/${room}`))]).catch(() => {});
    await Promise.all(['s', 'ev', 'sig', 'p'].map((k) => remove(this.r(`${k}/${this.uid}`)))).catch(() => {});
    this.players.clear(); this.room = null; this.hostId = null; this.alone = undefined; this.wasN = 0;
  }
  stop() { goOffline(this.db); }
}
