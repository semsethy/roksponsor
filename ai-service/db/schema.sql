-- RokSponsor v2 schema (Postgres, Supabase-compatible). Lives in its own schema `rs`, so it can run beside the old `public` tables.
-- Safe to run twice. Needs: an `auth.users` table (Supabase has it; db/stub_supabase.sql fakes it for local tests).
--
-- Security model
--   * The FastAPI service logs in as `rs_api`, which can do nothing except `SET ROLE rs_app`. No admin or service key is involved.
--   * Per request the service sets `request.jwt.claims` and becomes `rs_app`, so every query below runs under row-level security as that user.
--   * `rs_app` has column-level grants only. Status, turn, price and signatures change only through the SECURITY DEFINER functions.
--   * Nothing here is granted to Supabase's `anon` or `authenticated` roles, so exposing `rs` through PostgREST would expose nothing.

create schema if not exists rs;

do $$ begin
  if not exists (select from pg_roles where rolname = 'rs_app') then create role rs_app nologin; end if;
  if not exists (select from pg_roles where rolname = 'rs_api') then create role rs_api login noinherit; end if;
end $$;
grant rs_app to rs_api;
grant usage on schema rs to rs_app;

-- the signed-in user, read from the claims the API sets for the transaction
create or replace function rs.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                         nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'), '')::uuid
$$;

create or replace function rs.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table if not exists rs.settings (key text primary key, value jsonb not null);
create table if not exists rs.event_types (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  default_accepted boolean not null default true,
  active boolean not null default true,
  sort int not null default 0
);
create table if not exists rs.focus_areas (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  sort int not null default 0
);
create table if not exists rs.benefit_groups (id text primary key, label text not null, sort int not null default 0);
create table if not exists rs.lookup_values (
  kind text not null check (kind in ('audience', 'age_band')),
  key text not null,
  sort int not null default 0,
  primary key (kind, key)
);
create table if not exists rs.plans (id text primary key, name text not null, price_usd numeric not null default 0, max_active int);
create table if not exists rs.status_transitions (
  from_status text not null, to_status text not null,
  actor text not null check (actor in ('organizer', 'sponsor')),
  primary key (from_status, to_status, actor)
);

create or replace function rs.cfg(p_key text) returns jsonb language sql stable security definer set search_path = rs, pg_temp as $$
  select value from rs.settings where key = p_key
$$;

create table if not exists rs.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('organizer', 'sponsor')),
  name text not null default '' check (length(name) <= 120),
  email text not null default '',
  title text not null default '' check (length(title) <= 120),
  org_name text not null default '' check (length(org_name) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- a sponsor's public listing (the private parts are in sponsor_private and sponsor_benefit_wants)
create table if not exists rs.sponsors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references rs.profiles (id) on delete cascade,
  name text not null default '' check (length(name) <= 160),
  title text not null default '' check (length(title) <= 200),
  description text not null default '' check (length(description) <= 4000),
  cities text not null default '' check (length(cities) <= 300),
  reply_days int not null default 5 check (reply_days between 0 and 365),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint publish_needs_listing check (not published or (title <> '' and description <> '' and cities <> ''))
);

create or replace function rs.my_role() returns text language sql stable security definer set search_path = rs, pg_temp as $$
  select role from rs.profiles where id = rs.uid()
$$;
create or replace function rs.my_sponsor() returns uuid language sql stable security definer set search_path = rs, pg_temp as $$
  select id from rs.sponsors where owner_id = rs.uid()
$$;
create or replace function rs.side_of(p_organizer uuid, p_sponsor uuid) returns text language sql stable security definer set search_path = rs, pg_temp as $$
  select case when p_organizer = rs.uid() then 'organizer' when p_sponsor = rs.my_sponsor() then 'sponsor' end
$$;

-- the hard rules the sponsor sets (public: organizers see why a request is flagged)
create table if not exists rs.sponsor_rules (
  sponsor_id uuid primary key references rs.sponsors (id) on delete cascade,
  min_notice_days int not null default 21 check (min_notice_days >= 0),
  min_guests int not null default 50 check (min_guests >= 0),
  max_per_guest numeric not null default 5 check (max_per_guest >= 0),
  cash_on boolean not null default false,
  cash_max numeric not null default 1000 check (cash_max >= 0),
  promo_on boolean not null default false,
  promo_pct_min int not null default 10 check (promo_pct_min between 0 and 100),
  promo_pct_max int not null default 50 check (promo_pct_max between 0 and 100),
  promo_cap_max_khr numeric not null default 8000 check (promo_cap_max_khr >= 0),
  subs_on boolean not null default false,
  subs_label text not null default '' check (length(subs_label) <= 80),
  subs_unit_value numeric not null default 10 check (subs_unit_value >= 0),
  subs_max int not null default 10 check (subs_max >= 0),
  check (promo_pct_min <= promo_pct_max)
);
-- private to the sponsor
create table if not exists rs.sponsor_private (
  sponsor_id uuid primary key references rs.sponsors (id) on delete cascade,
  goals_text text not null default '' check (length(goals_text) <= 4000),
  budget_period text not null default '',
  budget_cash numeric not null default 0 check (budget_cash >= 0),
  budget_inkind numeric not null default 0 check (budget_inkind >= 0),
  used_cash numeric not null default 0 check (used_cash >= 0),
  used_inkind numeric not null default 0 check (used_inkind >= 0)
);
create table if not exists rs.sponsor_products (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  label text not null check (length(label) between 1 and 80),
  unique (sponsor_id, label)
);
create table if not exists rs.sponsor_event_types (
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  event_type_id uuid not null references rs.event_types (id) on delete cascade,
  accepted boolean not null,
  primary key (sponsor_id, event_type_id)
);
create table if not exists rs.sponsor_focus (
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  focus_id uuid not null references rs.focus_areas (id) on delete cascade,
  enabled boolean not null default true,
  primary key (sponsor_id, focus_id)
);

