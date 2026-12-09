-- ELIO ROOM Club — gift cards (Hediye Kartı): bearer cards with a balance, not tied to a customer.
-- Life: registered (inactive, worthless) -> activated at sale with an amount -> spent in one or more visits -> empty / expired.
-- Codes may come from the system or from the printer; matching ignores case, spaces and dashes.

alter table app.settings add column gift_valid_months int not null default 12 check (gift_valid_months between 1 and 120);

create table app.gift_cards (
  id            bigserial primary key,
  code          text not null,
  code_key      text not null unique check (code_key ~ '^[A-Z0-9]{4,40}$'),
  batch         text,
  status        text not null default 'inactive' check (status in ('inactive', 'active', 'void')),
  initial_amount numeric(12,2) check (initial_amount > 0),
  balance       numeric(12,2) not null default 0 check (balance >= 0),
  activated_at  timestamptz,
  activated_by  uuid references app.staff(id),
  expires_at    timestamptz,
  created_at    timestamptz not null default now()
);
alter table app.gift_cards enable row level security;

create table app.gift_card_tx (
  id          bigserial primary key,
  card_id     bigint not null references app.gift_cards(id),
  kind        text not null check (kind in ('activate', 'redeem', 'reverse', 'void')),
  amount      numeric(12,2) not null,           -- + adds to balance, - takes from it
  balance_after numeric(12,2) not null,
  staff_id    uuid references app.staff(id),
  op_id       uuid unique,                      -- repeated tap returns the first answer
  reverses    bigint references app.gift_card_tx(id),
  note        text,
  created_at  timestamptz not null default now()
);
create index gift_card_tx_card on app.gift_card_tx(card_id, created_at desc);
create unique index gift_card_tx_reversed_once on app.gift_card_tx(reverses) where reverses is not null;
alter table app.gift_card_tx enable row level security;

create or replace function app.gift_key(p text) returns text
language sql immutable set search_path = '' as $$
  -- '*' is where a US-layout scanner types '-' on a Turkish keyboard; all separators are ignored anyway
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function app.gift_json(g app.gift_cards, p_history boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'code', g.code, 'batch', g.batch,
    'state', case when g.status = 'void' then 'void' when g.status = 'inactive' then 'inactive'
                  when g.expires_at < now() then 'expired' when g.balance = 0 then 'empty' else 'active' end,
    'initial_amount', g.initial_amount, 'balance', g.balance,
    'activated_at', g.activated_at, 'expires_at', g.expires_at,
    'activated_by', (select s.full_name from app.staff s where s.id = g.activated_by))
  || case when p_history then jsonb_build_object('history', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'amount', t.amount, 'balance_after', t.balance_after, 'at', t.created_at, 'note', t.note,
        'staff', (select s.full_name from app.staff s where s.id = t.staff_id),
        'reversed', exists (select 1 from app.gift_card_tx r where r.reverses = t.id)) order by t.created_at desc, t.id desc)
      from app.gift_card_tx t where t.card_id = g.id), '[]')) else '{}'::jsonb end
$$;

-- Reception: look a card up by its code (scan or typed)
create or replace function public.staff_gift_lookup(p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g app.gift_cards;
begin
  perform app.require_staff();
  select * into g from app.gift_cards where code_key = app.gift_key(p_code);
  if not found then return null; end if;
  return app.gift_json(g, true);
end $$;

-- Reception: activate a sold card with its amount
create or replace function public.staff_gift_activate(p_code text, p_amount numeric, p_op_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards; months int;
begin
  st := app.require_staff();
  if exists (select 1 from app.gift_card_tx where op_id = p_op_id) then
    select c.* into g from app.gift_cards c join app.gift_card_tx t on t.card_id = c.id where t.op_id = p_op_id;
    return app.gift_json(g, true);
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then raise exception 'AMOUNT_INVALID'; end if;
  select * into g from app.gift_cards where code_key = app.gift_key(p_code) for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.status <> 'inactive' then raise exception 'GIFT_ALREADY_ACTIVE'; end if;
  select gift_valid_months into months from app.settings;
  update app.gift_cards set status = 'active', initial_amount = p_amount, balance = p_amount, activated_at = now(),
    activated_by = st.id, expires_at = now() + make_interval(months => months)
  where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id) values (g.id, 'activate', p_amount, p_amount, st.id, p_op_id);
  perform app.audit('gift.activate', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount));
  return app.gift_json(g, true);
