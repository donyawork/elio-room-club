-- ELIO ROOM Club — business logic (private helpers in "app")

create or replace function app.auth_phone() returns text
language sql stable security definer set search_path = '' as $$
  select app.norm_phone('+' || ltrim(u.phone, '+')) from auth.users u where u.id = auth.uid() and u.phone is not null and u.phone <> ''
$$;

create or replace function app.audit(p_action text, p_customer uuid, p_entity text, p_data jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into app.audit_log(actor_auth, actor_staff, action, customer_id, entity_id, data)
  values (auth.uid(), (select s.id from app.staff s where s.auth_user_id = auth.uid()), p_action, p_customer, p_entity, p_data)
$$;

-- Staff guard. Rank: reception 1 < admin 2 < owner 3
create or replace function app.require_staff(p_min text default 'reception')
returns app.staff language plpgsql stable security definer set search_path = '' as $$
declare s app.staff;
begin
  select * into s from app.staff where auth_user_id = auth.uid() and active;
  if not found then raise exception 'NOT_STAFF' using errcode = '42501'; end if;
  if (case s.role when 'owner' then 3 when 'admin' then 2 else 1 end)
     < (case p_min when 'owner' then 3 when 'admin' then 2 else 1 end) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return s;
end $$;

-- Spend inside the rolling window
create or replace function app.spend(p_customer uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount), 0)
  from app.payments p, app.settings st
  where p.customer_id = p_customer and p.voided_at is null
    and p.paid_on > (app.today_tr() - make_interval(months => st.window_months))::date
$$;

create or replace function app.tier_json(t app.tiers) returns jsonb language sql immutable as $$
  select case when t.id is null then null else jsonb_build_object(
    'key', t.key, 'name_tr', t.name_tr, 'name_en', t.name_en, 'min_spend', t.min_spend,
    'discount_percent', t.discount_percent, 'benefit_tr', t.benefit_tr, 'benefit_en', t.benefit_en) end
$$;

-- The single source of truth for membership. Every screen reads this.
create or replace function app.membership(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s numeric := app.spend(p_customer); cur app.tiers; nxt app.tiers; w int;
begin
  select window_months into w from app.settings;
  select * into cur from app.tiers where active and min_spend <= s order by min_spend desc limit 1;
  select * into nxt from app.tiers where active and min_spend > s order by min_spend asc limit 1;
  return jsonb_build_object(
    'spend', s, 'window_months', w,
    'tier', app.tier_json(cur),
    'next', case when nxt.id is null then null else app.tier_json(nxt) || jsonb_build_object('remaining', nxt.min_spend - s) end,
    'tiers', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'name_tr', name_tr, 'name_en', name_en, 'min_spend', min_spend) order by min_spend), '[]')
              from app.tiers where active));
end $$;

create or replace function app.credit_balance(p_customer uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from app.credit_ledger where customer_id = p_customer
$$;

create or replace function app.ensure_qr(p_customer uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  select token into t from app.qr_tokens where customer_id = p_customer and active;
  if t is null then
    loop
      t := 'ERQ-' || app.rand_code(10);
      begin
        insert into app.qr_tokens(customer_id, token) values (p_customer, t);
        exit;
      exception when unique_violation then
        select token into t from app.qr_tokens where customer_id = p_customer and active;
        if t is not null then exit; end if;
      end;
    end loop;
  end if;
  return t;
end $$;

-- Attach DrKlinik rows that arrived before this phone joined
create or replace function app.link_history(p_customer uuid, p_phone text) returns void
language sql security definer set search_path = '' as $$
  update app.payments set customer_id = p_customer where customer_id is null and phone = p_phone;
  update app.appointments set customer_id = p_customer where customer_id is null and phone = p_phone;
$$;

create or replace function app.new_customer(p_name text, p_phone text, p_source text, p_birthday date default null)
returns app.customers language plpgsql security definer set search_path = '' as $$
declare c app.customers;
begin
  insert into app.customers(full_name, phone, source, birthday)
  values (btrim(p_name), p_phone, p_source, p_birthday) returning * into c;
  perform app.link_history(c.id, c.phone);
  perform app.ensure_qr(c.id);
  return c;
end $$;

create or replace function app.customer_summary(c app.customers) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'member_id', c.member_id, 'full_name', c.full_name, 'phone', c.phone,
    'birthday', c.birthday, 'locale', c.locale, 'status', c.status,
    'kvkk_accepted', c.kvkk_accepted_at is not null, 'marketing_sms', c.marketing_sms,
    'member_since', c.created_at)
$$;

create or replace function app.customer_gifts(p_customer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'kind', g.kind, 'title_tr', g.title_tr, 'title_en', g.title_en,
           'expires_on', g.expires_on) order by g.expires_on nulls last), '[]')
  from app.gifts g where g.customer_id = p_customer and g.status = 'available'
    and (g.expires_on is null or g.expires_on >= app.today_tr())
$$;

create or replace function app.customer_appointments(p_customer uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'starts_at'), '[]') from (
    select jsonb_build_object('id', a.id, 'starts_at', a.starts_at, 'service', a.service_name, 'staff', a.staff_name, 'status', a.status) x
    from app.appointments a
    where a.customer_id = p_customer and a.voided_at is null and a.status = 'booked' and a.starts_at >= now() - interval '2 hours'
    order by a.starts_at limit p_limit) s
$$;

create or replace function app.customer_visits(p_customer uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'date' desc), '[]') from (
    select jsonb_build_object('date', p.paid_on, 'service', p.service_name, 'amount', p.amount) x
    from app.payments p where p.customer_id = p_customer and p.voided_at is null
    order by p.paid_on desc, p.created_at desc limit p_limit) s
$$;

revoke all on all functions in schema app from public, anon, authenticated;