-- benefits an organizer can offer: platform-wide (sponsor_id null) or one sponsor's own
create table if not exists rs.benefits (
  id uuid primary key default gen_random_uuid(),
  group_id text not null references rs.benefit_groups (id),
  sponsor_id uuid references rs.sponsors (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(label) between 1 and 120),
  qty_unit text check (qty_unit is null or length(qty_unit) <= 30),
  phase text not null default 'during' check (phase in ('before', 'during', 'after')),
  active boolean not null default true
);
create unique index if not exists benefits_key_uq on rs.benefits (coalesce(sponsor_id, '00000000-0000-0000-0000-000000000000'::uuid), key);
-- a sponsor's own benefit can't reuse a platform key: requests look benefits up by key, so a clash would be ambiguous
create or replace function rs.benefit_guard() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
begin
  if new.sponsor_id is not null and exists (select 1 from rs.benefits where sponsor_id is null and key = new.key) then
    raise exception 'benefit_key_taken' using errcode = 'RS409';
  end if;
  return new;
end $$;
drop trigger if exists benefit_guard on rs.benefits;
create trigger benefit_guard before insert on rs.benefits for each row execute function rs.benefit_guard();
create table if not exists rs.sponsor_benefit_wants (
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  benefit_id uuid not null references rs.benefits (id) on delete cascade,
  want text not null check (want in ('high', 'med', 'low')),
  primary key (sponsor_id, benefit_id)
);

