-- ELIO ROOM Club — public API (PostgREST RPC: POST /rest/v1/rpc/<name>)
-- Same contract for the web app today and native iOS/Android apps later.
-- Errors are raised as short codes (e.g. NOT_STAFF, INSUFFICIENT_CREDIT) that clients translate.

-- =============================================================== public (no login)
create or replace function public.club_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
      'key', g.key, 'name_tr', g.name_tr, 'name_en', g.name_en,
      'categories', coalesce((select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name_tr', c.name_tr, 'name_en', c.name_en,
          'services', coalesce((select jsonb_agg(jsonb_build_object(
              'id', s.id, 'name_tr', s.name_tr, 'name_en', s.name_en, 'note_tr', s.note_tr, 'note_en', s.note_en,
              'price', s.price, 'price_max', s.price_max, 'old_price', s.old_price) order by s.sort, s.id)
            from app.services s where s.category_id = c.id and s.active), '[]')) order by c.sort, c.id)
        from app.service_categories c where c.group_id = g.id and c.active), '[]')) order by g.sort)
      from app.service_groups g), '[]'),
    'tiers', (select coalesce(jsonb_agg(app.tier_json(t) order by t.min_spend), '[]') from app.tiers t where t.active),
    'salon', (select jsonb_build_object('name', salon_name, 'whatsapp', whatsapp_phone, 'window_months', window_months) from app.settings))
$$;

-- =============================================================== customer
-- Home screen in one call. status: 'ready' | 'needs_profile' (new phone) | 'needs_consent' (imported, first login)
create or replace function public.my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := app.auth_phone(); c app.customers;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into c from app.customers where auth_user_id = auth.uid();
  if not found and ph is not null then
    -- phone was verified by OTP, so this person owns the profile with that number
    update app.customers set auth_user_id = auth.uid() where phone = ph and auth_user_id is null returning * into c;
    if found then perform app.audit('customer.claimed', c.id, null, null); end if;
  end if;
  if c.id is null then return jsonb_build_object('status', 'needs_profile', 'phone', ph); end if;
  if c.status <> 'active' then raise exception 'ACCOUNT_BLOCKED' using errcode = '42501'; end if;
  return jsonb_build_object(
    'status', case when c.kvkk_accepted_at is null then 'needs_consent' else 'ready' end,
    'profile', app.customer_summary(c),
    'membership', app.membership(c.id),
    'credit', app.credit_balance(c.id),
    'qr', app.ensure_qr(c.id),
    'gifts', app.customer_gifts(c.id),
    'appointments', app.customer_appointments(c.id, 10),
    'visits', app.customer_visits(c.id, 30),
    'referral_code', c.member_id);
end $$;

create or replace function public.complete_registration(p_full_name text, p_birthday date, p_kvkk boolean, p_marketing boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ph text := app.auth_phone(); c app.customers;
begin
  if auth.uid() is null or ph is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if not coalesce(p_kvkk, false) then raise exception 'KVKK_REQUIRED'; end if;
  if p_birthday is not null and (p_birthday > app.today_tr() or p_birthday < date '1900-01-01') then raise exception 'BIRTHDAY_INVALID'; end if;
  select * into c from app.customers where auth_user_id = auth.uid() or (phone = ph and auth_user_id is null) limit 1;
  if not found then
    if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
    c := app.new_customer(p_full_name, ph, 'app', p_birthday);
  end if;
  update app.customers set auth_user_id = auth.uid(), kvkk_accepted_at = coalesce(kvkk_accepted_at, now()),
         marketing_sms = coalesce(p_marketing, false), marketing_changed_at = now(),
         birthday = coalesce(birthday, p_birthday)
   where id = c.id;
  perform app.audit('customer.registered', c.id, null, jsonb_build_object('marketing', coalesce(p_marketing, false)));
  return public.my_account();
end $$;

create or replace function public.update_my_preferences(p_locale text default null, p_marketing boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select id into cid from app.customers where auth_user_id = auth.uid();
  if cid is null then raise exception 'NOT_A_MEMBER' using errcode = '42501'; end if;
  update app.customers set
    locale = coalesce(case when p_locale in ('tr','en') then p_locale end, locale),
    marketing_sms = coalesce(p_marketing, marketing_sms),
    marketing_changed_at = case when p_marketing is not null and p_marketing <> marketing_sms then now() else marketing_changed_at end
  where id = cid;
  if p_marketing is not null then perform app.audit('customer.marketing', cid, null, jsonb_build_object('value', p_marketing)); end if;
  return jsonb_build_object('ok', true);
end $$;

-- =============================================================== staff
create or replace function public.staff_whoami() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.staff; ph text := app.auth_phone();
begin
  if auth.uid() is null then return null; end if;
  select * into s from app.staff where auth_user_id = auth.uid();
  if not found and ph is not null then
    update app.staff set auth_user_id = auth.uid() where phone = ph and auth_user_id is null returning * into s;
  end if;
  if s.id is null or not s.active then return null; end if;
  return jsonb_build_object('id', s.id, 'full_name', s.full_name, 'role', s.role);
end $$;

create or replace function public.staff_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := btrim(coalesce(p_q, '')); up text := upper(btrim(coalesce(p_q, ''))); dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
        ids uuid[]; card app.cards;
begin
  perform app.require_staff();
  if length(q) < 2 then return jsonb_build_object('results', '[]'::jsonb, 'card', null); end if;
  -- exact scans first
  select array_agg(customer_id) into ids from app.qr_tokens where token = up and active;
  if ids is null then
    select * into card from app.cards where code = up;
    if found and card.status = 'assigned' then ids := array[card.customer_id]; end if;
  end if;
  if ids is null and up ~ '^ER\d{6,}$' then select array_agg(id) into ids from app.customers where member_id = up; end if;
  if ids is null and q ~ '^\d{6,}$' and length(q) <= 7 then select array_agg(id) into ids from app.customers where member_no::text = q; end if;
  if ids is null and length(dig) >= 4 and dig = regexp_replace(q, '[\s\-\(\)\+]', '', 'g') then
    select array_agg(id) into ids from (select id from app.customers where phone like '%' || dig order by full_name limit 20) x;
  end if;
  if ids is null and dig = '' then
    select array_agg(id) into ids from (select id from app.customers where app.fold(full_name) like '%' || app.fold(q) || '%' order by full_name limit 20) x;
  end if;
  return jsonb_build_object(
    'card', case when card.id is not null and card.status <> 'assigned' then jsonb_build_object('code', card.code, 'status', card.status) end,
    'results', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'full_name', c.full_name, 'member_id', c.member_id, 'phone_last4', right(c.phone, 4),
        'tier', app.membership(c.id)->'tier'->>'key', 'tier_name', app.membership(c.id)->'tier'->>'name_tr') order by c.full_name)
      from app.customers c where c.id = any(ids)), '[]'));
