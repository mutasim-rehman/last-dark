// Anonymous play statistics: what was picked and how rounds went.
// No names, no addresses, no cookies. The only id is a random one kept in this browser.
// A browser that asks not to be tracked is left alone. So are tests, local runs and ?nostats.
import { backend } from './net/config.js';

const Q = new URLSearchParams(location.search);
const ID = /^[a-z0-9]{8,24}$/;
const make = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => (x % 36).toString(36)).join('');
const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
const on = !!backend && !Q.has('nostats') && (Q.has('stats') || !(navigator.doNotTrack === '1' || navigator.webdriver || local));

let v = '';
try { v = localStorage.getItem('ld-v') ?? ''; if (!ID.test(v)) localStorage.setItem('ld-v', (v = make())); } catch { v = make(); }
const s = make(), queue = [];
let timer = 0;

function flush() {
  clearTimeout(timer); timer = 0;
  if (!queue.length) return;
  const events = queue.splice(0, 12);
  fetch(`${backend.url}/rest/v1/rpc/ld_track`, {
    method: 'POST', keepalive: true,
    headers: { apikey: backend.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ events }),
  }).catch(() => {}); // statistics must never get in the way of the game
}

/** Note one thing that happened: visit, play, round, invite or share. */
export function track(k, data = {}) {
  if (!on) return;
  queue.push({ k, v, s, ...data });
  timer ||= setTimeout(flush, 2500);
}
if (on) addEventListener('pagehide', flush);