-- the form: core fields (backed by a requests column) and fields a sponsor adds
create table if not exists rs.field_definitions (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid references rs.sponsors (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text not null check (length(label) between 1 and 200),
  type text not null check (type in ('text', 'number', 'date', 'yesno', 'choice')),
  options jsonb check (options is null or jsonb_typeof(options) = 'array'),
  required boolean not null default false,
  is_core boolean not null default false,
  sort int not null default 100,
  active boolean not null default true,
  version int not null default 1,
  created_at timestamptz not null default now(),
  check (type <> 'choice' or (options is not null and jsonb_array_length(options) between 1 and 50)),
  check (not is_core or sponsor_id is null)
);
create unique index if not exists field_key_uq on rs.field_definitions (coalesce(sponsor_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

create or replace function rs.field_defs_guard() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
begin
  if tg_op = 'INSERT' and new.sponsor_id is not null
     and exists (select 1 from rs.field_definitions where sponsor_id is null and key = new.key) then
    raise exception 'field_key_taken' using errcode = 'RS409';
  end if;
  if tg_op = 'UPDATE' and (new.label, new.required, new.options) is distinct from (old.label, old.required, old.options) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
drop trigger if exists field_defs_guard on rs.field_definitions;
create trigger field_defs_guard before insert or update on rs.field_definitions for each row execute function rs.field_defs_guard();

create table if not exists rs.subscriptions (
  sponsor_id uuid primary key references rs.sponsors (id) on delete cascade,
  plan text not null default 'explorer' references rs.plans (id),
  renews_on date not null default (current_date + 30)
);
create table if not exists rs.invoices (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  plan text not null references rs.plans (id),
  amount_usd numeric not null,
  issued_on date not null default current_date
);
create table if not exists rs.credit_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references rs.profiles (id) on delete cascade,
  delta_fc int not null,
  reason text not null default '',
  request_id uuid,
  at timestamptz not null default now()
);
create index if not exists credit_ledger_user_idx on rs.credit_ledger (user_id, at desc);
create or replace function rs.credit_balance(p_user uuid) returns int language sql stable security definer set search_path = rs, pg_temp as $$
  select coalesce(sum(delta_fc), 0)::int from rs.credit_ledger where user_id = p_user and p_user = rs.uid()
$$;

create table if not exists rs.activity (
  id bigint generated always as identity primary key,
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  text text not null check (length(text) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists activity_sponsor_idx on rs.activity (sponsor_id, created_at desc);

create table if not exists rs.requests (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references rs.profiles (id) on delete cascade,
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  event_type_id uuid references rs.event_types (id),
  status text not null default 'review' check (status in ('review', 'negotiating', 'approving', 'agreement', 'ongoing', 'report', 'closed', 'declined')),
  turn text not null default 'sponsor' check (turn in ('organizer', 'sponsor')),
  name text not null default '' check (length(name) <= 200),
  date_from date,
  date_to date,
  venue text not null default '' check (length(venue) <= 200),
  guests int check (guests is null or guests between 0 and 10000000),
  last_year_guests int check (last_year_guests is null or last_year_guests between 0 and 10000000),
  audience text,
  age_band text,
  description text not null default '' check (length(description) <= 5000),
  currency text not null default 'KHR' check (currency in ('KHR', 'USD')),
  org_name text not null default '' check (length(org_name) <= 160),
  contact_name text not null default '' check (length(contact_name) <= 120),
  contact_role text not null default '' check (length(contact_role) <= 120),
  contact_email text not null default '' check (length(contact_email) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_to is null or date_from is null or date_to >= date_from)
);
create index if not exists requests_organizer_idx on rs.requests (organizer_id, updated_at desc);
create index if not exists requests_sponsor_idx on rs.requests (sponsor_id, status, updated_at desc);

create table if not exists rs.request_tiers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references rs.requests (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  is_main boolean not null default false,
  position int not null default 0
);
create index if not exists request_tiers_req_idx on rs.request_tiers (request_id);
create unique index if not exists request_tiers_one_main on rs.request_tiers (request_id) where is_main;
create table if not exists rs.tier_asks (
  id uuid primary key default gen_random_uuid(),
  tier_id uuid not null references rs.request_tiers (id) on delete cascade,
  kind text not null check (kind in ('promo', 'subs', 'cash')),
  amount numeric not null default 0 check (amount >= 0 and amount <= 1000000000),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and length(detail::text) <= 5000),
  unique (tier_id, kind)
);
create table if not exists rs.tier_benefits (
  tier_id uuid not null references rs.request_tiers (id) on delete cascade,
  benefit_id uuid not null references rs.benefits (id),
  qty int not null default 1 check (qty between 1 and 99),
  primary key (tier_id, benefit_id)
);
create table if not exists rs.request_field_values (
  request_id uuid not null references rs.requests (id) on delete cascade,
  field_id uuid not null references rs.field_definitions (id),
  value jsonb not null,
  source text not null default 'organizer' check (source in ('ai', 'organizer')),
  updated_at timestamptz not null default now(),
  value_num numeric generated always as (case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric end) stored,
  value_text text generated always as (case when jsonb_typeof(value) = 'string' then value #>> '{}' end) stored,
  primary key (request_id, field_id),
  check (length(value::text) <= 4000)
);
create index if not exists rfv_num_idx on rs.request_field_values (field_id, value_num) where value_num is not null;
create index if not exists rfv_text_idx on rs.request_field_values (field_id, value_text) where value_text is not null;

-- one row per message, so two people writing at once never overwrite each other
create table if not exists rs.request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references rs.requests (id) on delete cascade,
  author_id uuid not null references rs.profiles (id),
  side text not null check (side in ('organizer', 'sponsor')),
  body text not null check (length(body) between 1 and 4000),
  file_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists request_messages_idx on rs.request_messages (request_id, created_at);

create table if not exists rs.request_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references rs.requests (id) on delete cascade,
  from_side text not null check (from_side in ('organizer', 'sponsor')),
  cash_usd numeric not null check (cash_usd >= 0),
  terms jsonb not null default '{}'::jsonb check (jsonb_typeof(terms) = 'object'),
  state text not null default 'open' check (state in ('open', 'accepted', 'superseded')),
  created_at timestamptz not null default now()
);
create index if not exists request_offers_idx on rs.request_offers (request_id, created_at);
create unique index if not exists request_offers_one_open on rs.request_offers (request_id) where state = 'open';

create table if not exists rs.status_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references rs.requests (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid,
  note text not null default '',
  at timestamptz not null default now()
);
create index if not exists status_history_idx on rs.status_history (request_id, at);

create table if not exists rs.agreements (
  request_id uuid primary key references rs.requests (id) on delete cascade,
  terms_snapshot jsonb not null,
  sent_at timestamptz not null default now(),
  signed_by_org_at timestamptz,
  signed_by_sponsor_at timestamptz
);
create table if not exists rs.delivery_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references rs.requests (id) on delete cascade,
  benefit_id uuid not null references rs.benefits (id),
  qty_promised int not null default 1 check (qty_promised >= 1),
  qty_done int not null default 0,
  proof_file_id uuid,
  unique (request_id, benefit_id),
  check (qty_done between 0 and qty_promised)
);
create table if not exists rs.reports (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references rs.requests (id) on delete cascade,
  summary text not null check (length(summary) between 1 and 8000),
  submitted_at timestamptz not null default now()
);

create table if not exists rs.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default rs.uid() references rs.profiles (id) on delete cascade,
  request_id uuid references rs.requests (id) on delete set null,
  storage_path text not null unique check (length(storage_path) <= 500 and storage_path !~ '\.\.'),
  kind text not null default 'other' check (kind in ('deck', 'chat', 'report', 'agreement', 'proof', 'other')),
  mime text not null default '' check (length(mime) <= 100),
  bytes bigint check (bytes is null or bytes >= 0),
  sha256 text,
  created_at timestamptz not null default now(),
  check (starts_with(storage_path, owner_id::text || '/'))
);
create index if not exists files_owner_idx on rs.files (owner_id);
create index if not exists files_request_idx on rs.files (request_id) where request_id is not null;
alter table rs.request_messages drop constraint if exists request_messages_file_fk;
alter table rs.request_messages add constraint request_messages_file_fk foreign key (file_id) references rs.files (id) on delete set null;
alter table rs.delivery_items drop constraint if exists delivery_items_proof_fk;
alter table rs.delivery_items add constraint delivery_items_proof_fk foreign key (proof_file_id) references rs.files (id) on delete set null;

-- used by the Storage policy: who may read an object (see db/storage_policies.sql)
create or replace function rs.can_read_file(p_path text) returns boolean language sql stable security definer set search_path = rs, pg_temp as $$
  select rs.uid() is not null and (
    split_part(p_path, '/', 1) = rs.uid()::text
    or exists (
      select 1 from rs.files f join rs.requests r on r.id = f.request_id
      where f.storage_path = p_path and (r.organizer_id = rs.uid() or r.sponsor_id = rs.my_sponsor())))
$$;

create table if not exists rs.ai_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default rs.uid() references rs.profiles (id) on delete cascade,
  kind text not null check (kind in ('validate', 'extract', 'rubric', 'field_suggest', 'score')),
  model text not null default '',
  prompt_version text not null default '',
  tokens_in int,
  tokens_out int,
  cost_usd numeric(10, 6) not null default 0,
  ok boolean,
  error_code text,
  subject_id uuid,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists ai_runs_user_idx on rs.ai_runs (user_id, created_at desc);

create table if not exists rs.ai_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default rs.uid() references rs.profiles (id) on delete cascade,
  request_id uuid references rs.requests (id) on delete set null,
  file_id uuid references rs.files (id) on delete set null,
  sponsor_id uuid not null references rs.sponsors (id) on delete cascade,
  source text not null check (source in ('pdf', 'text')),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  is_valid boolean,
  reason text not null default '',
  missing_keys text[] not null default '{}',
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists ai_analyses_user_idx on rs.ai_analyses (user_id, created_at desc);
create table if not exists rs.analysis_fields (
  analysis_id uuid not null references rs.ai_analyses (id) on delete cascade,
  field_id uuid not null references rs.field_definitions (id),
  value jsonb,
  page int,
  quote text check (quote is null or length(quote) <= 300),
  quote_verified boolean,
  primary key (analysis_id, field_id)
);

create table if not exists rs.rubrics (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null default rs.my_sponsor() references rs.sponsors (id) on delete cascade,
  version int not null,
  goals_text text not null default '' check (length(goals_text) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approved_at timestamptz,
  approved_by uuid references rs.profiles (id),
  created_at timestamptz not null default now(),
  unique (sponsor_id, version)
);
create unique index if not exists rubrics_one_approved on rs.rubrics (sponsor_id) where status = 'approved';
create or replace function rs.rubric_version() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('rubric:' || new.sponsor_id::text, 0));
  select coalesce(max(version), 0) + 1 into new.version from rs.rubrics where sponsor_id = new.sponsor_id;
  return new;
end $$;
drop trigger if exists rubric_version on rs.rubrics;
create trigger rubric_version before insert on rs.rubrics for each row execute function rs.rubric_version();

create table if not exists rs.rubric_criteria (
  id uuid primary key default gen_random_uuid(),
  rubric_id uuid not null references rs.rubrics (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name text not null check (length(name) between 1 and 120),
  description text not null default '' check (length(description) <= 1000),
  weight int not null check (weight between 1 and 100),
  position int not null default 0,
  unique (rubric_id, key)
);
create table if not exists rs.rubric_levels (
  criterion_id uuid not null references rs.rubric_criteria (id) on delete cascade,
  rating int not null check (rating between 0 and 4),
  definition text not null check (length(definition) <= 600),
  primary key (criterion_id, rating)
);
create table if not exists rs.evaluations (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null default rs.my_sponsor() references rs.sponsors (id) on delete cascade,
  request_id uuid not null references rs.requests (id) on delete cascade,
  rubric_id uuid not null references rs.rubrics (id),
  eligible boolean not null,
  rule_results jsonb not null default '[]'::jsonb,
  goal_fit int check (goal_fit is null or goal_fit between 0 and 100),
  source text not null check (source in ('pdf', 'text', 'brief')),
  created_by uuid not null default rs.uid(),
  created_at timestamptz not null default now()
);
create index if not exists evaluations_req_idx on rs.evaluations (request_id, created_at desc);
create index if not exists evaluations_sponsor_idx on rs.evaluations (sponsor_id, created_at desc);
create table if not exists rs.evaluation_ratings (
  evaluation_id uuid not null references rs.evaluations (id) on delete cascade,
  criterion_id uuid not null references rs.rubric_criteria (id),
  rating int not null check (rating between 0 and 4),
  reason text not null default '' check (length(reason) <= 1000),
  quote text not null default '' check (length(quote) <= 400),
  quote_verified boolean,
  primary key (evaluation_id, criterion_id)
);

drop trigger if exists profiles_touch on rs.profiles;
create trigger profiles_touch before update on rs.profiles for each row execute function rs.touch();
drop trigger if exists sponsors_touch on rs.sponsors;
create trigger sponsors_touch before update on rs.sponsors for each row execute function rs.touch();
drop trigger if exists requests_touch on rs.requests;
create trigger requests_touch before update on rs.requests for each row execute function rs.touch();

-- a new login gets a profile; sponsors also get a listing, rules and a free plan; organizers get welcome credits
create or replace function rs.handle_new_user() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare r text := case when new.raw_user_meta_data ->> 'role' = 'sponsor' then 'sponsor' else 'organizer' end; sid uuid;
begin
  insert into rs.profiles (id, role, name, email, title, org_name)
  values (new.id, r, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 120), coalesce(new.email, ''),
          left(coalesce(new.raw_user_meta_data ->> 'title', ''), 120), left(coalesce(new.raw_user_meta_data ->> 'org_name', ''), 160))
  on conflict (id) do nothing;
  if r = 'sponsor' then
    insert into rs.sponsors (owner_id, name) values (new.id, left(coalesce(nullif(new.raw_user_meta_data ->> 'org_name', ''), 'New sponsor'), 160))
    on conflict (owner_id) do nothing returning id into sid;
    if sid is not null then
      insert into rs.sponsor_rules (sponsor_id) values (sid);
      insert into rs.sponsor_private (sponsor_id) values (sid);
      insert into rs.subscriptions (sponsor_id) values (sid);
    end if;
  else
    insert into rs.credit_ledger (user_id, delta_fc, reason) values (new.id, (rs.cfg('credits.welcome') #>> '{}')::int, 'Welcome credits');
  end if;
  return new;
end $$;
drop trigger if exists rs_on_auth_user_created on auth.users;
create trigger rs_on_auth_user_created after insert on auth.users for each row execute function rs.handle_new_user();

-- sending a request: only an organizer, only to a published sponsor, and it costs credits (checked under a lock, so two sends can't spend the same credits)
create or replace function rs.request_before_write() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare cost int := (rs.cfg('credits.per_application') #>> '{}')::int; bal int;
begin
  if tg_op = 'INSERT' then
    if rs.uid() is null or rs.my_role() is distinct from 'organizer' then raise exception 'organizers_only' using errcode = 'RS403'; end if;
    new.organizer_id := rs.uid();
    new.status := 'review'; new.turn := 'sponsor';
    if not exists (select 1 from rs.sponsors where id = new.sponsor_id and published) then
      raise exception 'sponsor_not_taking_requests' using errcode = 'RS409';
    end if;
    perform 1 from rs.profiles where id = new.organizer_id for update;
    select coalesce(sum(delta_fc), 0) into bal from rs.credit_ledger where user_id = new.organizer_id;
    if bal < cost then raise exception 'insufficient_credits' using errcode = 'RS402', detail = format('need %s have %s', cost, bal); end if;
  end if;
  if new.audience is not null and not exists (select 1 from rs.lookup_values where kind = 'audience' and key = new.audience) then
    raise exception 'unknown_audience' using errcode = 'RS422';
  end if;
  if new.age_band is not null and not exists (select 1 from rs.lookup_values where kind = 'age_band' and key = new.age_band) then
    raise exception 'unknown_age_band' using errcode = 'RS422';
  end if;
  return new;
end $$;
drop trigger if exists request_before_write on rs.requests;
create trigger request_before_write before insert or update on rs.requests for each row execute function rs.request_before_write();

create or replace function rs.request_after_insert() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare cost int := (rs.cfg('credits.per_application') #>> '{}')::int;
begin
  insert into rs.credit_ledger (user_id, delta_fc, reason, request_id) values (new.organizer_id, -cost, 'Applied: ' || left(new.name, 120), new.id);
  insert into rs.status_history (request_id, from_status, to_status, actor_id) values (new.id, null, 'review', new.organizer_id);
  insert into rs.activity (sponsor_id, text) values (new.sponsor_id, left('New request: ' || coalesce(nullif(new.name, ''), 'Untitled event'), 300));
  return new;
end $$;
drop trigger if exists request_after_insert on rs.requests;
create trigger request_after_insert after insert on rs.requests for each row execute function rs.request_after_insert();

create or replace function rs.check_one_main() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare rid uuid := coalesce(new.request_id, old.request_id); n int; m int;
begin
  select count(*), count(*) filter (where is_main) into n, m from rs.request_tiers where request_id = rid;
  if n > 0 and m <> 1 then raise exception 'exactly_one_main_tier' using errcode = 'RS422'; end if;
  return null;
end $$;
drop trigger if exists request_tiers_one_main on rs.request_tiers;
create constraint trigger request_tiers_one_main after insert or update or delete on rs.request_tiers
  deferrable initially deferred for each row execute function rs.check_one_main();

-- a message is written by whoever sends it: the side and author come from the login, not from the client
create or replace function rs.message_before_insert() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests; s text;
begin
  select * into r from rs.requests where id = new.request_id;
  s := case when found then rs.side_of(r.organizer_id, r.sponsor_id) end;
  if s is null then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if r.status in ('closed', 'declined') then raise exception 'request_closed' using errcode = 'RS409'; end if;
  new.author_id := rs.uid(); new.side := s;
  if new.file_id is not null and not exists (select 1 from rs.files where id = new.file_id and owner_id = rs.uid()) then
    raise exception 'file_not_yours' using errcode = 'RS403';
  end if;
  return new;
end $$;
drop trigger if exists message_before_insert on rs.request_messages;
create trigger message_before_insert before insert on rs.request_messages for each row execute function rs.message_before_insert();

create or replace function rs.subscription_invoice() returns trigger language plpgsql security definer set search_path = rs, pg_temp as $$
declare price numeric;
begin
  select price_usd into price from rs.plans where id = new.plan;
  if price > 0 then insert into rs.invoices (sponsor_id, plan, amount_usd) values (new.sponsor_id, new.plan, price); end if;
  new.renews_on := current_date + 30;
  return new;
end $$;
drop trigger if exists subscription_invoice on rs.subscriptions;
create trigger subscription_invoice before update of plan on rs.subscriptions for each row when (old.plan is distinct from new.plan) execute function rs.subscription_invoice();

-- the only way to change status, offers, signatures and AI metering
create or replace function rs.log_status(p_request uuid, p_from text, p_to text, p_sponsor uuid, p_name text) returns void
language plpgsql security definer set search_path = rs, pg_temp as $$
begin
  insert into rs.status_history (request_id, from_status, to_status, actor_id) values (p_request, p_from, p_to, rs.uid());
  insert into rs.activity (sponsor_id, text) values (p_sponsor, left(coalesce(nullif(p_name, ''), 'Untitled event') || ': ' || coalesce(p_from, 'new') || ' → ' || p_to, 300));
end $$;

create or replace function rs.transition_request(p_request uuid, p_to text) returns text
language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests; side text;
begin
  select * into r from rs.requests where id = p_request for update;
  side := case when found then rs.side_of(r.organizer_id, r.sponsor_id) end;
  if side is null then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if not exists (select 1 from rs.status_transitions where from_status = r.status and to_status = p_to and actor = side) then
    raise exception 'transition_not_allowed' using errcode = 'RS409', detail = r.status || ' -> ' || p_to;
  end if;
  update rs.requests set status = p_to,
    turn = case when p_to = 'negotiating' then (case side when 'organizer' then 'sponsor' else 'organizer' end) else turn end
  where id = r.id;
  perform rs.log_status(r.id, r.status, p_to, r.sponsor_id, r.name);
  return p_to;
end $$;

create or replace function rs.submit_offer(p_request uuid, p_cash numeric, p_terms jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests; side text; oid uuid;
begin
  if p_cash is null or p_cash < 0 or p_cash > 100000000 then raise exception 'invalid_cash' using errcode = 'RS422'; end if;
  p_terms := coalesce(p_terms, '{}'::jsonb);
  if jsonb_typeof(p_terms) <> 'object' or length(p_terms::text) > 20000 then raise exception 'invalid_terms' using errcode = 'RS422'; end if;
  select * into r from rs.requests where id = p_request for update;
  side := case when found then rs.side_of(r.organizer_id, r.sponsor_id) end;
  if side is null then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if r.status not in ('review', 'negotiating') then raise exception 'bad_state' using errcode = 'RS409', detail = r.status; end if;
  if r.turn <> side then raise exception 'not_your_turn' using errcode = 'RS409'; end if;
  update rs.request_offers set state = 'superseded' where request_id = r.id and state = 'open';
  insert into rs.request_offers (request_id, from_side, cash_usd, terms) values (r.id, side, p_cash, p_terms) returning id into oid;
  update rs.requests set status = 'negotiating', turn = case side when 'organizer' then 'sponsor' else 'organizer' end where id = r.id;
  if r.status <> 'negotiating' then perform rs.log_status(r.id, r.status, 'negotiating', r.sponsor_id, r.name); end if;
  return oid;
end $$;

create or replace function rs.accept_offer(p_offer uuid) returns void
language plpgsql security definer set search_path = rs, pg_temp as $$
declare o rs.request_offers; r rs.requests; side text;
begin
  select * into o from rs.request_offers where id = p_offer;
  if not found then raise exception 'offer_not_found' using errcode = 'RS404'; end if;
  select * into r from rs.requests where id = o.request_id for update;
  side := rs.side_of(r.organizer_id, r.sponsor_id);
  if side is null then raise exception 'offer_not_found' using errcode = 'RS404'; end if;
  select * into o from rs.request_offers where id = p_offer;
  if o.state <> 'open' or r.status <> 'negotiating' then raise exception 'bad_state' using errcode = 'RS409'; end if;
  if o.from_side = side then raise exception 'cannot_accept_own_offer' using errcode = 'RS409'; end if;
  update rs.request_offers set state = 'accepted' where id = o.id;
  update rs.requests set status = 'approving', turn = 'sponsor' where id = r.id;
  perform rs.log_status(r.id, r.status, 'approving', r.sponsor_id, r.name);
end $$;

create or replace function rs.send_agreement(p_request uuid, p_extra jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests; snap jsonb;
begin
  select * into r from rs.requests where id = p_request for update;
  if not found or rs.side_of(r.organizer_id, r.sponsor_id) is distinct from 'sponsor' then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if r.status <> 'approving' then raise exception 'bad_state' using errcode = 'RS409', detail = r.status; end if;
  snap := jsonb_build_object(
    'request', jsonb_build_object('id', r.id, 'name', r.name, 'date_from', r.date_from, 'date_to', r.date_to, 'venue', r.venue, 'guests', r.guests, 'organizer', r.org_name, 'contact', r.contact_name),
    'sponsor', (select name from rs.sponsors where id = r.sponsor_id),
    'offer', (select to_jsonb(o) - 'request_id' from rs.request_offers o where o.request_id = r.id and o.state = 'accepted' order by created_at desc limit 1),
    'asks', (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'amount', a.amount, 'detail', a.detail)), '[]'::jsonb)
             from rs.request_tiers t join rs.tier_asks a on a.tier_id = t.id where t.request_id = r.id and t.is_main),
    'benefits', (select coalesce(jsonb_agg(jsonb_build_object('key', b.key, 'label', b.label, 'qty', tb.qty)), '[]'::jsonb)
                 from rs.request_tiers t join rs.tier_benefits tb on tb.tier_id = t.id join rs.benefits b on b.id = tb.benefit_id where t.request_id = r.id and t.is_main),
    'extra', coalesce(p_extra, '{}'::jsonb));
  insert into rs.agreements (request_id, terms_snapshot) values (r.id, snap)
    on conflict (request_id) do update set terms_snapshot = excluded.terms_snapshot, sent_at = now(), signed_by_org_at = null, signed_by_sponsor_at = null;
  update rs.requests set status = 'agreement', turn = 'organizer' where id = r.id;
  perform rs.log_status(r.id, 'approving', 'agreement', r.sponsor_id, r.name);
end $$;

create or replace function rs.sign_agreement(p_request uuid) returns text
language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests; side text; a rs.agreements;
begin
  select * into r from rs.requests where id = p_request for update;
  side := case when found then rs.side_of(r.organizer_id, r.sponsor_id) end;
  if side is null then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if r.status <> 'agreement' then raise exception 'bad_state' using errcode = 'RS409', detail = r.status; end if;
  if side = 'organizer' then update rs.agreements set signed_by_org_at = coalesce(signed_by_org_at, now()) where request_id = r.id;
  else update rs.agreements set signed_by_sponsor_at = coalesce(signed_by_sponsor_at, now()) where request_id = r.id; end if;
  select * into a from rs.agreements where request_id = r.id;
  if a.signed_by_org_at is not null and a.signed_by_sponsor_at is not null then
    update rs.requests set status = 'ongoing' where id = r.id;
    insert into rs.delivery_items (request_id, benefit_id, qty_promised)
      select r.id, tb.benefit_id, tb.qty from rs.request_tiers t join rs.tier_benefits tb on tb.tier_id = t.id where t.request_id = r.id and t.is_main
      on conflict (request_id, benefit_id) do nothing;
    perform rs.log_status(r.id, 'agreement', 'ongoing', r.sponsor_id, r.name);
    return 'ongoing';
  end if;
  return 'agreement';
end $$;

create or replace function rs.submit_report(p_request uuid, p_summary text) returns void
language plpgsql security definer set search_path = rs, pg_temp as $$
declare r rs.requests;
begin
  select * into r from rs.requests where id = p_request for update;
  if not found or rs.side_of(r.organizer_id, r.sponsor_id) is distinct from 'organizer' then raise exception 'request_not_found' using errcode = 'RS404'; end if;
  if r.status <> 'ongoing' then raise exception 'bad_state' using errcode = 'RS409', detail = r.status; end if;
  insert into rs.reports (request_id, summary) values (r.id, p_summary);
  update rs.requests set status = 'report', turn = 'sponsor' where id = r.id;
  perform rs.log_status(r.id, 'ongoing', 'report', r.sponsor_id, r.name);
end $$;

-- AI metering: counts and caps are checked under a per-user lock, so a burst of parallel calls can't slip past the limit
create or replace function rs.begin_ai_run(p_kind text, p_model text, p_prompt_version text) returns uuid
language plpgsql security definer set search_path = rs, pg_temp as $$
declare uid uuid := rs.uid(); n int; spent numeric; rid uuid;
begin
  if uid is null then raise exception 'sign_in_required' using errcode = 'RS401'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai:' || uid::text, 0));
  select count(*) into n from rs.ai_runs where user_id = uid and created_at > now() - interval '1 minute';
  if n >= (rs.cfg('ai.per_minute') #>> '{}')::int then raise exception 'rate_limited' using errcode = 'RS429'; end if;
  select coalesce(sum(cost_usd), 0) into spent from rs.ai_runs where user_id = uid and created_at > now() - interval '1 day';
  if spent >= (rs.cfg('ai.daily_usd_cap') #>> '{}')::numeric then raise exception 'budget_exceeded' using errcode = 'RS429'; end if;
  insert into rs.ai_runs (user_id, kind, model, prompt_version) values (uid, p_kind, left(p_model, 80), left(p_prompt_version, 40)) returning id into rid;
  return rid;
end $$;

create or replace function rs.finish_ai_run(p_run uuid, p_in int, p_out int, p_cost numeric, p_ok boolean, p_error text, p_subject uuid) returns void
language plpgsql security definer set search_path = rs, pg_temp as $$
begin
  update rs.ai_runs set tokens_in = p_in, tokens_out = p_out, cost_usd = least(greatest(coalesce(p_cost, 0), 0), 9999),
    ok = p_ok, error_code = left(p_error, 60), subject_id = p_subject, finished_at = now()
  where id = p_run and user_id = rs.uid() and finished_at is null;
end $$;

-- approving a rubric retires the previous one; an approved rubric is frozen (its criteria can no longer be edited)
create or replace function rs.approve_rubric(p_rubric uuid) returns int
language plpgsql security definer set search_path = rs, pg_temp as $$
declare sid uuid := rs.my_sponsor(); rb rs.rubrics; n int;
begin
  if sid is null then raise exception 'sponsors_only' using errcode = 'RS403'; end if;
  perform 1 from rs.sponsors where id = sid for update;
  select * into rb from rs.rubrics where id = p_rubric and sponsor_id = sid;
  if not found then raise exception 'rubric_not_found' using errcode = 'RS404'; end if;
  if rb.status <> 'draft' then raise exception 'bad_state' using errcode = 'RS409', detail = rb.status; end if;
  select count(*) into n from rs.rubric_criteria where rubric_id = rb.id;
  if n < 1 or n > 12 then raise exception 'needs_1_to_12_criteria' using errcode = 'RS422'; end if;
  update rs.rubrics set status = 'retired' where sponsor_id = sid and status = 'approved';
  update rs.rubrics set status = 'approved', approved_at = now(), approved_by = rs.uid() where id = rb.id;
  return rb.version;
end $$;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'rs' loop
    execute format('alter table rs.%I enable row level security', t);
  end loop;
end $$;

-- catalogs: everyone reads, nobody writes through the API (change them with a migration)
do $$ declare t text; begin
  foreach t in array array['settings', 'event_types', 'focus_areas', 'benefit_groups', 'lookup_values', 'plans', 'status_transitions'] loop
    execute format('drop policy if exists read_all on rs.%I', t);
    execute format('create policy read_all on rs.%I for select using (true)', t);
  end loop;
end $$;

-- profiles
drop policy if exists own_read on rs.profiles; drop policy if exists own_update on rs.profiles;
create policy own_read on rs.profiles for select using (id = (select rs.uid()));
create policy own_update on rs.profiles for update using (id = (select rs.uid())) with check (id = (select rs.uid()));

-- sponsors and their public setup: published, or your own
drop policy if exists sponsor_read on rs.sponsors; drop policy if exists sponsor_update on rs.sponsors;
create policy sponsor_read on rs.sponsors for select using (published or owner_id = (select rs.uid()));
create policy sponsor_update on rs.sponsors for update using (owner_id = (select rs.uid())) with check (owner_id = (select rs.uid()));

do $$ declare t text; begin
  foreach t in array array['sponsor_rules', 'sponsor_products', 'sponsor_event_types', 'sponsor_focus'] loop
    execute format('drop policy if exists pub_read on rs.%I', t);
    execute format('drop policy if exists own_write on rs.%I', t);
    execute format('create policy pub_read on rs.%I for select using (sponsor_id in (select id from rs.sponsors))', t);
    execute format('create policy own_write on rs.%I for all using (sponsor_id = (select rs.my_sponsor())) with check (sponsor_id = (select rs.my_sponsor()))', t);
  end loop;
  foreach t in array array['sponsor_private', 'sponsor_benefit_wants', 'subscriptions', 'invoices', 'activity'] loop
    execute format('drop policy if exists own_only on rs.%I', t);
    execute format('create policy own_only on rs.%I for all using (sponsor_id = (select rs.my_sponsor())) with check (sponsor_id = (select rs.my_sponsor()))', t);
  end loop;
end $$;

drop policy if exists benefit_read on rs.benefits; drop policy if exists benefit_write on rs.benefits;
create policy benefit_read on rs.benefits for select using (sponsor_id is null or sponsor_id in (select id from rs.sponsors));
create policy benefit_write on rs.benefits for all using (sponsor_id = (select rs.my_sponsor()))
  with check (sponsor_id = (select rs.my_sponsor()) and group_id = 'custom');

drop policy if exists field_read on rs.field_definitions; drop policy if exists field_write on rs.field_definitions;
create policy field_read on rs.field_definitions for select using (sponsor_id is null or sponsor_id in (select id from rs.sponsors));
create policy field_write on rs.field_definitions for all using (sponsor_id = (select rs.my_sponsor()))
  with check (sponsor_id = (select rs.my_sponsor()) and not is_core);

-- requests: the organizer and the receiving sponsor; only the organizer edits, and only while it is still in review
drop policy if exists req_read on rs.requests; drop policy if exists req_insert on rs.requests;
drop policy if exists req_update on rs.requests; drop policy if exists req_delete on rs.requests;
create policy req_read on rs.requests for select using (organizer_id = (select rs.uid()) or sponsor_id = (select rs.my_sponsor()));
create policy req_insert on rs.requests for insert with check (organizer_id = (select rs.uid()));
create policy req_update on rs.requests for update using (organizer_id = (select rs.uid()) and status = 'review') with check (organizer_id = (select rs.uid()));
create policy req_delete on rs.requests for delete using (organizer_id = (select rs.uid()) and status = 'review');

-- anything that hangs off a request is visible exactly when the request is (the subquery runs under the requests policy)
do $$ declare t text; begin
  foreach t in array array['request_tiers', 'request_field_values', 'request_messages', 'request_offers', 'status_history', 'agreements', 'delivery_items', 'reports'] loop
    execute format('drop policy if exists party_read on rs.%I', t);
    execute format('create policy party_read on rs.%I for select using (exists (select 1 from rs.requests r where r.id = request_id))', t);
  end loop;
end $$;
-- the organizer edits tiers, answers and delivery progress only in the stage that allows it
drop policy if exists org_edit on rs.request_tiers; drop policy if exists org_edit on rs.request_field_values;
create policy org_edit on rs.request_tiers for all
  using (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'review'))
  with check (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'review'));
create policy org_edit on rs.request_field_values for all
  using (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'review'))
  with check (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'review'));
drop policy if exists org_edit on rs.tier_asks; drop policy if exists org_edit on rs.tier_benefits;
drop policy if exists party_read on rs.tier_asks; drop policy if exists party_read on rs.tier_benefits;
create policy party_read on rs.tier_asks for select using (exists (select 1 from rs.request_tiers t where t.id = tier_id));
create policy party_read on rs.tier_benefits for select using (exists (select 1 from rs.request_tiers t where t.id = tier_id));
create policy org_edit on rs.tier_asks for all
  using (exists (select 1 from rs.request_tiers t join rs.requests r on r.id = t.request_id where t.id = tier_id and r.organizer_id = (select rs.uid()) and r.status = 'review'))
  with check (exists (select 1 from rs.request_tiers t join rs.requests r on r.id = t.request_id where t.id = tier_id and r.organizer_id = (select rs.uid()) and r.status = 'review'));
create policy org_edit on rs.tier_benefits for all
  using (exists (select 1 from rs.request_tiers t join rs.requests r on r.id = t.request_id where t.id = tier_id and r.organizer_id = (select rs.uid()) and r.status = 'review'))
  with check (exists (select 1 from rs.request_tiers t join rs.requests r on r.id = t.request_id where t.id = tier_id and r.organizer_id = (select rs.uid()) and r.status = 'review'));

drop policy if exists party_write on rs.request_messages;
create policy party_write on rs.request_messages for insert with check (exists (select 1 from rs.requests r where r.id = request_id));
drop policy if exists org_progress on rs.delivery_items;
create policy org_progress on rs.delivery_items for update
  using (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'ongoing'))
  with check (exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()) and r.status = 'ongoing'));

