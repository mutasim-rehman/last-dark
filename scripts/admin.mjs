// The admin login for the stats page.
//   node scripts/admin.mjs init   writes .env with two empty lines for you and one setup key
//   npm run admin:set             sends the name and password in .env to the database
// The password is stored as a hash in the database. It never goes into the website's code.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { backend } from '../src/net/config.js';

const FILE = new URL('../.env', import.meta.url);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const read = () => Object.fromEntries(readFileSync(FILE, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, '$2')]));

const cmd = process.argv[2];
if (cmd === 'init') {
  if (existsSync(FILE)) console.log('.env is already there. Left as it is.');
  else {
    writeFileSync(FILE, [
      '# Admin login for the stats page. Fill in both, then run: npm run admin:set',
      'ADMIN_USER=',
      'ADMIN_PASSWORD=',
      '',
      '# Made for you. It proves to the database that you are the owner. Keep it, and keep it secret.',
      `ADMIN_SETUP_KEY=${randomBytes(32).toString('hex')}`,
      '',
    ].join('\n'));
    console.log('Wrote .env');
  }
  console.log('Setup hash for supabase/analytics.sql:', sha(read().ADMIN_SETUP_KEY ?? ''));
} else if (cmd === 'set') {
  if (!existsSync(FILE)) { console.error('There is no .env yet. Run: node scripts/admin.mjs init'); process.exit(1); }
  const { ADMIN_USER: u = '', ADMIN_PASSWORD: p = '', ADMIN_SETUP_KEY: k = '' } = read();
  if (!u || !p) { console.error('Fill in ADMIN_USER and ADMIN_PASSWORD in .env first.'); process.exit(1); }
  const r = await fetch(`${backend.url}/rest/v1/rpc/ld_admin_set`, { method: 'POST', headers: { apikey: backend.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ k, u, p }) });
  const out = await r.json().catch(() => null);
  const say = {
    ok: `Done. Sign in to the stats page as "${u}".`,
    denied: 'The database did not accept ADMIN_SETUP_KEY. It must be the key that was made with this project.',
    user: 'ADMIN_USER must be 3 to 60 characters.',
    password: 'ADMIN_PASSWORD must be at least 10 characters.',
  }[out];
  console.log(say ?? `Something went wrong (${r.status}): ${JSON.stringify(out)}`);
  process.exit(out === 'ok' ? 0 : 1);
} else console.log('Use: node scripts/admin.mjs init | set');