end $$;

create or replace function public.staff_customer(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c app.customers; bd date; today date := app.today_tr();
begin
  perform app.require_staff();
  select * into c from app.customers where id = p_customer;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  if c.birthday is not null then
    bd := make_date(extract(year from today)::int, extract(month from c.birthday)::int,
                    least(extract(day from c.birthday)::int, case when extract(month from c.birthday) = 2 then 28 else 31 end));
    if bd < today - 3 then bd := (bd + interval '1 year')::date; end if;
  end if;
  return jsonb_build_object(
    'profile', app.customer_summary(c) || jsonb_build_object('source', c.source, 'has_app', c.auth_user_id is not null, 'notes', c.notes),
    'membership', app.membership(c.id),
    'credit', app.credit_balance(c.id),
    'gifts', app.customer_gifts(c.id),
    'appointments', app.customer_appointments(c.id, 5),
    'last_visit', (select max(paid_on) from app.payments where customer_id = c.id and voided_at is null),
    'birthday_soon', bd is not null and bd between today - 3 and today + 14,
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'assigned_at', assigned_at) order by assigned_at desc), '[]')
              from app.cards where customer_id = c.id and status = 'assigned'),
    'ledger', (select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]') from (
                 select jsonb_build_object('id', l.id, 'amount', l.amount, 'kind', l.kind, 'paid_amount', l.paid_amount, 'note', l.note,
                   'created_at', l.created_at, 'reversed', exists(select 1 from app.credit_ledger r where r.reverses_id = l.id)) x
                 from app.credit_ledger l where l.customer_id = c.id order by l.created_at desc limit 10) z));
end $$;