-- files: yours, or attached to a request you are part of
drop policy if exists file_read on rs.files; drop policy if exists file_insert on rs.files;
drop policy if exists file_update on rs.files; drop policy if exists file_delete on rs.files;
create policy file_read on rs.files for select using (owner_id = (select rs.uid()) or (request_id is not null and exists (select 1 from rs.requests r where r.id = request_id)));
create policy file_insert on rs.files for insert with check (owner_id = (select rs.uid()) and (request_id is null or exists (select 1 from rs.requests r where r.id = request_id)));
create policy file_update on rs.files for update using (owner_id = (select rs.uid()))
  with check (owner_id = (select rs.uid()) and (request_id is null or exists (select 1 from rs.requests r where r.id = request_id)));
create policy file_delete on rs.files for delete using (owner_id = (select rs.uid()));

drop policy if exists own_read on rs.credit_ledger;
create policy own_read on rs.credit_ledger for select using (user_id = (select rs.uid()));

-- AI data is the caller's own; rubrics and scores are the sponsor's alone
drop policy if exists own_read on rs.ai_runs;
create policy own_read on rs.ai_runs for select using (user_id = (select rs.uid()));
drop policy if exists own_all on rs.ai_analyses;
create policy own_all on rs.ai_analyses for all using (user_id = (select rs.uid()))
  with check (user_id = (select rs.uid()) and (request_id is null or exists (select 1 from rs.requests r where r.id = request_id and r.organizer_id = (select rs.uid()))));
