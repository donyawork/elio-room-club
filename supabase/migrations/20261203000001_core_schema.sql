-- ELIO ROOM Club — core schema
-- Principle: clients never write tables directly. Every read/write goes through
-- SECURITY DEFINER functions exposed as RPCs in schema "public" (see ..._api.sql).
-- Tables live in schema "app", which the API does not expose; RLS is on as a second lock.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;   -- private helpers, not exposed
revoke all on schema app from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function app.now_tr() returns timestamptz language sql stable as $$ select now() $$;
create or replace function app.today_tr() returns date language sql stable
  as $$ select (now() at time zone 'Europe/Istanbul')::date $$;

-- Turkish-aware folding for search: lower-case and strip diacritics
create or replace function app.fold(t text) returns text language sql immutable as $$
  select lower(translate(coalesce(t,''), 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuoocciaaiiuu'))
$$;

-- Normalise a Turkish mobile number to E.164 (+905XXXXXXXXX); null if invalid
create or replace function app.norm_phone(p text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p,''), '\D', '', 'g');
begin
  if d like '0090%' then d := substr(d, 5); end if;
  if length(d) = 12 and d like '90%' then d := substr(d, 3); end if;
  if length(d) = 11 and d like '0%' then d := substr(d, 2); end if;
  if length(d) = 10 and d like '5%' then return '+90' || d; end if;
  -- other international numbers already in E.164
  if p ~ '^\+[1-9][0-9]{7,14}$' then return p; end if;
  return null;
end $$;

-- Random code from an unambiguous alphabet (no 0/O/1/I)
create or replace function app.rand_code(n int) returns text language plpgsql volatile as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(n); r text := ''; i int;
begin
  for i in 0..n-1 loop r := r || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop;
  return r;
end $$;

-- ---------------------------------------------------------------- settings
create table app.settings (
  id               int primary key default 1 check (id = 1),
  window_months    int  not null default 12 check (window_months between 1 and 36),
  salon_name       text not null default 'ELIO ROOM',
  whatsapp_phone   text,                       -- E.164, used for the booking button
  near_upgrade_try numeric(12,2) not null default 6000,
  idle_days        int  not null default 60,
  updated_at       timestamptz not null default now()
);

create table app.tiers (
  id               serial primary key,
  key              text unique not null check (key ~ '^[A-Z_]+$'),
  name_tr          text not null,
  name_en          text not null,
  min_spend        numeric(12,2) not null check (min_spend >= 0),
  discount_percent numeric(5,2)  not null default 0 check (discount_percent between 0 and 100),
  benefit_tr       text not null default '',
  benefit_en       text not null default '',
  sort             int  not null default 0,
  active           boolean not null default true
);

-- ---------------------------------------------------------------- catalogue
create table app.service_groups (
  id      serial primary key,
  key     text unique not null,
  name_tr text not null,
  name_en text not null,
  sort    int not null default 0
);
create table app.service_categories (
  id       serial primary key,
  group_id int not null references app.service_groups(id),
  name_tr  text not null,
  name_en  text not null,
  sort     int not null default 0,
  active   boolean not null default true
);
create table app.services (
  id          serial primary key,
  category_id int not null references app.service_categories(id),
  name_tr     text not null,
  name_en     text not null,
  note_tr     text,
  note_en     text,
  price       numeric(12,2) not null check (price >= 0),
  price_max   numeric(12,2) check (price_max is null or price_max >= price),
  old_price   numeric(12,2) check (old_price is null or old_price > price),
  sort        int not null default 0,
  active      boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- people
create sequence app.member_no_seq start 100001;

create table app.customers (
  id                    uuid primary key default gen_random_uuid(),
  member_no             bigint unique not null default nextval('app.member_no_seq'),
  member_id             text generated always as ('ER' || member_no::text) stored,
  auth_user_id          uuid unique references auth.users(id) on delete set null,
  full_name             text not null check (length(btrim(full_name)) >= 2),
  phone                 text unique not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  birthday              date,
  locale                text not null default 'tr' check (locale in ('tr','en')),
  status                text not null default 'active' check (status in ('active','blocked')),
  kvkk_accepted_at      timestamptz,
  marketing_sms         boolean not null default false,
  marketing_changed_at  timestamptz,
  source                text not null default 'app' check (source in ('app','reception','import')),
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index customers_name_fold_idx on app.customers (app.fold(full_name));

create table app.staff (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique references auth.users(id) on delete set null,
  full_name     text not null,
  phone         text unique not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  role          text not null check (role in ('owner','admin','reception')),
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- identification
-- Physical cards: printed in batches before they belong to anyone
create table app.cards (
  id           uuid primary key default gen_random_uuid(),
  code         text unique not null,                 -- printed as QR, e.g. ERC-7KQ2M9XP
  batch        int  not null,
  status       text not null default 'stock' check (status in ('stock','assigned','revoked')),
  customer_id  uuid references app.customers(id),
  assigned_at  timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  check ((status = 'stock') = (customer_id is null))
);
create index cards_customer_idx on app.cards (customer_id);

-- Digital QR token shown in the app (one active per customer, rotatable)
create table app.qr_tokens (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references app.customers(id),
  token       text unique not null,                  -- e.g. ERQ-9F3KZP2M7Q
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
create unique index qr_one_active on app.qr_tokens (customer_id) where active;

-- ---------------------------------------------------------------- DrKlinik data
create table app.imports (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('payments','appointments','customers')),
  filename    text,
  totals      jsonb not null default '{}',
  created_by  uuid,
  created_at  timestamptz not null default now(),
  undone_at   timestamptz
);

-- Payments come from DrKlinik invoices (adisyon). customer_id may be null until that
-- phone number joins the club; the row is linked automatically when it does.
create table app.payments (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid references app.customers(id),
  phone        text not null,
  paid_on      date not null,
  service_name text not null default '',
  amount       numeric(12,2) not null check (amount > 0),
  import_id    uuid references app.imports(id),
  dedupe_key   text unique not null,
  voided_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index payments_customer_idx on app.payments (customer_id, paid_on) where voided_at is null;
create index payments_phone_idx on app.payments (phone) where customer_id is null;

create table app.appointments (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid references app.customers(id),
  phone        text not null,
  starts_at    timestamptz not null,
  service_name text not null default '',
  staff_name   text,
  status       text not null default 'booked' check (status in ('booked','cancelled','done','no_show')),
  import_id    uuid references app.imports(id),
  dedupe_key   text unique not null,
  voided_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index appts_customer_idx on app.appointments (customer_id, starts_at) where voided_at is null;
create index appts_phone_idx on app.appointments (phone) where customer_id is null;

-- ---------------------------------------------------------------- credit & gifts
-- Append-only ledger. Balance = sum(amount). Undo = a reversing row, never a delete.
create table app.credit_ledger (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references app.customers(id),
  amount       numeric(12,2) not null check (amount <> 0),
  kind         text not null check (kind in ('load','use','adjust','reversal')),
  paid_amount  numeric(12,2),                      -- what the customer paid for a load
  note         text,
  op_id        uuid unique,                        -- client idempotency key (double-tap safe)
  reverses_id  uuid unique references app.credit_ledger(id),
  created_by   uuid,
  created_at   timestamptz not null default now()
);
create index credit_customer_idx on app.credit_ledger (customer_id);

create table app.gifts (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references app.customers(id),
  kind         text not null default 'manual' check (kind in ('birthday','tier','campaign','referral','manual')),
  title_tr     text not null,
  title_en     text not null,
  expires_on   date,
  status       text not null default 'available' check (status in ('available','used','cancelled')),
  used_at      timestamptz,
  used_by      uuid,
  created_by   uuid,
  created_at   timestamptz not null default now()
);
create index gifts_customer_idx on app.gifts (customer_id) where status = 'available';

-- ---------------------------------------------------------------- audit
create table app.audit_log (
  id           bigserial primary key,
  actor_auth   uuid,
  actor_staff  uuid,
  action       text not null,
  customer_id  uuid,
  entity_id    text,
  data         jsonb,
  created_at   timestamptz not null default now()
);
create index audit_customer_idx on app.audit_log (customer_id, created_at desc);

-- Lock everything down: no direct table access for API roles
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
  end loop;
end $$;
revoke all on all tables in schema app from public, anon, authenticated;
revoke all on all sequences in schema app from public, anon, authenticated;
revoke all on all functions in schema app from public, anon, authenticated;

-- touch updated_at
create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger customers_touch before update on app.customers for each row execute function app.touch();
create trigger services_touch  before update on app.services  for each row execute function app.touch();
