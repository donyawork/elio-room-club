-- ELIO ROOM Club — birthday gifts, refer-a-friend, management reports

-- =============================================================== schema
alter table app.settings
  add column birthday_gift_enabled boolean not null default true,
  add column birthday_gift_tr      text not null default 'Doğum günü hediyesi',
  add column birthday_gift_en      text not null default 'Birthday gift',
  add column birthday_days_before  int  not null default 7  check (birthday_days_before between 0 and 30),
  add column birthday_valid_days   int  not null default 30 check (birthday_valid_days between 1 and 90),
  add column referral_enabled      boolean not null default true,
  add column referral_gift_tr      text not null default 'Arkadaşını getirdin: teşekkür hediyesi',
  add column referral_gift_en      text not null default 'Thank-you gift for bringing a friend',
  add column referral_welcome_tr   text not null default 'Hoş geldin hediyesi',
  add column referral_welcome_en   text not null default 'Welcome gift',
  add column referral_min_spend    numeric(12,2) not null default 1 check (referral_min_spend >= 0),
  add column referral_valid_days   int  not null default 60 check (referral_valid_days between 1 and 365);

alter table app.customers
  add column referred_by           uuid references app.customers(id),
  add column referral_rewarded_at  timestamptz,
  add constraint customers_no_self_referral check (referred_by is distinct from id);
create index customers_referred_by_idx on app.customers (referred_by) where referred_by is not null;

