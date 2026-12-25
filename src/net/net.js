// Multiplayer. Supabase Realtime finds the players, carries the round and passes the WebRTC
// handshakes. Car positions then go browser to browser. Any pair that cannot connect
// directly falls back to the relay. Nothing is stored: a world exists while someone is in it.
import { RealtimeClient } from '@supabase/realtime-js';
import { backend } from './config.js';

export const MAX_PLAYERS = 8;
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
// Public worlds get four letters. Private ones get six, so strangers cannot guess their way in.
export const makeCode = (n = 4) => Array.from({ length: n }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');
export const isCode = (c) => /^[A-Z]{4,6}$/.test(c);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const int = (v, hi) => Math.min(hi, Math.max(0, Math.floor(+v) || 0));
const byJoin = (a, b) => (a[1].j - b[1].j) || (a[0] < b[0] ? -1 : 1);
// Rounds only move forward: lobby (0) -> running (1) -> ended (2) for each round n.
const rank = (r) => r.n * 4 + (r.endAt ? 2 : r.lobby ? 0 : 1);

export class Net {
  constructor(on) {
    this.on = on; this.peers = new Map(); this.players = new Map();
    this.skew = 0; this.best = Infinity; this.uid = null; this.room = null; this.hostId = null;
    this.seen = new Set(); this.evN = 0; this.acc = 0; this.slowAcc = 0; this.beats = 0;
  }
  now() { return (Date.now() + this.skew) / 1000; }
  get host() { return this.hostId === this.uid; }

  static available() { return !!backend; }

  async connect(params) {
    this.noRtc = params.has('nortc');
    this.client?.disconnect();
    this.client = new RealtimeClient(`${backend.url.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: backend.key } });
    this.client.connect();
    for (let i = 0; i < 80 && !this.client.isConnected(); i++) await wait(100);
    if (!this.client.isConnected()) { this.client.disconnect(); throw new Error('relay unreachable'); }
    // Every tab is its own player.
    this.uid = 'p' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  /** Join a channel. Resolves once we are in and have the list of who is there. */
  open(topic, config, bind) {
    const ch = this.client.channel(topic, { config });
    let first; const synced = new Promise((ok) => (first = ok));
    ch.on('presence', { event: 'sync' }, () => { first(); bind.sync?.(); });
    for (const [ev, fn] of Object.entries(bind.on || {})) ch.on('broadcast', { event: ev }, ({ payload }) => { if (payload && typeof payload.from === 'string' && payload.from !== this.uid) fn(payload); });
    return new Promise((ok, no) => ch.subscribe((st, err) => {
      if (st === 'SUBSCRIBED') { bind.up?.(ch); Promise.race([synced, wait(2500)]).then(() => ok(ch)); }
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { this.client.removeChannel(ch); no(err || new Error(st)); }
    }));
  }

  // --- finding a world ---
  /** Join the fullest open public room on this world, or open a new one. */
  async quick(profile, w) {
    const lob = await this.lobbyOpen(), open = new Map();
    for (const l of Object.values(lob.presenceState())) for (const v of l) if (/^[A-Z]{4}$/.test(v.room) && v.w === w && v.n > 0 && v.n < MAX_PLAYERS) open.set(v.room, Math.max(open.get(v.room) || 0, v.n));
    for (const [code] of [...open].sort((a, b) => b[1] - a[1]).slice(0, 4)) if (await this.join(code, profile, true, w)) return code;
    const code = makeCode();
    await this.join(code, profile, true, w);
    return code;
  }
  lobbyOpen() {
    return (this.lobby ||= this.open('ld2-lobby', { presence: { key: this.uid, enabled: true } }, { up: (ch) => { if (this.listed != null && this.room) ch.track({ room: this.room, n: this.listed, w: this.w }); } })
      .catch((e) => { this.lobby = null; throw e; }));
  }
  lobbyClose() { const l = this.lobby; this.lobby = null; this.listed = null; l?.then((ch) => this.client.removeChannel(ch)).catch(() => {}); }
  /** The host of a public world keeps it on the list. */
  list() {
    if (!(this.host && this.pub)) { if (this.lobby) this.lobbyClose(); return; }
    const n = this.players.size;
    if (this.listed === n) return;
    this.listed = n;
    this.lobbyOpen().then((ch) => ch.track({ room: this.room, n, w: this.w })).catch(() => { this.listed = null; });
  }

  async join(code, profile, pub, w = 1) {
    this.room = code; this.pub = pub; this.w = w; this.me = null; this.roundStr = null; this.rank = -1; this.rev = 0; this.told = false; this.over = false; this.best = Infinity;
    const ch = (this.ch = await this.open(`ld2-${code}`, { broadcast: { self: false }, presence: { key: this.uid, enabled: true } }, {
      sync: () => this.sync(),
      up: (c) => { if (this.me) c.track(this.card()); }, // after a dropped connection, say we are still here
      on: {
        sig: ({ from, to, m }) => { if (to === this.uid && m && !from.startsWith('bot')) this.signal(from, m); },
        ev: ({ from, m }) => { if (m && this.players.has(from)) this.gotEvent(from, m); },
        s: ({ from, d }) => { if (this.players.has(from) && !this.peers.get(from)?.fast) this.packet(from, d); },
        round: ({ from, r }) => { if (this.players.has(from)) this.gotRound(r, from); },
        t: ({ from, t0 }) => { if (this.host) this.cast('tt', { to: from, t0, ts: Date.now() + this.skew }); },
        tt: ({ to, t0, ts }) => {
          if (to !== this.uid || this.host) return;
          const now = Date.now(), rtt = now - t0;
          if (!(rtt >= 0 && rtt < 4000) || rtt > this.best + 40) return;
          this.skew = ts + rtt / 2 - now; this.best = Math.min(this.best, rtt);
        },
      },
    }));
    const there = this.roster().filter(([id]) => id !== this.uid);
    if (there.length >= MAX_PLAYERS) { await this.leave(); return false; }
    // Seats are numbered in order of arrival, so the host is whoever has been here longest.
    this.me = { n: profile.n, c: profile.c, b: profile.b, j: there.length ? Math.max(...there.map(([, p]) => p.j)) + 1 : Date.now() };
    if (there.length) await this.tune(3); // set our clock by the host's before we start
    await ch.track(this.card());
    for (let i = 0; i < 40 && !this.players.has(this.uid) && !this.over; i++) await wait(100);
    if (this.over) { await this.leave(); return false; } // someone took the last seat at the same moment
    if (!this.players.has(this.uid)) { await this.leave(); throw new Error('no seat'); }
    this.beat = setInterval(() => this.heartbeat(), 8000);
    return true;
  }

  /** Who is in the room, in order of arrival. Nothing a stranger sends is trusted as is. */
  roster() {
    const out = [];
    for (const [id, l] of Object.entries(this.ch?.presenceState() || {})) {
      const p = l[l.length - 1];
      if (!p || id.startsWith('bot')) continue;
      out.push([id, { n: String(p.n ?? '').slice(0, 14) || 'Nobody', c: int(p.c, 7), b: int(p.b, 15), j: +p.j || 0, away: !!p.away, wait: !!p.wait, r: typeof p.r === 'string' ? p.r : null }]);
    }
    return out.sort(byJoin);
  }
  sync() {
    if (!this.me) return;
    const all = this.roster();
    if (!all.some(([id]) => id === this.uid)) return;
    const list = new Map(all.slice(0, MAX_PLAYERS));
    if (!list.has(this.uid)) { this.over = true; return; }
    for (const id of [...this.players.keys()]) if (!list.has(id)) { this.players.delete(id); this.drop(id); }
    for (const [id, p] of list) {
      this.players.set(id, p);
      if (id !== this.uid && !this.peers.has(id)) this.link(id);
    }
    this.elect(); this.on.players(this.players);
    // The host carries the round on its name tag, so newcomers learn it on arrival.
    const h = this.players.get(this.hostId);
    if (!this.host && h?.r) this.gotRound(h.r, this.hostId);
  }
  elect() {
    const h = [...this.players].filter(([, p]) => !p.away).sort(byJoin)[0]?.[0] ?? null;
    if (h !== this.hostId) {
      this.hostId = h; this.best = Infinity; this.on.host(this.host);
      if (!this.host) this.tune(2);
      else if (this.roundStr) this.show();
      else if (!this.told) { this.told = true; this.on.round(null); } // an empty world: ours to start
    }
    this.list();
  }
  heartbeat() { this.list(); if (!this.host && ++this.beats % 3 === 0) this.tune(1); }

  card() { return this.host && this.roundStr ? { ...this.me, r: this.roundStr } : this.me; }
  show() { if (this.ch && this.me) this.ch.track(this.card()); }
  cast(event, payload) { try { this.ch?.send({ type: 'broadcast', event, payload: { from: this.uid, ...payload } })?.catch?.(() => {}); } catch { /* not connected right now */ } }

  /** Ask the host what time it is. The best of a few round trips sets our clock. */
  async tune(k) {
    for (let i = 0; i < k; i++) { this.cast('t', { t0: Date.now() }); await wait(160); }
    for (let i = 0; i < 12 && this.best === Infinity && this.room && !this.host; i++) await wait(150);
  }

  gotRound(str, from) {
    if (typeof str !== 'string' || str.length > 700 || str === this.roundStr) return;
    let r; try { r = JSON.parse(str); } catch { return; }
    if (!(r?.n > 0 || (r?.n === 0 && r?.lobby))) return;
    const k = rank(r), rev = +r.rev || 0;
    if (k < this.rank) return;
    if (k === this.rank && (from !== this.hostId || rev < this.rev)) return;
    this.rank = k; this.rev = rev; this.roundStr = str; this.on.round(r);
  }
  async setRound(r) {
    this.roundStr = JSON.stringify(r); this.rank = rank(r); this.rev = +r.rev || 0;
    this.cast('round', { r: this.roundStr });
    if (this.host) this.show();
  }
  setAway(a) { if (this.me && !!this.me.away !== !!a) { this.me = { ...this.me, away: !!a }; this.show(); } }
  setWait(w) { if (this.me && !!this.me.wait !== !!w) { this.me = { ...this.me, wait: !!w }; this.show(); } }
  setProfile(p) { if (this.me) { this.me = { ...this.me, n: p.n, c: p.c, b: p.b }; this.show(); } }

  // --- browser to browser ---
  link(id) {
    const P = { id, fast: false, q: [], out: [] };
    this.peers.set(id, P);
    if (this.noRtc || typeof RTCPeerConnection === 'undefined') return;
    const pc = (P.pc = new RTCPeerConnection(ICE));
    // Routes arrive in a trickle. Send them in small batches to go easy on the relay.
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      P.out.push(e.candidate.toJSON());
      P.flush ||= setTimeout(() => { P.flush = 0; this.send(id, { t: 'c', d: P.out.splice(0) }); }, 250);
    };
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
  send(id, m) { this.cast('sig', { to: id, m }); }
  async signal(id, m) {
    if (!this.peers.has(id)) this.link(id);
    const P = this.peers.get(id), pc = P.pc;
    if (!pc) return;
    try {
      if (m.t === 'c') { for (const c of [].concat(m.d)) { if (pc.remoteDescription) await pc.addIceCandidate(c); else P.q.push(c); } return; }
      await pc.setRemoteDescription({ type: m.t === 'o' ? 'offer' : 'answer', sdp: m.d });
      for (const c of P.q.splice(0)) await pc.addIceCandidate(c);
      if (m.t === 'o') { await pc.setLocalDescription(await pc.createAnswer()); this.send(id, { t: 'a', d: pc.localDescription.sdp }); }
    } catch (e) { console.warn('peer link', e.message); }
  }
  drop(id) { const P = this.peers.get(id); clearTimeout(P?.flush); P?.pc?.close(); this.peers.delete(id); this.on.left(id); }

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
    if (slow) this.cast('ev', { m });
  }
  /** Call every frame. make() builds the packet only when one is due. */
  pump(dt, make) {
    if (!this.room || !this.peers.size) return;
    this.acc += dt; this.slowAcc += dt;
    if (this.acc < 1 / 18) return;
    this.acc = 0;
    let str = null, slow = false;
    for (const P of this.peers.values()) {
      if (P.fast) { str ??= JSON.stringify(make()); if (P.s.bufferedAmount < 20000) try { P.s.send(str); } catch { slow = true; } } else if (!this.players.get(P.id)?.away) slow = true;
    }
    if (slow && this.slowAcc > 1 / 5) { this.slowAcc = 0; this.cast('s', { d: str ?? JSON.stringify(make()) }); }
  }
  stats() { return { room: this.room, players: this.players.size, direct: [...this.peers.values()].filter((p) => p.fast).length, host: this.host }; }
  async leave() {
    if (!this.room) return;
    clearInterval(this.beat);
    for (const P of this.peers.values()) { clearTimeout(P.flush); P.pc?.close(); }
    this.peers.clear();
    const ch = this.ch;
    this.ch = null; this.me = null; this.players.clear(); this.room = null; this.hostId = null; this.skew = 0; this.best = Infinity;
    this.lobbyClose();
    if (ch) await this.client.removeChannel(ch).catch(() => {});
  }
  stop() { this.client?.disconnect(); }
}