end $$;

-- Reception: spend part or all of the balance
create or replace function public.staff_gift_redeem(p_code text, p_amount numeric, p_op_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards;
begin
  st := app.require_staff();
  if exists (select 1 from app.gift_card_tx where op_id = p_op_id) then
    select c.* into g from app.gift_cards c join app.gift_card_tx t on t.card_id = c.id where t.op_id = p_op_id;
    return app.gift_json(g, true);
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_INVALID'; end if;
  select * into g from app.gift_cards where code_key = app.gift_key(p_code) for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.status = 'inactive' then raise exception 'GIFT_NOT_ACTIVE'; end if;
  if g.status = 'void' then raise exception 'GIFT_VOID'; end if;
  if g.expires_at < now() then raise exception 'GIFT_EXPIRED'; end if;
  if p_amount > g.balance then raise exception 'GIFT_INSUFFICIENT'; end if;
  update app.gift_cards set balance = balance - p_amount where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id, note)
  values (g.id, 'redeem', -p_amount, g.balance, st.id, p_op_id, nullif(btrim(p_note), ''));
  perform app.audit('gift.redeem', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount));
  return app.gift_json(g, true);
end $$;

-- Admin: undo a wrong spend (gives the amount back), or undo an activation that has not been spent
create or replace function public.admin_gift_reverse(p_tx bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; t app.gift_card_tx; g app.gift_cards;
begin
  st := app.require_staff('admin');
  select * into t from app.gift_card_tx where id = p_tx;
  if not found or t.kind not in ('redeem', 'activate') then raise exception 'GIFT_TX_NOT_FOUND'; end if;
  if exists (select 1 from app.gift_card_tx where reverses = t.id) then raise exception 'ALREADY_REVERSED'; end if;
  select * into g from app.gift_cards where id = t.card_id for update;
  if t.kind = 'activate' then
    if exists (select 1 from app.gift_card_tx x where x.card_id = g.id and x.kind = 'redeem'
               and not exists (select 1 from app.gift_card_tx r where r.reverses = x.id)) then raise exception 'GIFT_IN_USE'; end if;
    update app.gift_cards set status = 'inactive', initial_amount = null, balance = 0, activated_at = null, activated_by = null, expires_at = null
    where id = g.id returning * into g;
  else
    update app.gift_cards set balance = balance - t.amount where id = g.id returning * into g;
  end if;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, reverses) values (g.id, 'reverse', -t.amount, g.balance, st.id, t.id);
  perform app.audit('gift.reverse', null, g.id::text, jsonb_build_object('code', g.code, 'tx', t.id));
  return app.gift_json(g, true);
end $$;

