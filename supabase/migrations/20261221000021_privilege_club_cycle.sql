-- ELIO ROOM Privilege Club (management PDF, Dec 2026, with the salon's rule that the first payment makes Bronze)
-- No percentage discount. Counted from the customer's FIRST payment; the total is never reset.
--   Bronze: from the first payment. Gift 1.500 ₺ when 30.000 ₺ is reached within 3 months.
--   Silver: 60.000 ₺ within 6 months, gift 2.000 ₺.   Gold: 90.000 ₺ within 9 months, gift 2.500 ₺.
-- Each gift once; passing several targets at once gives every passed gift. Gifts are valid 1 month from issue.
-- Only money actually paid counts; refunds are imported as negative amounts.

-- ---------------------------------------------------------------- schema
alter table app.tiers
  add column if not exists period_months int not null default 12 check (period_months between 1 and 60),
  add column if not exists gift_amount numeric(12,2) not null default 0 check (gift_amount >= 0),
  add column if not exists gift_min_spend numeric(12,2) check (gift_min_spend is null or gift_min_spend > 0);  -- gift target if not the tier's own

alter table app.settings
  add column if not exists tier_deadline_strict boolean not null default true,   -- target must be met before its deadline
  add column if not exists tier_gift_valid_months int not null default 1 check (tier_gift_valid_months between 1 and 12),
  add column if not exists club_start date;                                       -- payments before this day are ignored (null = all)

alter table app.gifts
  add column if not exists amount numeric(12,2),
  add column if not exists used_note text;

-- refunds (iade) are negative rows
alter table app.payments drop constraint if exists payments_amount_check;
alter table app.payments add constraint payments_amount_check check (amount <> 0);

update app.tiers set min_spend = 90000, period_months = 9, gift_amount = 2500, discount_percent = 0,
  benefit_tr = '2.500 ₺ değerinde hizmet hediyesi', benefit_en = 'A treatment gift worth ₺2,500' where key = 'GOLD';
update app.tiers set min_spend = 60000, period_months = 6, gift_amount = 2000, discount_percent = 0,
  benefit_tr = '2.000 ₺ değerinde hizmet hediyesi', benefit_en = 'A treatment gift worth ₺2,000' where key = 'SILVER';
update app.tiers set min_spend = 0, gift_min_spend = 30000, period_months = 3, gift_amount = 1500, discount_percent = 0,
  benefit_tr = '30.000 ₺ harcamada 1.500 ₺ değerinde hizmet hediyesi', benefit_en = 'A treatment gift worth ₺1,500 at ₺30,000' where key = 'BRONZE';

-- ---------------------------------------------------------------- helpers
create or replace function app.tier_json(t app.tiers) returns jsonb language sql immutable set search_path = '' as $$
  select case when t.id is null then null else jsonb_build_object(
    'key', t.key, 'name_tr', t.name_tr, 'name_en', t.name_en, 'min_spend', t.min_spend,
    'discount_percent', t.discount_percent, 'benefit_tr', t.benefit_tr, 'benefit_en', t.benefit_en,
    'period_months', t.period_months, 'gift_amount', t.gift_amount, 'gift_target', coalesce(t.gift_min_spend, t.min_spend)) end
$$;

create or replace function app.try_fmt(n numeric) returns text language sql immutable set search_path = '' as $$
  select replace(to_char(n, 'FM999,999,990'), ',', '.')
$$;

-- Total paid since the cycle start (first payment). Kept for any old caller.
create or replace function app.spend(p_customer uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((app.membership(p_customer)->>'spend')::numeric, 0)
$$;

-- ---------------------------------------------------------------- membership (single source of truth)
-- Each tier has a status target (min_spend; 0 = any payment) and a gift target (gift_min_spend, else min_spend).
-- A target counts only if met before the tier's deadline (first payment + period_months) when strict.
create or replace function app.membership(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st app.settings; c app.customers; today date := app.today_tr();
  start_d date; total numeric := 0; days date[]; cums numeric[]; i int;
  t app.tiers; deadline date; reached date; g_reached date; g_target numeric; ok boolean; g_ok boolean; g_missed boolean;
  top_ok app.tiers; cur app.tiers; man app.tiers; is_manual boolean := false; best_gift numeric := -1;
  rows jsonb := '[]'; out_rows jsonb := '[]'; r jsonb; nxt jsonb; maxm int; top_key text;
begin
  select * into st from app.settings;
  select * into c from app.customers where id = p_customer;
  select max(period_months) into maxm from app.tiers where active;

  select min(paid_on) into start_d from app.payments
   where customer_id = p_customer and voided_at is null and amount > 0
     and paid_on >= coalesce(st.club_start, '-infinity'::date);
  if start_d is not null then
    select array_agg(d order by d), array_agg(cum order by d) into days, cums from (
      select paid_on d, sum(sum(amount)) over (order by paid_on) cum
      from app.payments where customer_id = p_customer and voided_at is null and paid_on >= start_d
      group by paid_on) x;
    total := coalesce(cums[array_length(cums, 1)], 0);
  end if;

  for t in select * from app.tiers where active order by min_spend, coalesce(gift_min_spend, min_spend) loop
    deadline := null; reached := null; g_reached := null; ok := false; g_ok := false; g_missed := false;
    g_target := coalesce(t.gift_min_spend, t.min_spend);
    if start_d is not null then
      deadline := (start_d + make_interval(months => t.period_months))::date - 1;
      for i in 1 .. coalesce(array_length(days, 1), 0) loop
        if reached is null and cums[i] >= greatest(t.min_spend, 0.01) then reached := days[i]; end if;
        if g_reached is null and cums[i] >= g_target then g_reached := days[i]; end if;
      end loop;
      ok := reached is not null and (t.min_spend <= 0 or not st.tier_deadline_strict or reached <= deadline);
      g_ok := g_reached is not null and (not st.tier_deadline_strict or g_reached <= deadline);
      g_missed := not g_ok and st.tier_deadline_strict and today > deadline;
    end if;
    if ok then top_ok := t; end if;
    if g_ok and g_target > best_gift then best_gift := g_target; end if;
    rows := rows || jsonb_build_object('key', t.key, 'name_tr', t.name_tr, 'name_en', t.name_en, 'min_spend', t.min_spend,
      'gift_target', g_target, 'period_months', t.period_months, 'gift_amount', t.gift_amount, 'deadline', deadline,
      'reached_on', reached, 'ok', ok, 'gift_on', g_reached, 'gift_ok', g_ok, 'missed', g_missed);
  end loop;

  -- every gift target at or below the highest one met counts as passed (its gift is given too)
  for r in select * from jsonb_array_elements(rows) loop
    out_rows := out_rows || (r || jsonb_build_object('passed', best_gift >= 0 and (r->>'gift_target')::numeric <= best_gift
                                                    and (r->>'gift_amount')::numeric > 0));
  end loop;
  -- a tier is also held when a higher gift target was met in time
  for r in select * from jsonb_array_elements(out_rows) loop
    if (r->>'passed')::boolean and (r->>'min_spend')::numeric > coalesce(top_ok.min_spend, -1) then
      select * into top_ok from app.tiers where active and key = r->>'key';
    end if;
  end loop;
  cur := top_ok;

  -- a tier given by hand is shown if it is higher (no gift)
  if c.manual_tier is not null and (c.manual_tier_until is null or c.manual_tier_until >= today) then
    select * into man from app.tiers where active and key = c.manual_tier;
    if man.id is not null and (cur.id is null or man.min_spend > cur.min_spend) then cur := man; is_manual := true; end if;
  end if;

  -- next target: the lowest gift target not yet met that can still be met
  if start_d is null then
    select jsonb_build_object('key', key, 'name_tr', name_tr, 'name_en', name_en, 'kind', 'tier', 'target', greatest(min_spend, 0),
             'period_months', period_months, 'gift_amount', gift_amount, 'remaining', null, 'deadline', null, 'days_left', null)
      into nxt from app.tiers where active order by min_spend limit 1;
  else
    for r in select * from jsonb_array_elements(out_rows) order by (value->>'gift_target')::numeric loop
      if not (r->>'passed')::boolean and not (r->>'missed')::boolean and (r->>'gift_amount')::numeric > 0 then
        nxt := jsonb_build_object('key', r->>'key', 'name_tr', r->>'name_tr', 'name_en', r->>'name_en',
          'kind', case when (r->>'min_spend')::numeric > coalesce(cur.min_spend, -1) then 'tier' else 'gift' end,
          'target', (r->>'gift_target')::numeric, 'period_months', (r->>'period_months')::int, 'gift_amount', (r->>'gift_amount')::numeric,
          'remaining', greatest((r->>'gift_target')::numeric - total, 0), 'deadline', r->>'deadline',
          'days_left', ((r->>'deadline')::date - today + 1));
        exit;
      end if;
    end loop;
  end if;

  select key into top_key from app.tiers where active order by min_spend desc limit 1;

  return jsonb_build_object(
    'spend', total, 'window_months', maxm, 'start', start_d,
    'cycle_end', case when start_d is null then null else (start_d + make_interval(months => maxm))::date - 1 end,
    'strict', st.tier_deadline_strict, 'gift_valid_months', st.tier_gift_valid_months,
    'state', case when start_d is null then 'new'
                  when nxt is null and top_ok.key = top_key then 'top'
                  when nxt is null then 'closed' else 'active' end,
    'tier', app.tier_json(cur) || case when cur.id is null then '{}'::jsonb else jsonb_build_object('manual', is_manual) end,
    'manual', case when c.manual_tier is not null then jsonb_build_object('key', c.manual_tier, 'until', c.manual_tier_until,
                'note', c.manual_tier_note, 'applied', is_manual,
                'expired', c.manual_tier_until is not null and c.manual_tier_until < today) end,
    'next', nxt,
    'tiers', out_rows);
end $$;

-- Gives each passed tier's gift once (period 'TIER:<key>'). Safe to call often.
create or replace function app.sync_tier_gifts(p_customer uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare m jsonb := app.membership(p_customer); st app.settings; r jsonb; n int := 0; k int; amt numeric;
begin
  select * into st from app.settings;
  for r in select * from jsonb_array_elements(m->'tiers') loop
    amt := (r->>'gift_amount')::numeric;
    if (r->>'passed')::boolean and amt > 0 then
      insert into app.gifts(customer_id, kind, title_tr, title_en, expires_on, period, amount)
      values (p_customer, 'tier',
              format('%s hediyesi · %s ₺ değerinde hizmet', r->>'name_tr', app.try_fmt(amt)),
              format('%s gift · a treatment worth ₺%s', r->>'name_en', replace(app.try_fmt(amt), '.', ',')),
              (app.today_tr() + make_interval(months => st.tier_gift_valid_months))::date - 1,
              'TIER:' || (r->>'key'), amt)
      on conflict (customer_id, kind, period) where period is not null do nothing;
      get diagnostics k = row_count;
      if k > 0 then n := n + k; perform app.audit('tier.gift', p_customer, r->>'key', jsonb_build_object('amount', amt)); end if;
    end if;
  end loop;
  return n;
end $$;

create or replace function app.customer_gifts(p_customer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'kind', g.kind, 'title_tr', g.title_tr, 'title_en', g.title_en,
           'expires_on', g.expires_on, 'amount', g.amount) order by g.expires_on nulls last), '[]')
  from app.gifts g where g.customer_id = p_customer and g.status = 'available'
    and (g.expires_on is null or g.expires_on >= app.today_tr())
$$;

-- used and expired gifts, newest first
create or replace function app.customer_gift_history(p_customer uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]') from (
    select jsonb_build_object('id', g.id, 'kind', g.kind, 'title_tr', g.title_tr, 'title_en', g.title_en, 'amount', g.amount,
             'state', case when g.status = 'used' then 'used' when g.status = 'cancelled' then 'cancelled' else 'expired' end,
             'at', coalesce(g.used_at::date, g.expires_on), 'note', g.used_note) x
    from app.gifts g where g.customer_id = p_customer
      and (g.status <> 'available' or (g.expires_on is not null and g.expires_on < app.today_tr()))
    order by coalesce(g.used_at::date, g.expires_on) desc limit p_limit) s
$$;

create or replace function app.customer_visits(p_customer uuid, p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'date' desc), '[]') from (
    select jsonb_build_object('date', p.paid_on, 'service', p.service_name, 'amount', p.amount, 'refund', p.amount < 0) x
    from app.payments p where p.customer_id = p_customer and p.voided_at is null
    order by p.paid_on desc, p.created_at desc limit p_limit) s
