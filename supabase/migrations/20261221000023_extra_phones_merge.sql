-- Extra phone numbers per customer, and merging two records of the same person.
-- DrKlinik rows and sign-ups match a customer by the main phone OR any extra phone.
-- Merge: reception moves an app-made record (e.g. signed up with a new number) into the person's
-- salon record. Everything moves; the emptied record is removed; its phone becomes an extra phone.

create table if not exists app.customer_phones (
  phone       text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  customer_id uuid not null references app.customers(id),
  added_by    uuid,
  created_at  timestamptz not null default now()
);
create index if not exists customer_phones_customer_idx on app.customer_phones (customer_id);
alter table app.customer_phones enable row level security;
revoke all on app.customer_phones from public, anon, authenticated;

create or replace function app.customer_by_phone(p_phone text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select id from app.customers where phone = p_phone),
                  (select customer_id from app.customer_phones where phone = p_phone))
$$;

-- reception adds a number the person also uses; payments already waiting under it are linked
create or replace function public.staff_phone_add(p_customer uuid, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff := app.require_staff(); ph text := app.norm_phone(p_phone); other uuid;
begin
  if ph is null then raise exception 'PHONE_INVALID'; end if;
  if not exists (select 1 from app.customers where id = p_customer) then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  other := app.customer_by_phone(ph);
  if other = p_customer then return jsonb_build_object('ok', true); end if;
  if other is not null then raise exception 'PHONE_IN_USE'; end if;
  insert into app.customer_phones(phone, customer_id, added_by) values (ph, p_customer, st.id);
  update app.payments set customer_id = p_customer where customer_id is null and phone = ph;
  update app.appointments set customer_id = p_customer where customer_id is null and phone = ph;
  perform app.audit('customer.phone_added', p_customer, null, jsonb_build_object('phone', ph));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.staff_phone_remove(p_customer uuid, p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff := app.require_staff();
begin
  delete from app.customer_phones where customer_id = p_customer and phone = p_phone;
  if not found then raise exception 'PHONE_INVALID'; end if;
  perform app.audit('customer.phone_removed', p_customer, null, jsonb_build_object('phone', p_phone, 'by', st.id));
  return jsonb_build_object('ok', true);
end $$;

-- Moves record p_from into p_into and removes p_from. Both cannot have an app account.
create or replace function public.staff_merge(p_from uuid, p_into uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff := app.require_staff(); f app.customers; t app.customers;
begin
  if p_from = p_into then raise exception 'MERGE_SAME'; end if;
  select * into f from app.customers where id = p_from for update;
  select * into t from app.customers where id = p_into for update;
  if f.id is null or t.id is null then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  if f.auth_user_id is not null and t.auth_user_id is not null then raise exception 'MERGE_BOTH_APP'; end if;

  update app.payments     set customer_id = t.id where customer_id = f.id;
  update app.appointments set customer_id = t.id where customer_id = f.id;
  update app.credit_ledger set customer_id = t.id where customer_id = f.id;
  update app.cards        set customer_id = t.id where customer_id = f.id;
  -- automatic gifts are once per period: drop the copy the target already has
  delete from app.gifts g where g.customer_id = f.id and g.period is not null
     and exists (select 1 from app.gifts x where x.customer_id = t.id and x.kind = g.kind and x.period = g.period);
  update app.gifts        set customer_id = t.id where customer_id = f.id;
  update app.customers    set referred_by = t.id where referred_by = f.id and id <> t.id;
  delete from app.qr_tokens where customer_id = f.id;
  update app.customer_phones set customer_id = t.id where customer_id = f.id;

  -- the app account moves with the person; reception is merging in person, so it is confirmed
  update app.customers set auth_user_id = null where id = f.id;
  update app.customers set
    auth_user_id     = coalesce(t.auth_user_id, f.auth_user_id),
    email            = coalesce(t.email, f.email),
    app_verified_at  = case when coalesce(t.auth_user_id, f.auth_user_id) is null then null else now() end,
    app_verified_by  = case when coalesce(t.auth_user_id, f.auth_user_id) is null then null else st.id end,
    kvkk_accepted_at = coalesce(t.kvkk_accepted_at, f.kvkk_accepted_at),
    marketing_sms    = case when t.kvkk_accepted_at is null and f.kvkk_accepted_at is not null then f.marketing_sms else t.marketing_sms end,
    birthday         = coalesce(t.birthday, f.birthday),
    referred_by      = coalesce(t.referred_by, case when f.referred_by = t.id then null else f.referred_by end),
    manual_tier      = coalesce(t.manual_tier, f.manual_tier),
    manual_tier_until = case when t.manual_tier is null then f.manual_tier_until else t.manual_tier_until end,
    manual_tier_note = case when t.manual_tier is null then f.manual_tier_note else t.manual_tier_note end
   where id = t.id;
  delete from app.customers where id = f.id;
  insert into app.customer_phones(phone, customer_id, added_by) values (f.phone, t.id, st.id) on conflict (phone) do nothing;
  perform app.ensure_qr(t.id);
  perform app.audit('customer.merged', t.id, f.id::text, jsonb_build_object('from_name', f.full_name, 'from_phone', f.phone, 'from_member', f.member_id));
  return jsonb_build_object('ok', true, 'id', t.id);
end $$;

-- matching by any phone
create or replace function public.admin_import(p_kind text, p_rows jsonb, p_filename text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare imp uuid; r jsonb; i int := 0; added int := 0; dup int := 0; unmatched int := 0; bad int := 0; upgraded jsonb := '[]';
        errs jsonb := '[]'; ph text; d date; ts timestamptz; amt numeric; cid uuid; key text; n int; refs int := 0; gifts int := 0;
        refunds int := 0; touched uuid[] := '{}'; before jsonb := '{}'; x uuid; after_t text;
begin
  perform app.require_staff('admin');
  if p_kind not in ('payments','appointments','customers') then raise exception 'KIND_INVALID'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then raise exception 'ROWS_INVALID'; end if;
  insert into app.imports(kind, filename, created_by) values (p_kind, p_filename, auth.uid()) returning id into imp;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    ph := app.norm_phone(r->>'phone');
    begin
      if ph is null then raise exception 'PHONE_INVALID'; end if;
      if p_kind = 'payments' then
        d := (r->>'date')::date; amt := round((r->>'amount')::numeric, 2);
        if d is null or amt is null or amt = 0 or d > app.today_tr() + 1 then raise exception 'VALUE_INVALID'; end if;
        key := md5(concat_ws('|', 'pay', d, ph, lower(btrim(coalesce(r->>'service', ''))), amt, coalesce(r->>'ref', '')));
        cid := app.customer_by_phone(ph);
        if cid is not null and not (before ? cid::text) then
          before := before || jsonb_build_object(cid::text, app.membership(cid)->'tier'->>'key');
        end if;
        insert into app.payments(customer_id, phone, paid_on, service_name, amount, import_id, dedupe_key)
        values (cid, ph, d, btrim(coalesce(r->>'service', '')), amt, imp, key) on conflict (dedupe_key) do nothing;
        get diagnostics n = row_count;
        if n = 0 then dup := dup + 1; else
          added := added + 1;
          if amt < 0 then refunds := refunds + 1; end if;
          if cid is null then unmatched := unmatched + 1; elsif not (cid = any(touched)) then touched := touched || cid; end if;
        end if;
      elsif p_kind = 'appointments' then
        ts := ((r->>'datetime')::timestamp) at time zone 'Europe/Istanbul';
        if ts is null then raise exception 'VALUE_INVALID'; end if;
        key := md5(concat_ws('|', 'apt', ts, ph, lower(btrim(coalesce(r->>'service', '')))));
        cid := app.customer_by_phone(ph);
        insert into app.appointments(customer_id, phone, starts_at, service_name, staff_name, status, import_id, dedupe_key)
        values (cid, ph, ts, btrim(coalesce(r->>'service', '')), nullif(btrim(coalesce(r->>'staff', '')), ''),
                coalesce(nullif(lower(r->>'status'), ''), 'booked'), imp, key)
        on conflict (dedupe_key) do update set status = excluded.status, staff_name = excluded.staff_name, voided_at = null;
        get diagnostics n = row_count;
        added := added + n; if cid is null then unmatched := unmatched + 1; end if;
      else
        if length(btrim(coalesce(r->>'name', ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
        if app.customer_by_phone(ph) is not null then dup := dup + 1;
        else perform app.new_customer(r->>'name', ph, 'import', nullif(r->>'birthday', '')::date); added := added + 1; end if;
      end if;
    exception when others then
      bad := bad + 1;
      if jsonb_array_length(errs) < 50 then errs := errs || jsonb_build_object('row', i, 'reason', sqlerrm); end if;
    end;
  end loop;
  if p_kind = 'payments' then
    refs := app.reward_pending_referrals();
    foreach x in array touched loop
      after_t := app.membership(x)->'tier'->>'key';
      if after_t is distinct from (before->>x::text) and after_t is not null then
        upgraded := upgraded || jsonb_build_object('id', x, 'tier', after_t, 'full_name', (select full_name from app.customers where id = x));
      end if;
      gifts := gifts + app.sync_tier_gifts(x);
    end loop;
  end if;
  update app.imports set totals = jsonb_build_object('rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched, 'invalid', bad,
                                                     'referrals', refs, 'refunds', refunds, 'tier_gifts', gifts) where id = imp;
  perform app.audit('import.' || p_kind, null, imp::text, jsonb_build_object('rows', i, 'added', added));
  return jsonb_build_object('import_id', imp, 'rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched,
                            'invalid', bad, 'errors', errs, 'upgraded', upgraded, 'referrals_rewarded', refs,
                            'refunds', refunds, 'tier_gifts', gifts);
end $$;

create or replace function public.complete_registration(p_full_name text, p_phone text, p_birthday date, p_kvkk boolean, p_marketing boolean, p_ref text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c app.customers; ph text; ref_id uuid; is_new boolean := false;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if exists (select 1 from app.staff s where s.auth_user_id = auth.uid()) then raise exception 'STAFF_ACCOUNT' using errcode = '42501'; end if;
  if not coalesce(p_kvkk, false) then raise exception 'KVKK_REQUIRED'; end if;
  if p_birthday is not null and (p_birthday > app.today_tr() or p_birthday < date '1900-01-01') then raise exception 'BIRTHDAY_INVALID'; end if;
  if nullif(btrim(coalesce(p_ref, '')), '') is not null then
    select id into ref_id from app.customers where member_id = upper(btrim(p_ref)) and status = 'active';
    if ref_id is null then raise exception 'REFERRAL_INVALID'; end if;
  end if;

  select * into c from app.customers where auth_user_id = auth.uid();
  if c.id is null then
    ph := app.norm_phone(p_phone);
    if ph is null then raise exception 'PHONE_INVALID'; end if;
    select * into c from app.customers where id = app.customer_by_phone(ph) for update;
    if c.id is not null and c.auth_user_id is not null then raise exception 'PHONE_TAKEN'; end if;
    if c.id is null then
      if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
      c := app.new_customer(p_full_name, ph, 'app', p_birthday);
      is_new := true;
    end if;
    update app.customers set auth_user_id = auth.uid(), app_verified_at = null, app_verified_by = null where id = c.id;
  end if;

  update app.customers set email = coalesce(app.auth_email(), email), kvkk_accepted_at = coalesce(kvkk_accepted_at, now()),
         marketing_sms = coalesce(p_marketing, false), marketing_changed_at = now(),
         birthday = coalesce(birthday, p_birthday)
   where id = c.id;
  if ref_id is not null and is_new and ref_id <> c.id
     and not exists (select 1 from app.payments where customer_id = c.id and voided_at is null) then
    update app.customers set referred_by = ref_id where id = c.id;
    perform app.audit('referral.joined', c.id, ref_id::text, null);
  end if;
  perform app.audit('customer.registered', c.id, null, jsonb_build_object('marketing', coalesce(p_marketing, false), 'new', is_new));
  return public.my_account();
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
    select array_agg(id) into ids from (select id from app.customers where phone like '%' || dig
        or id in (select customer_id from app.customer_phones where phone like '%' || dig) order by full_name limit 20) x;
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

create or replace function public.staff_create_customer(p_full_name text, p_phone text, p_birthday date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := app.norm_phone(p_phone); c app.customers;
begin
  perform app.require_staff();
  if ph is null then raise exception 'PHONE_INVALID'; end if;
  select * into c from app.customers where id = app.customer_by_phone(ph);
  if found then return jsonb_build_object('created', false, 'id', c.id); end if;
  if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
  c := app.new_customer(p_full_name, ph, 'reception', p_birthday);
  perform app.audit('customer.created', c.id, null, jsonb_build_object('by', 'reception'));
  return jsonb_build_object('created', true, 'id', c.id);
end $$;

create or replace function public.staff_customer(p_customer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.customers; bd date; today date := app.today_tr();
begin
  perform app.require_staff();
  select * into c from app.customers where id = p_customer;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  perform app.issue_birthday_gift(c.id);
  perform app.sync_tier_gifts(c.id);
  if c.birthday is not null then
    bd := app.birthday_in(c.birthday, extract(year from today)::int);
    if bd < today - 3 then bd := app.birthday_in(c.birthday, extract(year from today)::int + 1); end if;
  end if;
  return jsonb_build_object(
    'profile', app.customer_summary(c) || jsonb_build_object('source', c.source, 'has_app', c.auth_user_id is not null, 'notes', c.notes,
                 'referred_by', (select jsonb_build_object('id', r.id, 'full_name', r.full_name, 'member_id', r.member_id) from app.customers r where r.id = c.referred_by)),
    'membership', app.membership(c.id),
    'credit', app.credit_balance(c.id),
    'gifts', app.customer_gifts(c.id),
    'gift_history', app.customer_gift_history(c.id, 10),
    'visits', app.customer_visits(c.id, 50),
    'appointments', app.customer_appointments(c.id, 5),
    'phones', (select coalesce(jsonb_agg(p.phone order by p.created_at), '[]') from app.customer_phones p where p.customer_id = c.id),
    'last_visit', (select max(paid_on) from app.payments where customer_id = c.id and voided_at is null),
    'birthday_soon', bd is not null and bd between today - 3 and today + 14,
    'referrals', (select count(*) from app.customers f where f.referred_by = c.id),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'assigned_at', assigned_at) order by assigned_at desc), '[]')
              from app.cards where customer_id = c.id and status = 'assigned'),
    'ledger', (select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]') from (
                 select jsonb_build_object('id', l.id, 'amount', l.amount, 'kind', l.kind, 'paid_amount', l.paid_amount, 'note', l.note,
                   'created_at', l.created_at, 'reversed', exists(select 1 from app.credit_ledger r where r.reverses_id = l.id)) x
                 from app.credit_ledger l where l.customer_id = c.id order by l.created_at desc limit 10) z));
end $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.staff_phone_add(uuid, text) from public, anon;
revoke all on function public.staff_phone_remove(uuid, text) from public, anon;
revoke all on function public.staff_merge(uuid, uuid) from public, anon;
grant execute on function public.staff_phone_add(uuid, text) to authenticated;
grant execute on function public.staff_phone_remove(uuid, text) to authenticated;
grant execute on function public.staff_merge(uuid, uuid) to authenticated;
