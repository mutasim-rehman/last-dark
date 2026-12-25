-- LAST DARK: anonymous play statistics and the admin login.
-- Run once in the Supabase SQL editor. It is safe to run again.
-- Before you run it, replace PASTE_SETUP_HASH with the hash that `node scripts/admin.mjs init` prints.
--
-- Nobody can read or write these tables directly. The website can only call three functions:
--   ld_track      adds play events (checked and size-limited)
--   ld_stats      returns the numbers, only with the admin name and password
--   ld_admin_set  sets that name and password, only with the setup key from .env

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.ld_events (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  v text not null,      -- a random id kept in the browser. Not a person, not an address.
  s text not null,      -- one page load
  k text not null,      -- visit, play, round, invite or share
  m text,               -- public, private or practice
  w smallint, b smallint, c smallint,   -- world, car, paint
  n smallint,           -- people in the world
  secs real,            -- seconds before the sun first got them
  dur real,             -- seconds they spent in the round
  won boolean,
  dev text,             -- phone or desktop
  src text,             -- the site they came from
  inv boolean           -- they arrived by a friend's link
);
create index if not exists ld_events_at on public.ld_events (ts desc);

create table if not exists public.ld_admin (
  one boolean primary key default true check (one),
  setup_hash text not null,
  usr text, hash text,
  set_at timestamptz
);
create table if not exists public.ld_admin_tries (ts timestamptz not null default now());

alter table public.ld_events enable row level security;
alter table public.ld_admin enable row level security;
alter table public.ld_admin_tries enable row level security;
revoke all on public.ld_events, public.ld_admin, public.ld_admin_tries from anon, authenticated;

insert into public.ld_admin (one, setup_hash) values (true, 'PASTE_SETUP_HASH') on conflict (one) do nothing;