drop policy if exists own_all on rs.analysis_fields;
create policy own_all on rs.analysis_fields for all using (exists (select 1 from rs.ai_analyses a where a.id = analysis_id))
  with check (exists (select 1 from rs.ai_analyses a where a.id = analysis_id));

drop policy if exists own_all on rs.rubrics;
create policy own_all on rs.rubrics for all using (sponsor_id = (select rs.my_sponsor())) with check (sponsor_id = (select rs.my_sponsor()));
drop policy if exists read_own on rs.rubric_criteria; drop policy if exists edit_draft on rs.rubric_criteria;
create policy read_own on rs.rubric_criteria for select using (exists (select 1 from rs.rubrics b where b.id = rubric_id));
create policy edit_draft on rs.rubric_criteria for all
  using (exists (select 1 from rs.rubrics b where b.id = rubric_id and b.status = 'draft'))
  with check (exists (select 1 from rs.rubrics b where b.id = rubric_id and b.status = 'draft'));
drop policy if exists read_own on rs.rubric_levels; drop policy if exists edit_draft on rs.rubric_levels;
create policy read_own on rs.rubric_levels for select using (exists (select 1 from rs.rubric_criteria c where c.id = criterion_id));
create policy edit_draft on rs.rubric_levels for all
  using (exists (select 1 from rs.rubric_criteria c join rs.rubrics b on b.id = c.rubric_id where c.id = criterion_id and b.status = 'draft'))
  with check (exists (select 1 from rs.rubric_criteria c join rs.rubrics b on b.id = c.rubric_id where c.id = criterion_id and b.status = 'draft'));

