-- ELIO ROOM Club — gift cards have no expiry (the printed card has none). Applied as gift_no_expiry_flag.
alter table app.settings add column gift_expires boolean not null default true;
update app.settings set gift_expires = false;
update app.gift_cards set expires_at = null where status = 'active';

create or replace function public.staff_gift_sell(p_code text, p_amount numeric, p_op_id uuid, p_holder text default null, p_register boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards; months int; expires boolean; k text := app.gift_key(p_code); h text := nullif(btrim(p_holder), '');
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
  select gift_valid_months, gift_expires into months, expires from app.settings;
  update app.gift_cards set status = 'active', initial_amount = p_amount, balance = p_amount, activated_at = now(),
    activated_by = st.id, expires_at = case when expires then now() + make_interval(months => months) end, holder_name = h
  where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id, note)
  values (g.id, 'activate', p_amount, p_amount, st.id, p_op_id, h);
  perform app.audit('gift.activate', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount, 'holder', h));
  return app.gift_json(g, true);
end $$;

-- 0 = süresiz (no expiry); 1..120 = months
create or replace function public.admin_gift_set_validity(p_months int) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  if p_months is null or p_months < 0 or p_months > 120 then raise exception 'VALUE_INVALID'; end if;
  if p_months = 0 then update app.settings set gift_expires = false;
  else update app.settings set gift_expires = true, gift_valid_months = p_months; end if;
  perform app.audit('gift.validity', null, null, jsonb_build_object('months', p_months));
  return jsonb_build_object('valid_months', p_months);
end $$;

create or replace function public.admin_gift_overview(p_filter text default 'all', p_q text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.require_staff('admin') is null then null else jsonb_build_object(
    'totals', (select jsonb_build_object(
        'registered', count(*),
        'inactive', count(*) filter (where status = 'inactive'),
        'active', count(*) filter (where status = 'active' and balance > 0 and coalesce(expires_at >= now(), true)),
        'sold_amount', coalesce(sum(initial_amount) filter (where status <> 'inactive'), 0),
        'outstanding', coalesce(sum(balance) filter (where status = 'active' and coalesce(expires_at >= now(), true)), 0),
        'expired_amount', coalesce(sum(balance) filter (where status = 'active' and expires_at < now()), 0),
        'expiring_soon', count(*) filter (where status = 'active' and balance > 0 and expires_at between now() and now() + interval '30 days'))
      from app.gift_cards),
    'spent', (select coalesce(-sum(t.amount), 0) from app.gift_card_tx t where t.kind = 'redeem'
                and not exists (select 1 from app.gift_card_tx r where r.reverses = t.id)),
    'valid_months', (select case when gift_expires then gift_valid_months else 0 end from app.settings),
    'cards', coalesce((select jsonb_agg(app.gift_json(g) order by g.activated_at desc nulls last, g.id desc) from (
        select * from app.gift_cards g
        where (p_q is null or btrim(p_q) = ''
               or (app.gift_key(p_q) <> '' and g.code_key like '%' || app.gift_key(p_q) || '%')
               or lower(g.holder_name) like '%' || lower(btrim(p_q)) || '%')
          and case p_filter when 'inactive' then g.status = 'inactive'
                            when 'active' then g.status = 'active' and g.balance > 0 and coalesce(g.expires_at >= now(), true)
                            when 'empty' then g.status = 'active' and g.balance = 0
                            when 'expired' then g.status = 'active' and g.expires_at < now()
                            else true end
        order by g.activated_at desc nulls last, g.id desc limit 300) g), '[]')) end
$$;