-- One automatic gift per customer per period (birthday: the year; referral: the friend's id)
alter table app.gifts add column period text;
create unique index gifts_auto_once on app.gifts (customer_id, kind, period) where period is not null;
create index gifts_created_idx on app.gifts (created_at);
create index payments_paid_on_idx on app.payments (paid_on) where voided_at is null;

-- =============================================================== birthday
-- Next (or current) birthday date; 29 Feb falls on 28 Feb in other years
create or replace function app.birthday_in(p_birthday date, p_year int) returns date language sql immutable as $$
  select make_date(p_year, extract(month from p_birthday)::int,
    least(extract(day from p_birthday)::int,
          extract(day from (make_date(p_year, extract(month from p_birthday)::int, 1) + interval '1 month - 1 day'))::int))
$$;

-- Issues the gift when today is between (birthday - days_before) and (birthday + valid_days). Safe to call often.
create or replace function app.issue_birthday_gift(p_customer uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare st app.settings; c app.customers; today date := app.today_tr(); bd date; y int;
begin
  select * into st from app.settings;
  if not st.birthday_gift_enabled then return; end if;
  select * into c from app.customers where id = p_customer;
  if c.birthday is null or c.status <> 'active' then return; end if;
  -- the birthday that this window belongs to may be in last, this or next calendar year
  for y in extract(year from today)::int - 1 .. extract(year from today)::int + 1 loop
    bd := app.birthday_in(c.birthday, y);
    if today between bd - st.birthday_days_before and bd + st.birthday_valid_days - 1 then
      insert into app.gifts(customer_id, kind, title_tr, title_en, expires_on, period)
      values (c.id, 'birthday', st.birthday_gift_tr, st.birthday_gift_en, bd + st.birthday_valid_days - 1, y::text)
      on conflict (customer_id, kind, period) where period is not null do nothing;
      return;
    end if;
  end loop;
end $$;

-- Daily sweep for everyone (called by the admin dashboard; cheap and idempotent)
create or replace function app.issue_birthday_gifts() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from app.customers where birthday is not null and status = 'active'
             and not exists (select 1 from app.gifts g where g.customer_id = customers.id and g.kind = 'birthday'
                              and g.created_at > now() - interval '300 days') loop
    perform app.issue_birthday_gift(r.id); n := n + 1;
  end loop;
  return n;
end $$;

-- =============================================================== referral
-- Rewards both sides once the friend's spend reaches referral_min_spend
create or replace function app.reward_referral(p_customer uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare st app.settings; c app.customers; total numeric;
begin
  select * into st from app.settings;
  select * into c from app.customers where id = p_customer for update;
  if c.referred_by is null or c.referral_rewarded_at is not null or not st.referral_enabled then return false; end if;
  select coalesce(sum(amount), 0) into total from app.payments where customer_id = c.id and voided_at is null;
  if total < greatest(st.referral_min_spend, 0.01) then return false; end if;
  insert into app.gifts(customer_id, kind, title_tr, title_en, expires_on, period)
  values (c.referred_by, 'referral', st.referral_gift_tr, st.referral_gift_en, app.today_tr() + st.referral_valid_days, c.id::text),
         (c.id, 'referral', st.referral_welcome_tr, st.referral_welcome_en, app.today_tr() + st.referral_valid_days, 'welcome')
  on conflict (customer_id, kind, period) where period is not null do nothing;
  update app.customers set referral_rewarded_at = now() where id = c.id;
  perform app.audit('referral.rewarded', c.id, c.referred_by::text, jsonb_build_object('spend', total));
  return true;
end $$;

create or replace function app.reward_pending_referrals() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from app.customers where referred_by is not null and referral_rewarded_at is null loop
    if app.reward_referral(r.id) then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function app.referral_json(p_customer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', st.referral_enabled,
    'code', c.member_id,
    'invited', (select count(*) from app.customers f where f.referred_by = c.id),
    'rewarded', (select count(*) from app.customers f where f.referred_by = c.id and f.referral_rewarded_at is not null),
    'gift_tr', st.referral_gift_tr, 'gift_en', st.referral_gift_en,
    'welcome_tr', st.referral_welcome_tr, 'welcome_en', st.referral_welcome_en)
  from app.customers c, app.settings st where c.id = p_customer
$$;

-- =============================================================== customer API
create or replace function public.my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ph text := app.auth_phone(); c app.customers;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  select * into c from app.customers where auth_user_id = auth.uid();
  if not found and ph is not null then
    update app.customers set auth_user_id = auth.uid() where phone = ph and auth_user_id is null returning * into c;
    if found then perform app.audit('customer.claimed', c.id, null, null); end if;
  end if;
  if c.id is null then return jsonb_build_object('status', 'needs_profile', 'phone', ph); end if;
  if c.status <> 'active' then raise exception 'ACCOUNT_BLOCKED' using errcode = '42501'; end if;
  perform app.issue_birthday_gift(c.id);
  return jsonb_build_object(
    'status', case when c.kvkk_accepted_at is null then 'needs_consent' else 'ready' end,
    'profile', app.customer_summary(c),
    'membership', app.membership(c.id),
    'credit', app.credit_balance(c.id),
    'qr', app.ensure_qr(c.id),
    'gifts', app.customer_gifts(c.id),
    'appointments', app.customer_appointments(c.id, 10),
    'visits', app.customer_visits(c.id, 30),
    'referral_code', c.member_id,
    'referral', app.referral_json(c.id));
end $$;

-- 5-argument version (with invite code); the 4-argument one stays for older clients
create or replace function public.complete_registration(p_full_name text, p_birthday date, p_kvkk boolean, p_marketing boolean, p_ref text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ph text := app.auth_phone(); c app.customers; ref_id uuid; is_new boolean := false;
begin
  if auth.uid() is null or ph is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if not coalesce(p_kvkk, false) then raise exception 'KVKK_REQUIRED'; end if;
  if p_birthday is not null and (p_birthday > app.today_tr() or p_birthday < date '1900-01-01') then raise exception 'BIRTHDAY_INVALID'; end if;
  if nullif(btrim(coalesce(p_ref, '')), '') is not null then
    select id into ref_id from app.customers where member_id = upper(btrim(p_ref)) and status = 'active';
    if ref_id is null then raise exception 'REFERRAL_INVALID'; end if;
  end if;
  select * into c from app.customers where auth_user_id = auth.uid() or (phone = ph and auth_user_id is null) limit 1;
  if not found then
    if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
    c := app.new_customer(p_full_name, ph, 'app', p_birthday);
    is_new := true;
  end if;
  update app.customers set auth_user_id = auth.uid(), kvkk_accepted_at = coalesce(kvkk_accepted_at, now()),
         marketing_sms = coalesce(p_marketing, false), marketing_changed_at = now(),
         birthday = coalesce(birthday, p_birthday)
   where id = c.id;
  -- A referral counts only for someone new to the salon: a new profile with no earlier payments
  if ref_id is not null and is_new and ref_id <> c.id
     and not exists (select 1 from app.payments where customer_id = c.id and voided_at is null) then
    update app.customers set referred_by = ref_id where id = c.id;
    perform app.audit('referral.joined', c.id, ref_id::text, null);
  end if;
  perform app.audit('customer.registered', c.id, null, jsonb_build_object('marketing', coalesce(p_marketing, false)));
  return public.my_account();
end $$;

create or replace function public.complete_registration(p_full_name text, p_birthday date, p_kvkk boolean, p_marketing boolean)
returns jsonb language sql security definer set search_path = '' as $$
  select public.complete_registration(p_full_name, p_birthday, p_kvkk, p_marketing, null::text)
$$;

-- Lets the sign-up screen show who invited them before the profile exists
create or replace function public.referral_lookup(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when st.referral_enabled and c.id is not null then
    jsonb_build_object('valid', true, 'first_name', split_part(c.full_name, ' ', 1),
                       'welcome_tr', st.referral_welcome_tr, 'welcome_en', st.referral_welcome_en)
    else jsonb_build_object('valid', false) end
  from app.settings st left join app.customers c on c.member_id = upper(btrim(coalesce(p_code, ''))) and c.status = 'active'
$$;

-- =============================================================== staff API (now issues birthday gifts on open)
create or replace function public.staff_customer(p_customer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.customers; bd date; today date := app.today_tr();
begin
  perform app.require_staff();
  select * into c from app.customers where id = p_customer;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  perform app.issue_birthday_gift(c.id);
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
    'appointments', app.customer_appointments(c.id, 5),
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

-- =============================================================== admin API
-- Dashboard also runs the daily birthday sweep and settles referrals
create or replace function public.admin_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.settings;
begin
  perform app.require_staff('admin');
  perform app.issue_birthday_gifts();
  perform app.reward_pending_referrals();
  select * into st from app.settings;
  return (with sp as (
      select c.id, c.full_name, c.member_id, c.auth_user_id is not null as has_app,
             coalesce(sum(p.amount) filter (where p.paid_on > (app.today_tr() - make_interval(months => st.window_months))::date), 0) as spend,
             max(p.paid_on) as last_visit
      from app.customers c left join app.payments p on p.customer_id = c.id and p.voided_at is null
      group by c.id),
    tt as (
      select sp.*, (select t.key from app.tiers t where t.active and t.min_spend <= sp.spend order by t.min_spend desc limit 1) as tier,
             (select t.min_spend - sp.spend from app.tiers t where t.active and t.min_spend > sp.spend order by t.min_spend limit 1) as remaining,
             (select t.name_tr from app.tiers t where t.active and t.min_spend > sp.spend order by t.min_spend limit 1) as next_name
      from sp)
    select jsonb_build_object(
      'members', (select count(*) from tt),
      'app_users', (select count(*) from tt where has_app),
      'with_tier', (select count(*) from tt where tier is not null),
      'spend_window', (select coalesce(sum(spend), 0) from tt),
      'credit_outstanding', (select coalesce(sum(amount), 0) from app.credit_ledger),
      'unmatched_payments', (select count(*) from app.payments where customer_id is null and voided_at is null),
      'distribution', (select jsonb_agg(jsonb_build_object('key', k, 'count', (select count(*) from tt where coalesce(tier, 'NONE') = k)) order by m) from
                        (select 'NONE'::text k, -1::numeric m union all select key, min_spend from app.tiers where active) x(k, m)),
      'near_upgrade', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'next', next_name, 'remaining', remaining) order by remaining), '[]')
                       from (select * from tt where remaining is not null and remaining <= st.near_upgrade_try order by remaining limit 25) n),
      'idle', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'last_visit', last_visit) order by last_visit), '[]')
               from (select * from tt where last_visit is not null and last_visit < app.today_tr() - st.idle_days order by last_visit desc limit 30) i),
      'birthdays', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'full_name', c.full_name, 'date', b.d) order by b.d), '[]')
                    from app.customers c cross join lateral (select case when app.birthday_in(c.birthday, extract(year from app.today_tr())::int) >= app.today_tr()
                                 then app.birthday_in(c.birthday, extract(year from app.today_tr())::int)
                                 else app.birthday_in(c.birthday, extract(year from app.today_tr())::int + 1) end d) b
                    where c.birthday is not null and c.status = 'active' and b.d <= app.today_tr() + 14),
      'imports', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'filename', filename, 'totals', totals, 'created_at', created_at, 'undone', undone_at is not null) order by created_at desc), '[]')
                  from (select * from app.imports order by created_at desc limit 10) im)));