drop policy if exists own_read on rs.evaluations; drop policy if exists own_insert on rs.evaluations;
create policy own_read on rs.evaluations for select using (sponsor_id = (select rs.my_sponsor()));
create policy own_insert on rs.evaluations for insert with check (
  sponsor_id = (select rs.my_sponsor())
  and exists (select 1 from rs.requests r where r.id = request_id and r.sponsor_id = evaluations.sponsor_id)
  and exists (select 1 from rs.rubrics b where b.id = rubric_id and b.sponsor_id = evaluations.sponsor_id and b.status = 'approved'));
drop policy if exists own_read on rs.evaluation_ratings; drop policy if exists own_insert on rs.evaluation_ratings;
create policy own_read on rs.evaluation_ratings for select using (exists (select 1 from rs.evaluations e where e.id = evaluation_id));
create policy own_insert on rs.evaluation_ratings for insert with check (exists (select 1 from rs.evaluations e where e.id = evaluation_id));

revoke all on all tables in schema rs from public, rs_app;
revoke execute on all functions in schema rs from public;
grant select on all tables in schema rs to rs_app;

grant update (name, title, org_name) on rs.profiles to rs_app;
grant update (name, title, description, cities, reply_days, visibility, published) on rs.sponsors to rs_app;
grant insert, update, delete on rs.sponsor_rules, rs.sponsor_private, rs.sponsor_products, rs.sponsor_event_types, rs.sponsor_focus, rs.sponsor_benefit_wants to rs_app;
grant insert (group_id, sponsor_id, key, label, qty_unit, phase), update (label, qty_unit, phase, active) on rs.benefits to rs_app;
grant insert (sponsor_id, key, label, type, options, required, sort), update (label, options, required, sort, active) on rs.field_definitions to rs_app;
grant update (plan) on rs.subscriptions to rs_app;