$$;

-- ---------------------------------------------------------------- customer API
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
  perform app.sync_tier_gifts(c.id);
  return jsonb_build_object(
    'status', case when c.kvkk_accepted_at is null then 'needs_consent' else 'ready' end,
    'profile', app.customer_summary(c),
    'membership', app.membership(c.id),
    'credit', app.credit_balance(c.id),
    'qr', app.ensure_qr(c.id),
    'gifts', app.customer_gifts(c.id),
    'gift_history', app.customer_gift_history(c.id, 30),
    'appointments', app.customer_appointments(c.id, 10),
    'visits', app.customer_visits(c.id, 300),
    'referral_code', c.member_id,
    'referral', app.referral_json(c.id));
end $$;

-- ---------------------------------------------------------------- staff API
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

-- Mark a club gift used and note which treatment was given
create or replace function public.staff_gift_use_service(p_gift uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g app.gifts;
begin
  perform app.require_staff();
  update app.gifts set status = 'used', used_at = now(), used_by = auth.uid(), used_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_gift and status = 'available' and (expires_on is null or expires_on >= app.today_tr())
   returning * into g;
  if not found then raise exception 'GIFT_NOT_AVAILABLE'; end if;
  perform app.audit('gift.use', g.customer_id, g.id::text, jsonb_build_object('note', g.used_note));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- admin API
create or replace function public.admin_dashboard() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.settings;
begin
  perform app.require_staff('admin');
  perform app.issue_birthday_gifts();
  perform app.reward_pending_referrals();
  perform app.sync_tier_gifts(id) from app.customers where status = 'active';
  select * into st from app.settings;
  return (with sp as (
      select c.id, c.full_name, c.member_id, c.auth_user_id is not null as has_app, app.membership(c.id) mm,
             (select max(p.paid_on) from app.payments p where p.customer_id = c.id and p.voided_at is null) as last_visit
      from app.customers c),
    tt as (
      select sp.*, (mm->>'spend')::numeric spend, mm->'tier'->>'key' tier,
             (mm->'next'->>'remaining')::numeric remaining, mm->'next'->>'name_tr' next_name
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

-- Payments: negative amount = refund. Tier gifts are given right after the import.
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
        select id into cid from app.customers where phone = ph;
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
    tier_deadline_strict  = coalesce((p->>'tier_deadline_strict')::boolean, tier_deadline_strict),
    tier_gift_valid_months = coalesce((p->>'tier_gift_valid_months')::int, tier_gift_valid_months),
    club_start            = case when p ? 'club_start' then nullif(p->>'club_start', '')::date else club_start end,
    updated_at       = now();
  for t in select * from jsonb_array_elements(coalesce(p->'tiers', '[]')) loop
    update app.tiers set
      name_tr = coalesce(t->>'name_tr', name_tr), name_en = coalesce(t->>'name_en', name_en),
      min_spend = coalesce((t->>'min_spend')::numeric, min_spend),
      discount_percent = coalesce((t->>'discount_percent')::numeric, discount_percent),
      period_months = coalesce((t->>'period_months')::int, period_months),
      gift_amount = coalesce((t->>'gift_amount')::numeric, gift_amount),
      gift_min_spend = case when t ? 'gift_min_spend' then nullif(t->>'gift_min_spend', '')::numeric else gift_min_spend end,
      benefit_tr = coalesce(t->>'benefit_tr', benefit_tr), benefit_en = coalesce(t->>'benefit_en', benefit_en),
      active = coalesce((t->>'active')::boolean, active)
    where key = t->>'key';
  end loop;
  if exists (select 1 from app.tiers where active group by min_spend having count(*) > 1) then raise exception 'TIER_THRESHOLDS_DUPLICATE'; end if;
  perform app.audit('settings.save', null, null, p);
  return public.admin_get_settings();
end $$;

-- reports: tiers from app.membership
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
    sp0 as (
      select c.id, c.auth_user_id is not null has_app, c.marketing_sms,
             max(p.paid_on) last_visit, count(p.id) filter (where p.amount > 0) visits_all
      from app.customers c left join app.payments p on p.customer_id = c.id and p.voided_at is null
      where c.status = 'active' group by c.id),
    sp as (select sp0.*, app.membership(sp0.id) mm from sp0),
    tt as (
      select sp.*, (mm->>'spend')::numeric spend, mm->'tier'->>'key' tier from sp)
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

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.staff_gift_use_service(uuid, text) from public, anon;
grant execute on function public.staff_gift_use_service(uuid, text) to authenticated;