create or replace function public.ld_small(x jsonb, hi int) returns smallint language sql immutable as $$
  select case when jsonb_typeof(x) = 'number' then
    case when (x #>> '{}')::numeric between 0 and hi then floor((x #>> '{}')::numeric)::smallint end end
$$;

create or replace function public.ld_track(events jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare e jsonb; i int := 0;
begin
  if events is null or jsonb_typeof(events) <> 'array' then return; end if;
  -- A flood guard, so the free database stays small whatever anyone sends.
  if (select count(*) from ld_events where ts > now() - interval '1 hour') > 20000 then return; end if;
  for e in select * from jsonb_array_elements(events) loop
    i := i + 1; exit when i > 12;
    continue when jsonb_typeof(e) <> 'object';
    continue when coalesce(e->>'k', '') not in ('visit', 'play', 'round', 'invite', 'share');
    continue when coalesce(e->>'v', '') !~ '^[a-z0-9]{8,24}$' or coalesce(e->>'s', '') !~ '^[a-z0-9]{8,24}$';
    insert into ld_events (v, s, k, m, w, b, c, n, secs, dur, won, dev, src, inv) values (
      e->>'v', e->>'s', e->>'k',
      case when e->>'m' in ('public', 'private', 'practice') then e->>'m' end,
      ld_small(e->'w', 9), ld_small(e->'b', 15), ld_small(e->'c', 7), ld_small(e->'n', 8),
      ld_small(e->'secs', 600), ld_small(e->'dur', 600),
      case when jsonb_typeof(e->'won') = 'boolean' then (e->>'won')::boolean end,
      case when e->>'dev' in ('phone', 'desktop') then e->>'dev' end,
      nullif(left(regexp_replace(lower(coalesce(e->>'ref', '')), '[^a-z0-9.-]', '', 'g'), 60), ''),
      case when jsonb_typeof(e->'inv') = 'boolean' then (e->>'inv')::boolean end);
  end loop;
end $$;

-- True when the name and password are right. Wrong guesses are slow, and slower when there are many.
create or replace function public.ld_check(u text, p text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare a public.ld_admin; ok boolean;
begin
  select * into a from ld_admin limit 1;
  if not found or a.hash is null or u is null or p is null or length(p) > 200 or length(u) > 60 then return false; end if;
  if (select count(*) from ld_admin_tries where ts > now() - interval '10 minutes') > 15 then perform pg_sleep(1.5); end if;
  ok := a.usr = u and a.hash = crypt(p, a.hash);
  if not ok then
    insert into ld_admin_tries default values;
    delete from ld_admin_tries where ts < now() - interval '1 day';
    perform pg_sleep(0.3);
  end if;
  return ok;
end $$;

create or replace function public.ld_admin_set(k text, u text, p text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare a public.ld_admin;
begin
  select * into a from ld_admin limit 1;
  if not found or k is null or length(k) > 200 or a.setup_hash <> encode(digest(k, 'sha256'), 'hex') then
    perform pg_sleep(0.3); return 'denied';
  end if;
  if u is null or length(u) not between 3 and 60 then return 'user'; end if;
  if p is null or length(p) not between 10 and 200 then return 'password'; end if;
  update ld_admin set usr = u, hash = crypt(p, gen_salt('bf', 10)), set_at = now() where one;
  delete from ld_admin_tries where ts <= now();
  return 'ok';
end $$;

create or replace function public.ld_stats(u text, p text, days int default 30) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare d int := least(greatest(coalesce(days, 30), 1), 365); t0 timestamptz; res jsonb;
begin
  if not ld_check(u, p) then return jsonb_build_object('ok', false); end if;
  t0 := date_trunc('day', now()) - (d - 1) * interval '1 day';
  select jsonb_build_object(
    'ok', true, 'days', d, 'at', now(),
    'total', (select jsonb_build_object(
        'visitors', count(distinct v),
        'players', count(distinct v) filter (where k = 'play'),
        'plays', count(*) filter (where k = 'play'),
        'rounds', count(*) filter (where k = 'round'),
        'wins', count(*) filter (where k = 'round' and won),
        'minutes', round(coalesce(sum(dur) filter (where k = 'round'), 0)::numeric / 60, 1),
        'survive', round((avg(secs) filter (where k = 'round'))::numeric, 1),
        'crowd', round((avg(n) filter (where k = 'round' and m <> 'practice'))::numeric, 2),
        'together', count(*) filter (where k = 'round' and n >= 2),
        'invites', count(*) filter (where k = 'invite'),
        'shares', count(*) filter (where k = 'share'),
        'arrivals', count(distinct v) filter (where k = 'visit' and inv))
      from ld_events where ts >= t0),
    'ever', (select jsonb_build_object('visitors', count(distinct v), 'rounds', count(*) filter (where k = 'round'), 'since', min(ts)) from ld_events),
    'today', (select jsonb_build_object('visitors', count(distinct v), 'rounds', count(*) filter (where k = 'round')) from ld_events where ts >= date_trunc('day', now())),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', to_char(g.day, 'YYYY-MM-DD'), 'visitors', coalesce(x.visitors, 0), 'fresh', coalesce(x.fresh, 0), 'players', coalesce(x.players, 0), 'rounds', coalesce(x.rounds, 0)) order by g.day), '[]'::jsonb)
      from generate_series(t0, date_trunc('day', now()), interval '1 day') as g(day)
      left join (
        select date_trunc('day', e.ts) as day, count(distinct e.v) as visitors,
               count(distinct e.v) filter (where date_trunc('day', f.born) = date_trunc('day', e.ts)) as fresh,
               count(distinct e.v) filter (where e.k = 'play') as players,
               count(*) filter (where e.k = 'round') as rounds
        from ld_events e join (select v, min(ts) as born from ld_events group by v) f on f.v = e.v
        where e.ts >= t0 group by 1) x on x.day = g.day),
    'worlds', (select coalesce(jsonb_agg(to_jsonb(q) order by q.w), '[]'::jsonb) from (
        select w, count(*) filter (where k = 'play') as plays, count(*) filter (where k = 'round') as rounds,
               round((avg(secs) filter (where k = 'round'))::numeric, 1) as survive,
               count(*) filter (where k = 'round' and won) as wins
        from ld_events where ts >= t0 and w is not null and k in ('play', 'round') group by w) q),
    'cars', (select coalesce(jsonb_agg(to_jsonb(q) order by q.b), '[]'::jsonb) from (select b, count(*) as plays from ld_events where ts >= t0 and k = 'play' and b is not null group by b) q),
    'paints', (select coalesce(jsonb_agg(to_jsonb(q) order by q.c), '[]'::jsonb) from (select c, count(*) as plays from ld_events where ts >= t0 and k = 'play' and c is not null group by c) q),
    'modes', (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (select m, count(*) filter (where k = 'play') as plays, count(*) filter (where k = 'round') as rounds from ld_events where ts >= t0 and m is not null group by m) q),
    'devices', (select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (select dev, count(distinct v) as visitors from ld_events where ts >= t0 and k = 'visit' and dev is not null group by dev) q),
    'refs', (select coalesce(jsonb_agg(to_jsonb(q) order by q.visitors desc), '[]'::jsonb) from (select coalesce(src, 'direct') as ref, count(distinct v) as visitors from ld_events where ts >= t0 and k = 'visit' group by 1 order by 2 desc limit 8) q),
    'funnel', (select jsonb_build_object('visited', count(*), 'played', count(*) filter (where plays > 0), 'finished', count(*) filter (where rounds > 0), 'stayed', count(*) filter (where rounds >= 3), 'returned', count(*) filter (where ndays > 1))
      from (select v, count(*) filter (where k = 'play') as plays, count(*) filter (where k = 'round') as rounds, count(distinct date_trunc('day', ts)) as ndays from ld_events where ts >= t0 group by v) q),
    'recent', (select coalesce(jsonb_agg(to_jsonb(q) order by q.ts desc), '[]'::jsonb) from (select ts, left(v, 4) as v, k, m, w, b, c, n, secs, won, dev from ld_events order by ts desc limit 40) q)
  ) into res;
  return res;
end $$;

revoke execute on function public.ld_small(jsonb, int), public.ld_check(text, text) from public, anon, authenticated;
revoke execute on function public.ld_track(jsonb), public.ld_admin_set(text, text, text), public.ld_stats(text, text, int) from public;
grant execute on function public.ld_track(jsonb), public.ld_admin_set(text, text, text), public.ld_stats(text, text, int) to anon, authenticated;
notify pgrst, 'reload schema';