grant insert (sponsor_id, event_type_id, name, date_from, date_to, venue, guests, last_year_guests, audience, age_band, description, currency, org_name, contact_name, contact_role, contact_email) on rs.requests to rs_app;
grant update (event_type_id, name, date_from, date_to, venue, guests, last_year_guests, audience, age_band, description, currency, org_name, contact_name, contact_role, contact_email) on rs.requests to rs_app;
grant delete on rs.requests to rs_app;
grant insert (request_id, name, is_main, position), update (name, is_main, position), delete on rs.request_tiers to rs_app;
grant insert, update, delete on rs.tier_asks, rs.tier_benefits to rs_app;
grant insert (request_id, field_id, value, source), update (value, source, updated_at), delete on rs.request_field_values to rs_app;
grant insert (request_id, body, file_id) on rs.request_messages to rs_app;
grant update (qty_done, proof_file_id) on rs.delivery_items to rs_app;
grant insert (request_id, storage_path, kind, mime, bytes, sha256), update (request_id), delete on rs.files to rs_app;

grant insert (request_id, file_id, sponsor_id, source), update (status, is_valid, reason, missing_keys, finished_at) on rs.ai_analyses to rs_app;
grant insert, update, delete on rs.analysis_fields to rs_app;
grant insert (goals_text), update (goals_text), delete on rs.rubrics to rs_app;
grant insert, update, delete on rs.rubric_criteria, rs.rubric_levels to rs_app;
grant insert (request_id, rubric_id, eligible, rule_results, goal_fit, source) on rs.evaluations to rs_app;
grant insert on rs.evaluation_ratings to rs_app;

grant execute on function rs.uid(), rs.cfg(text), rs.my_role(), rs.my_sponsor(), rs.side_of(uuid, uuid), rs.credit_balance(uuid), rs.can_read_file(text),
  rs.transition_request(uuid, text), rs.submit_offer(uuid, numeric, jsonb), rs.accept_offer(uuid), rs.send_agreement(uuid, jsonb),
  rs.sign_agreement(uuid), rs.submit_report(uuid, text), rs.begin_ai_run(text, text, text),
  rs.finish_ai_run(uuid, int, int, numeric, boolean, text, uuid), rs.approve_rubric(uuid) to rs_app;