end $$;

-- Payments imports now settle referrals at the end
create or replace function public.admin_import(p_kind text, p_rows jsonb, p_filename text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare imp uuid; r jsonb; i int := 0; added int := 0; dup int := 0; unmatched int := 0; bad int := 0; upgraded jsonb := '[]';
        errs jsonb := '[]'; ph text; d date; ts timestamptz; amt numeric; cid uuid; key text; before_t text; after_t text; n int; refs int := 0;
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
        if d is null or amt is null or amt <= 0 or d > app.today_tr() + 1 then raise exception 'VALUE_INVALID'; end if;
        key := md5(concat_ws('|', 'pay', d, ph, lower(btrim(coalesce(r->>'service', ''))), amt, coalesce(r->>'ref', '')));
        select id into cid from app.customers where phone = ph;
        before_t := case when cid is null then null else app.membership(cid)->'tier'->>'key' end;
        insert into app.payments(customer_id, phone, paid_on, service_name, amount, import_id, dedupe_key)
        values (cid, ph, d, btrim(coalesce(r->>'service', '')), amt, imp, key) on conflict (dedupe_key) do nothing;
        get diagnostics n = row_count;
        if n = 0 then dup := dup + 1; else
          added := added + 1;
          if cid is null then unmatched := unmatched + 1; else
            after_t := app.membership(cid)->'tier'->>'key';
            if after_t is distinct from before_t and after_t is not null then
              upgraded := upgraded || jsonb_build_object('id', cid, 'tier', after_t, 'full_name', (select full_name from app.customers where id = cid));
            end if;
          end if;
        end if;
      elsif p_kind = 'appointments' then
        ts := ((r->>'datetime')::timestamp) at time zone 'Europe/Istanbul';
        if ts is null then raise exception 'VALUE_INVALID'; end if;
        key := md5(concat_ws('|', 'apt', ts, ph, lower(btrim(coalesce(r->>'service', '')))));
        select id into cid from app.customers where phone = ph;
        insert into app.appointments(customer_id, phone, starts_at, service_name, staff_name, status, import_id, dedupe_key)
        values (cid, ph, ts, btrim(coalesce(r->>'service', '')), nullif(btrim(coalesce(r->>'staff', '')), ''),
                coalesce(nullif(lower(r->>'status'), ''), 'booked'), imp, key)
        on conflict (dedupe_key) do update set status = excluded.status, staff_name = excluded.staff_name, voided_at = null;
        get diagnostics n = row_count;
        added := added + n; if cid is null then unmatched := unmatched + 1; end if;
      else
        if length(btrim(coalesce(r->>'name', ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
        if exists (select 1 from app.customers where phone = ph) then dup := dup + 1;
        else perform app.new_customer(r->>'name', ph, 'import', nullif(r->>'birthday', '')::date); added := added + 1; end if;
      end if;
    exception when others then
      bad := bad + 1;
      if jsonb_array_length(errs) < 50 then errs := errs || jsonb_build_object('row', i, 'reason', sqlerrm); end if;
    end;
  end loop;
  if p_kind = 'payments' then refs := app.reward_pending_referrals(); end if;
  update app.imports set totals = jsonb_build_object('rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched, 'invalid', bad, 'referrals', refs) where id = imp;
  perform app.audit('import.' || p_kind, null, imp::text, jsonb_build_object('rows', i, 'added', added));
  return jsonb_build_object('import_id', imp, 'rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched,
                            'invalid', bad, 'errors', errs, 'upgraded', upgraded, 'referrals_rewarded', refs);
end $$;

create or replace function public.admin_save_settings(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t jsonb;
begin
  perform app.require_staff('admin');
  update app.settings set
    window_months    = coalesce((p->>'window_months')::int, window_months),
    whatsapp_phone   = case when p ? 'whatsapp_phone' then app.norm_phone(p->>'whatsapp_phone') else whatsapp_phone end,
    near_upgrade_try = coalesce((p->>'near_upgrade_try')::numeric, near_upgrade_try),
    idle_days        = coalesce((p->>'idle_days')::int, idle_days),
    birthday_gift_enabled = coalesce((p->>'birthday_gift_enabled')::boolean, birthday_gift_enabled),
    birthday_gift_tr      = coalesce(nullif(btrim(p->>'birthday_gift_tr'), ''), birthday_gift_tr),
    birthday_gift_en      = coalesce(nullif(btrim(p->>'birthday_gift_en'), ''), birthday_gift_en),
    birthday_days_before  = coalesce((p->>'birthday_days_before')::int, birthday_days_before),
    birthday_valid_days   = coalesce((p->>'birthday_valid_days')::int, birthday_valid_days),
    referral_enabled      = coalesce((p->>'referral_enabled')::boolean, referral_enabled),
    referral_gift_tr      = coalesce(nullif(btrim(p->>'referral_gift_tr'), ''), referral_gift_tr),
    referral_gift_en      = coalesce(nullif(btrim(p->>'referral_gift_en'), ''), referral_gift_en),
    referral_welcome_tr   = coalesce(nullif(btrim(p->>'referral_welcome_tr'), ''), referral_welcome_tr),
    referral_welcome_en   = coalesce(nullif(btrim(p->>'referral_welcome_en'), ''), referral_welcome_en),
    referral_min_spend    = coalesce((p->>'referral_min_spend')::numeric, referral_min_spend),
    referral_valid_days   = coalesce((p->>'referral_valid_days')::int, referral_valid_days),
    updated_at       = now();
  for t in select * from jsonb_array_elements(coalesce(p->'tiers', '[]')) loop
    update app.tiers set
      name_tr = coalesce(t->>'name_tr', name_tr), name_en = coalesce(t->>'name_en', name_en),
      min_spend = coalesce((t->>'min_spend')::numeric, min_spend),
      discount_percent = coalesce((t->>'discount_percent')::numeric, discount_percent),
      benefit_tr = coalesce(t->>'benefit_tr', benefit_tr), benefit_en = coalesce(t->>'benefit_en', benefit_en),
      active = coalesce((t->>'active')::boolean, active)
    where key = t->>'key';
  end loop;
  if exists (select 1 from app.tiers where active group by min_spend having count(*) > 1) then raise exception 'TIER_THRESHOLDS_DUPLICATE'; end if;
  perform app.audit('settings.save', null, null, p);
  return public.admin_get_settings();
end $$;

-- Management reports: monthly trend + current snapshot. p_months 1..24
create or replace function public.admin_reports(p_months int default 12) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st app.settings; m int := least(greatest(coalesce(p_months, 12), 1), 24);
        start_d date := (date_trunc('month', app.today_tr()) - make_interval(months => least(greatest(coalesce(p_months, 12), 1), 24) - 1))::date;
begin
  perform app.require_staff('admin');
  select * into st from app.settings;
  return (with months as (
      select generate_series(start_d, date_trunc('month', app.today_tr())::date, interval '1 month')::date as mo),
    pay as (
      select date_trunc('month', paid_on)::date mo, sum(amount) revenue, count(*) visits, count(distinct coalesce(customer_id::text, phone)) clients
      from app.payments where voided_at is null and paid_on >= start_d group by 1),
    newm as (
      select date_trunc('month', created_at at time zone 'Europe/Istanbul')::date mo, count(*) n
      from app.customers where created_at >= start_d group by 1),
    appj as (
      select date_trunc('month', kvkk_accepted_at at time zone 'Europe/Istanbul')::date mo, count(*) n
      from app.customers where kvkk_accepted_at >= start_d group by 1),
    cred as (
      select date_trunc('month', created_at at time zone 'Europe/Istanbul')::date mo,
             sum(amount) filter (where kind = 'load') loaded, -sum(amount) filter (where kind = 'use') used,
             sum(paid_amount) filter (where kind = 'load') paid
      from app.credit_ledger where created_at >= start_d
        and not exists (select 1 from app.credit_ledger r where r.reverses_id = credit_ledger.id) and kind <> 'reversal' group by 1),
    sp as (
      select c.id, c.auth_user_id is not null has_app, c.marketing_sms,
             coalesce(sum(p.amount) filter (where p.paid_on > (app.today_tr() - make_interval(months => st.window_months))::date), 0) spend,
             max(p.paid_on) last_visit, count(p.id) visits_all
      from app.customers c left join app.payments p on p.customer_id = c.id and p.voided_at is null
      where c.status = 'active' group by c.id),
    tt as (
      select sp.*, (select t.key from app.tiers t where t.active and t.min_spend <= sp.spend order by t.min_spend desc limit 1) tier from sp)
    select jsonb_build_object(
      'from', start_d, 'months', m,
      'monthly', (select jsonb_agg(jsonb_build_object(
          'month', months.mo, 'revenue', coalesce(pay.revenue, 0), 'visits', coalesce(pay.visits, 0), 'clients', coalesce(pay.clients, 0),
          'new_members', coalesce(newm.n, 0), 'app_joins', coalesce(appj.n, 0),
          'credit_loaded', coalesce(cred.loaded, 0), 'credit_paid', coalesce(cred.paid, 0), 'credit_used', coalesce(cred.used, 0)) order by months.mo)
        from months left join pay using (mo) left join newm using (mo) left join appj using (mo) left join cred using (mo)),
      'members', jsonb_build_object(
          'total', (select count(*) from tt),
          'with_app', (select count(*) from tt where has_app),
          'marketing_ok', (select count(*) from tt where marketing_sms),
          'active_90', (select count(*) from tt where last_visit >= app.today_tr() - 90),
          'idle', (select count(*) from tt where last_visit < app.today_tr() - st.idle_days),
          'never_visited', (select count(*) from tt where last_visit is null),
          'repeat', (select count(*) from tt where visits_all >= 2)),
      'tiers', (select jsonb_agg(jsonb_build_object('key', k, 'name', nm, 'count', (select count(*) from tt where coalesce(tier, 'NONE') = k),
                   'spend', (select coalesce(sum(spend), 0) from tt where coalesce(tier, 'NONE') = k)) order by mn)
                from (select 'NONE'::text k, 'Seviyesiz'::text nm, -1::numeric mn union all select key, name_tr, min_spend from app.tiers where active) x),
      'top_services', (select coalesce(jsonb_agg(jsonb_build_object('service', s, 'revenue', rv, 'count', n) order by rv desc), '[]') from (
          select coalesce(nullif(service_name, ''), '—') s, sum(amount) rv, count(*) n from app.payments
          where voided_at is null and paid_on >= start_d group by 1 order by 2 desc limit 10) ts),
      'credit', jsonb_build_object('outstanding', (select coalesce(sum(amount), 0) from app.credit_ledger),
          'customers_with_balance', (select count(*) from (select customer_id from app.credit_ledger group by 1 having sum(amount) > 0) b)),
      'gifts', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'issued', issued, 'used', used)), '[]') from (
          select kind, count(*) issued, count(*) filter (where status = 'used') used from app.gifts where created_at >= start_d group by kind) g),
      'referrals', jsonb_build_object(
          'joined', (select count(*) from app.customers where referred_by is not null and created_at >= start_d),
          'rewarded', (select count(*) from app.customers where referral_rewarded_at >= start_d),
          'revenue', (select coalesce(sum(p.amount), 0) from app.payments p join app.customers c on c.id = p.customer_id
                      where c.referred_by is not null and p.voided_at is null and p.paid_on >= start_d),
          'top', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'count', n) order by n desc), '[]') from (
                    select r.id, r.full_name, count(*) n from app.customers f join app.customers r on r.id = f.referred_by
                    group by r.id, r.full_name order by 3 desc limit 10) t))));
end $$;

