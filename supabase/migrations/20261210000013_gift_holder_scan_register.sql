-- ELIO ROOM Club — gift cards: who the card was given to, and registering a printed card on its first scan.

alter table app.gift_cards add column holder_name text check (length(holder_name) <= 80);
create index gift_cards_holder on app.gift_cards (lower(holder_name)) where holder_name is not null;

-- A code that already belongs to the club (member card, app QR, member no) can never become a gift card
create or replace function app.gift_code_taken(p_key text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from app.cards c where app.gift_key(c.code) = p_key)
      or exists (select 1 from app.qr_tokens q where app.gift_key(q.token) = p_key)
      or exists (select 1 from app.customers m where upper(m.member_id) = p_key)
$$;

create or replace function app.gift_json(g app.gift_cards, p_history boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'code', g.code, 'batch', g.batch, 'holder_name', g.holder_name,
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

-- Reception: sell a card — activates it with an amount and the name of the person it is given to.
-- p_register: a printed card scanned for the first time is added to the system in the same step.
create or replace function public.staff_gift_sell(p_code text, p_amount numeric, p_op_id uuid, p_holder text default null, p_register boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards; months int; k text := app.gift_key(p_code); h text := nullif(btrim(p_holder), '');
begin
  st := app.require_staff();
  if exists (select 1 from app.gift_card_tx where op_id = p_op_id) then
    select c.* into g from app.gift_cards c join app.gift_card_tx t on t.card_id = c.id where t.op_id = p_op_id;
    return app.gift_json(g, true);
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then raise exception 'AMOUNT_INVALID'; end if;
  if length(h) > 80 then raise exception 'NAME_TOO_LONG'; end if;
  select * into g from app.gift_cards where code_key = k for update;
  if not found then
    if not p_register then raise exception 'GIFT_NOT_FOUND'; end if;
    if k !~ '^[A-Z0-9]{4,40}$' then raise exception 'GIFT_CODE_INVALID'; end if;
    if app.gift_code_taken(k) then raise exception 'GIFT_CODE_TAKEN'; end if;
    insert into app.gift_cards(code, code_key, batch) values (btrim(p_code), k, 'tarama') returning * into g;
    perform app.audit('gift.register', null, g.id::text, jsonb_build_object('code', g.code, 'scan', true));
  end if;
  if g.status <> 'inactive' then raise exception 'GIFT_ALREADY_ACTIVE'; end if;
  select gift_valid_months into months from app.settings;
  update app.gift_cards set status = 'active', initial_amount = p_amount, balance = p_amount, activated_at = now(),
    activated_by = st.id, expires_at = now() + make_interval(months => months), holder_name = h
  where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id, note)
  values (g.id, 'activate', p_amount, p_amount, st.id, p_op_id, h);
  perform app.audit('gift.activate', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount, 'holder', h));
  return app.gift_json(g, true);
end $$;

-- Reception/admin: correct or add the name later
create or replace function public.staff_gift_set_holder(p_code text, p_holder text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g app.gift_cards; h text := nullif(btrim(p_holder), '');
begin
  perform app.require_staff();
  if length(h) > 80 then raise exception 'NAME_TOO_LONG'; end if;
  update app.gift_cards set holder_name = h where code_key = app.gift_key(p_code) and status <> 'inactive' returning * into g;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  perform app.audit('gift.holder', null, g.id::text, jsonb_build_object('code', g.code, 'holder', h));
  return app.gift_json(g, true);
end $$;

-- Undoing an activation also clears the name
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
    update app.gift_cards set status = 'inactive', initial_amount = null, balance = 0, activated_at = null, activated_by = null, expires_at = null, holder_name = null
    where id = g.id returning * into g;
  else
    update app.gift_cards set balance = balance - t.amount where id = g.id returning * into g;
  end if;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, reverses) values (g.id, 'reverse', -t.amount, g.balance, st.id, t.id);
  perform app.audit('gift.reverse', null, g.id::text, jsonb_build_object('code', g.code, 'tx', t.id));
  return app.gift_json(g, true);
end $$;

-- Admin list: search by code or by the name the card was given to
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
        where (p_q is null or btrim(p_q) = ''
               or (app.gift_key(p_q) <> '' and g.code_key like '%' || app.gift_key(p_q) || '%')
               or lower(g.holder_name) like '%' || lower(btrim(p_q)) || '%')
          and case p_filter when 'inactive' then g.status = 'inactive'
                            when 'active' then g.status = 'active' and g.balance > 0 and g.expires_at >= now()
                            when 'empty' then g.status = 'active' and g.balance = 0
                            when 'expired' then g.status = 'active' and g.expires_at < now()
                            else true end
        order by g.activated_at desc nulls last, g.id desc limit 300) g), '[]')) end
$$;

revoke all on function app.gift_code_taken(text) from public;
revoke all on function public.staff_gift_sell(text, numeric, uuid, text, boolean), public.staff_gift_set_holder(text, text) from public, anon;
grant execute on function public.staff_gift_sell(text, numeric, uuid, text, boolean), public.staff_gift_set_holder(text, text) to authenticated;