create or replace function public.staff_create_customer(p_full_name text, p_phone text, p_birthday date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := app.norm_phone(p_phone); c app.customers;
begin
  perform app.require_staff();
  if ph is null then raise exception 'PHONE_INVALID'; end if;
  select * into c from app.customers where phone = ph;
  if found then return jsonb_build_object('created', false, 'id', c.id); end if;
  if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
  c := app.new_customer(p_full_name, ph, 'reception', p_birthday);
  perform app.audit('customer.created', c.id, null, jsonb_build_object('by', 'reception'));
  return jsonb_build_object('created', true, 'id', c.id);
end $$;

create or replace function public.staff_credit_use(p_customer uuid, p_amount numeric, p_op_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bal numeric; eid uuid;
begin
  perform app.require_staff();
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_INVALID'; end if;
  select id into eid from app.credit_ledger where op_id = p_op_id;           -- repeated tap: same answer
  if eid is not null then return jsonb_build_object('entry_id', eid, 'balance', app.credit_balance(p_customer), 'repeated', true); end if;
  perform 1 from app.customers where id = p_customer for update;              -- serialise per customer
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  bal := app.credit_balance(p_customer);
  if p_amount > bal then raise exception 'INSUFFICIENT_CREDIT'; end if;
  insert into app.credit_ledger(customer_id, amount, kind, note, op_id, created_by)
  values (p_customer, -p_amount, 'use', nullif(btrim(p_note), ''), p_op_id, auth.uid()) returning id into eid;
  perform app.audit('credit.use', p_customer, eid::text, jsonb_build_object('amount', p_amount));
  return jsonb_build_object('entry_id', eid, 'balance', bal - p_amount);
end $$;

create or replace function public.staff_credit_load(p_customer uuid, p_credit numeric, p_paid numeric, p_op_id uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare eid uuid;
begin
  perform app.require_staff();
  if p_credit is null or p_credit <= 0 or p_credit > 1000000 then raise exception 'AMOUNT_INVALID'; end if;
  if p_paid is not null and (p_paid < 0 or p_paid > p_credit) then raise exception 'PAID_INVALID'; end if;
  select id into eid from app.credit_ledger where op_id = p_op_id;
  if eid is not null then return jsonb_build_object('entry_id', eid, 'balance', app.credit_balance(p_customer), 'repeated', true); end if;
  perform 1 from app.customers where id = p_customer for update;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  insert into app.credit_ledger(customer_id, amount, kind, paid_amount, note, op_id, created_by)
  values (p_customer, p_credit, 'load', p_paid, nullif(btrim(p_note), ''), p_op_id, auth.uid()) returning id into eid;
  perform app.audit('credit.load', p_customer, eid::text, jsonb_build_object('credit', p_credit, 'paid', p_paid));
  return jsonb_build_object('entry_id', eid, 'balance', app.credit_balance(p_customer));
end $$;

-- Undo: reception may reverse its own entry within 24 h; admin/owner any entry
create or replace function public.staff_credit_reverse(p_entry uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.staff := app.require_staff(); e app.credit_ledger; bal numeric; rid uuid;
begin
  select * into e from app.credit_ledger where id = p_entry;
  if not found or e.kind = 'reversal' then raise exception 'ENTRY_NOT_FOUND'; end if;
  if exists (select 1 from app.credit_ledger where reverses_id = e.id) then raise exception 'ALREADY_REVERSED'; end if;
  if s.role = 'reception' and (e.created_by is distinct from auth.uid() or e.created_at < now() - interval '24 hours') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from app.customers where id = e.customer_id for update;
  bal := app.credit_balance(e.customer_id);
  if bal - e.amount < 0 then raise exception 'INSUFFICIENT_CREDIT'; end if;  -- cannot undo a load that was already spent
  insert into app.credit_ledger(customer_id, amount, kind, note, reverses_id, created_by)
  values (e.customer_id, -e.amount, 'reversal', 'undo', e.id, auth.uid()) returning id into rid;
  perform app.audit('credit.reverse', e.customer_id, e.id::text, null);
  return jsonb_build_object('entry_id', rid, 'balance', bal - e.amount);
end $$;

create or replace function public.staff_gift_use(p_gift uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g app.gifts;
begin
  perform app.require_staff();
  update app.gifts set status = 'used', used_at = now(), used_by = auth.uid()
   where id = p_gift and status = 'available' and (expires_on is null or expires_on >= app.today_tr())
   returning * into g;
  if not found then raise exception 'GIFT_NOT_AVAILABLE'; end if;
  perform app.audit('gift.use', g.customer_id, g.id::text, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.staff_gift_undo(p_gift uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g app.gifts;
begin
  perform app.require_staff();
  update app.gifts set status = 'available', used_at = null, used_by = null
   where id = p_gift and status = 'used' and used_at > now() - interval '24 hours' returning * into g;
  if not found then raise exception 'GIFT_NOT_UNDOABLE'; end if;
  perform app.audit('gift.undo', g.customer_id, g.id::text, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.staff_card_assign(p_customer uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k app.cards;
begin
  perform app.require_staff();
  select * into k from app.cards where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  if k.status = 'assigned' then raise exception 'CARD_IN_USE'; end if;
  if k.status = 'revoked' then raise exception 'CARD_REVOKED'; end if;
  -- one physical card per member: retire the previous one
  update app.cards set status = 'revoked', revoked_at = now() where customer_id = p_customer and status = 'assigned';
  update app.cards set status = 'assigned', customer_id = p_customer, assigned_at = now() where id = k.id;
  perform app.audit('card.assign', p_customer, k.code, null);
  return jsonb_build_object('ok', true, 'code', k.code);
end $$;

create or replace function public.staff_card_revoke(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k app.cards;
begin
  perform app.require_staff();
  update app.cards set status = 'revoked', revoked_at = now() where code = upper(btrim(p_code)) and status = 'assigned' returning * into k;
  if not found then raise exception 'CARD_NOT_FOUND'; end if;
  perform app.audit('card.revoke', k.customer_id, k.code, null);
  return jsonb_build_object('ok', true);
end $$;
