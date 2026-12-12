-- RokSponsor database: run this once in Supabase → SQL Editor → New query → Run.
-- Safe to run again: it only creates what's missing and recreates its own rules and functions.
-- Upgrading from the single-sponsor (Grab) version? Run supabase/reset.sql first.

-- ---------- profiles: one per login ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('organizer', 'sponsor')),
  name text not null default '',
  email text not null default '',
  title text not null default '',
  org_name text not null default '',
  data jsonb not null default '{}'::jsonb,       -- organizer: draft, credits, ledger; both: small preferences
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- sponsors: one company per sponsor account, with its listing ----------
create table if not exists public.sponsors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete cascade,
  name text not null default '',
  published boolean not null default false,       -- organizers only see published listings
  data jsonb not null default '{}'::jsonb,        -- { listing, billing }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- sponsorship requests: the whole request travels as one JSON document ----------
create table if not exists public.requests (
  id text primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  sponsor_id uuid not null references public.sponsors (id) on delete cascade,
  status text not null default 'review',
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists requests_owner_idx on public.requests (owner_id);
create index if not exists requests_sponsor_idx on public.requests (sponsor_id);

-- ---------- each sponsor's activity feed (dashboard) ----------
create table if not exists public.activity (
  id bigint generated always as identity primary key,
  sponsor_id uuid not null references public.sponsors (id) on delete cascade,
  d text not null,                                -- YYYY-MM-DD
  t text not null,
  created_at timestamptz not null default now()
);
create index if not exists activity_sponsor_idx on public.activity (sponsor_id, created_at desc);

-- ---------- helpers ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;
create or replace function public.my_sponsor() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.sponsors where owner_id = auth.uid();
$$;

create or replace function public.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch();
drop trigger if exists sponsors_touch on public.sponsors;
create trigger sponsors_touch before update on public.sponsors for each row execute function public.touch();
drop trigger if exists requests_touch on public.requests;
create trigger requests_touch before update on public.requests for each row execute function public.touch();

-- a new login gets its profile from what it chose at sign-up; a sponsor login also gets its company
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := case when new.raw_user_meta_data->>'role' = 'sponsor' then 'sponsor' else 'organizer' end;
begin
  insert into public.profiles (id, role, name, email, title, org_name)
  values (new.id, r, coalesce(new.raw_user_meta_data->>'name', ''), coalesce(new.email, ''),
          coalesce(new.raw_user_meta_data->>'title', ''), coalesce(new.raw_user_meta_data->>'org_name', ''))
  on conflict (id) do nothing;
  if r = 'sponsor' then
    insert into public.sponsors (owner_id, name) values (new.id, coalesce(nullif(new.raw_user_meta_data->>'org_name', ''), 'New sponsor'))
    on conflict (owner_id) do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- a request copies who it's for; only a published sponsor can receive new requests
create or replace function public.check_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and not exists (select 1 from public.sponsors where id = new.sponsor_id and published) then
    raise exception 'This sponsor is not taking requests.';
  end if;
  if tg_op = 'UPDATE' and (new.sponsor_id <> old.sponsor_id or new.owner_id <> old.owner_id) then
    raise exception 'A request can''t move to another sponsor or organizer.';
  end if;
  return new;
end; $$;
drop trigger if exists requests_check on public.requests;
create trigger requests_check before insert or update on public.requests for each row execute function public.check_request();

-- anyone signed in adds to a sponsor's feed through this function, if they work with that sponsor
create or replace function public.log_activity(sponsor uuid, d text, t text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in required'; end if;
  if sponsor <> coalesce(public.my_sponsor(), '00000000-0000-0000-0000-000000000000'::uuid)
     and not exists (select 1 from public.requests where sponsor_id = sponsor and owner_id = auth.uid()) then
    raise exception 'not your sponsor';
  end if;
  insert into public.activity (sponsor_id, d, t) values (sponsor, left(d, 10), left(t, 300));
end; $$;

-- ---------- row-level security ----------
alter table public.profiles enable row level security;
alter table public.sponsors enable row level security;
alter table public.requests enable row level security;
alter table public.activity enable row level security;

drop policy if exists "own profile read" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read" on public.profiles for select using (id = auth.uid());
create policy "own profile update" on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid() and role = public.my_role());

-- published listings are public; a sponsor always sees and edits its own
drop policy if exists "sponsor read" on public.sponsors;
drop policy if exists "sponsor update" on public.sponsors;
create policy "sponsor read" on public.sponsors for select using (published or owner_id = auth.uid());
create policy "sponsor update" on public.sponsors for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- organizers see and change their own requests; a sponsor sees and works on the requests sent to it
drop policy if exists "request read" on public.requests;
drop policy if exists "request insert" on public.requests;
drop policy if exists "request update" on public.requests;
drop policy if exists "request delete" on public.requests;
create policy "request read" on public.requests for select using (owner_id = auth.uid() or sponsor_id = public.my_sponsor());
create policy "request insert" on public.requests for insert with check (owner_id = auth.uid() and public.my_role() = 'organizer');
create policy "request update" on public.requests for update using (owner_id = auth.uid() or sponsor_id = public.my_sponsor());
create policy "request delete" on public.requests for delete using (owner_id = auth.uid() and status = 'review');

drop policy if exists "activity read" on public.activity;
create policy "activity read" on public.activity for select using (sponsor_id = public.my_sponsor());

-- ---------- table permissions ----------
-- Newer Supabase projects don't grant these automatically. Row-level security above still decides which rows each person sees.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.sponsors to anon;
grant select, insert, update, delete on public.profiles, public.sponsors, public.requests, public.activity to authenticated;
grant all on public.profiles, public.sponsors, public.requests, public.activity to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.my_role(), public.my_sponsor(), public.log_activity(uuid, text, text) to authenticated, service_role;

-- ---------- live updates ----------
do $$ begin
  begin alter publication supabase_realtime add table public.requests; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.activity; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.sponsors; exception when duplicate_object then null; end;
end $$;

-- ---------- files: decks, chat attachments, report photos ----------
insert into storage.buckets (id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
drop policy if exists "files read" on storage.objects;
drop policy if exists "files upload" on storage.objects;
-- any signed-in user can read: files are only ever linked from requests the reader can already see
create policy "files read" on storage.objects for select using (bucket_id = 'files' and auth.uid() is not null);
-- uploads go into the uploader's own folder: <user id>/...
create policy "files upload" on storage.objects for insert with check (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text);