-- Admin: register codes (from the printer's list, or scanned one by one). Existing codes are skipped.
create or replace function public.admin_gift_register(p_codes text[], p_batch text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare added int; bad int;
begin
  perform app.require_staff('admin');
  if coalesce(array_length(p_codes, 1), 0) > 5000 then raise exception 'COUNT_INVALID'; end if;
  select count(*) into bad from unnest(p_codes) c where app.gift_key(c) !~ '^[A-Z0-9]{4,40}$';
  with ins as (
    insert into app.gift_cards(code, code_key, batch)
    select distinct on (app.gift_key(c)) btrim(c), app.gift_key(c), nullif(btrim(p_batch), '')
    from unnest(p_codes) c where app.gift_key(c) ~ '^[A-Z0-9]{4,40}$'
    on conflict (code_key) do nothing returning 1)
  select count(*) into added from ins;
  perform app.audit('gift.register', null, null, jsonb_build_object('added', added, 'batch', p_batch));
  return jsonb_build_object('added', added, 'skipped', coalesce(array_length(p_codes, 1), 0) - added - bad, 'invalid', bad);
end $$;

-- Admin: make new random codes in the system (for printing, or for testing)
create or replace function public.admin_gift_generate(p_count int, p_batch text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare codes text[] := '{}'; c text;
begin
  perform app.require_staff('admin');
  if p_count is null or p_count < 1 or p_count > 2000 then raise exception 'COUNT_INVALID'; end if;
  while coalesce(array_length(codes, 1), 0) < p_count loop
    c := 'EGC-' || app.rand_code(4) || '-' || app.rand_code(4);
    if not exists (select 1 from app.gift_cards where code_key = app.gift_key(c)) and not (c = any(codes)) then codes := codes || c; end if;
  end loop;
  insert into app.gift_cards(code, code_key, batch) select x, app.gift_key(x), nullif(btrim(p_batch), '') from unnest(codes) x;
  perform app.audit('gift.generate', null, null, jsonb_build_object('count', p_count, 'batch', p_batch));
  return jsonb_build_object('codes', to_jsonb(codes));
end $$;

-- Admin: overview, list and one card's history
create or replace function public.admin_gift_overview(p_filter text default 'all', p_q text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.require_staff('admin') is null then null else jsonb_build_object(
    'totals', (select jsonb_build_object(
        'registered', count(*),
        'inactive', count(*) filter (where status = 'inactive'),
        'active', count(*) filter (where status = 'active' and balance > 0 and expires_at >= now()),
        'sold_amount', coalesce(sum(initial_amount) filter (where status <> 'inactive'), 0),
        'outstanding', coalesce(sum(balance) filter (where status = 'active' and expires_at >= now()), 0),
        'expired_amount', coalesce(sum(balance) filter (where status = 'active' and expires_at < now()), 0),
        'expiring_soon', count(*) filter (where status = 'active' and balance > 0 and expires_at between now() and now() + interval '30 days'))
      from app.gift_cards),
    'spent', (select coalesce(-sum(t.amount), 0) from app.gift_card_tx t where t.kind = 'redeem'
                and not exists (select 1 from app.gift_card_tx r where r.reverses = t.id)),
    'valid_months', (select gift_valid_months from app.settings),
    'cards', coalesce((select jsonb_agg(app.gift_json(g) order by g.activated_at desc nulls last, g.id desc) from (
        select * from app.gift_cards g
        where (p_q is null or btrim(p_q) = '' or g.code_key like '%' || app.gift_key(p_q) || '%')
          and case p_filter when 'inactive' then g.status = 'inactive'
                            when 'active' then g.status = 'active' and g.balance > 0 and g.expires_at >= now()
                            when 'empty' then g.status = 'active' and g.balance = 0
                            when 'expired' then g.status = 'active' and g.expires_at < now()
                            else true end
        order by g.activated_at desc nulls last, g.id desc limit 300) g), '[]')) end
$$;

create or replace function public.admin_gift_set_validity(p_months int) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  if p_months is null or p_months < 1 or p_months > 120 then raise exception 'VALUE_INVALID'; end if;
  update app.settings set gift_valid_months = p_months;
  perform app.audit('gift.validity', null, null, jsonb_build_object('months', p_months));
  return jsonb_build_object('valid_months', p_months);
end $$;

revoke all on function app.gift_key(text), app.gift_json(app.gift_cards, boolean) from public;
revoke all on function public.staff_gift_lookup(text), public.staff_gift_activate(text, numeric, uuid), public.staff_gift_redeem(text, numeric, uuid, text),
  public.admin_gift_reverse(bigint), public.admin_gift_register(text[], text), public.admin_gift_generate(int, text),
  public.admin_gift_overview(text, text), public.admin_gift_set_validity(int) from public, anon;
grant execute on function public.staff_gift_lookup(text), public.staff_gift_activate(text, numeric, uuid), public.staff_gift_redeem(text, numeric, uuid, text),
  public.admin_gift_reverse(bigint), public.admin_gift_register(text[], text), public.admin_gift_generate(int, text),
  public.admin_gift_overview(text, text), public.admin_gift_set_validity(int) to authenticated;
