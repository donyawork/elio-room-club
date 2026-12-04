-- ELIO ROOM Club — admin API (role admin or owner)

create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st app.settings;
begin
  perform app.require_staff('admin');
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
      'imports', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'filename', filename, 'totals', totals, 'created_at', created_at, 'undone', undone_at is not null) order by created_at desc), '[]')
                  from (select * from app.imports order by created_at desc limit 10) im)));
end $$;

create or replace function public.admin_customers(p_q text default null, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
begin
  perform app.require_staff('admin');
  return (with f as (
      select c.* from app.customers c
      where p_q is null or btrim(p_q) = '' or app.fold(c.full_name) like '%' || app.fold(p_q) || '%'
         or (dig <> '' and c.phone like '%' || dig || '%') or c.member_id = upper(btrim(p_q)))
    select jsonb_build_object('total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'member_id', member_id, 'full_name', full_name, 'phone', phone,
                 'has_app', auth_user_id is not null, 'source', source, 'created_at', created_at,
                 'tier', app.membership(id)->'tier'->>'key') order by created_at desc)
               from (select * from f order by created_at desc limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) x), '[]')));
end $$;

-- Import rows parsed by the client from a DrKlinik export.
-- payments:     [{date:'2026-12-01', phone, service, amount, ref?}]
-- appointments: [{datetime:'2026-12-04T14:30', phone, service, staff, status?}]
-- customers:    [{name, phone, birthday?}]
create or replace function public.admin_import(p_kind text, p_rows jsonb, p_filename text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare imp uuid; r jsonb; i int := 0; added int := 0; dup int := 0; unmatched int := 0; bad int := 0; upgraded jsonb := '[]';
        errs jsonb := '[]'; ph text; d date; ts timestamptz; amt numeric; cid uuid; key text; before_t text; after_t text; n int;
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
  update app.imports set totals = jsonb_build_object('rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched, 'invalid', bad) where id = imp;
  perform app.audit('import.' || p_kind, null, imp::text, jsonb_build_object('rows', i, 'added', added));
  return jsonb_build_object('import_id', imp, 'rows', i, 'added', added, 'duplicates', dup, 'unmatched', unmatched,
                            'invalid', bad, 'errors', errs, 'upgraded', upgraded);
end $$;

create or replace function public.admin_undo_import(p_import uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare im app.imports;
begin
  perform app.require_staff('admin');
  select * into im from app.imports where id = p_import for update;
  if not found or im.undone_at is not null or im.kind = 'customers' then raise exception 'IMPORT_NOT_UNDOABLE'; end if;
  update app.payments set voided_at = now(), dedupe_key = dedupe_key || ':void:' || id where import_id = im.id and voided_at is null;
  update app.appointments set voided_at = now(), dedupe_key = dedupe_key || ':void:' || id where import_id = im.id and voided_at is null;
  update app.imports set undone_at = now() where id = im.id;
  perform app.audit('import.undo', null, im.id::text, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_get_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  return jsonb_build_object('settings', (select to_jsonb(s) from app.settings s),
    'tiers', (select coalesce(jsonb_agg(to_jsonb(t) order by t.min_spend), '[]') from app.tiers t),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name_tr', c.name_tr, 'group', g.name_tr) order by g.sort, c.sort), '[]')
                   from app.service_categories c join app.service_groups g on g.id = c.group_id),
    'services', (select coalesce(jsonb_agg(to_jsonb(s) order by s.category_id, s.sort, s.id), '[]') from app.services s));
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

create or replace function public.admin_save_service(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid int;
begin
  perform app.require_staff('admin');
  if (p->>'id') is null then
    if length(btrim(coalesce(p->>'name_tr', ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
    insert into app.services(category_id, name_tr, name_en, note_tr, note_en, price, price_max, old_price, sort, active)
    values ((p->>'category_id')::int, btrim(p->>'name_tr'), coalesce(nullif(btrim(p->>'name_en'), ''), btrim(p->>'name_tr')), nullif(p->>'note_tr', ''), nullif(p->>'note_en', ''),
            (p->>'price')::numeric, nullif(p->>'price_max', '')::numeric, nullif(p->>'old_price', '')::numeric,
            coalesce((p->>'sort')::int, 100), coalesce((p->>'active')::boolean, true)) returning id into sid;
  else
    update app.services set category_id = coalesce((p->>'category_id')::int, category_id), name_tr = coalesce(nullif(btrim(p->>'name_tr'), ''), name_tr),
      name_en = coalesce(nullif(btrim(p->>'name_en'), ''), name_en), note_tr = case when p ? 'note_tr' then nullif(p->>'note_tr', '') else note_tr end,
      note_en = case when p ? 'note_en' then nullif(p->>'note_en', '') else note_en end,
      price = coalesce(nullif(p->>'price', '')::numeric, price),
      price_max = case when p ? 'price_max' then nullif(p->>'price_max', '')::numeric else price_max end,
      old_price = case when p ? 'old_price' then nullif(p->>'old_price', '')::numeric else old_price end,
      sort = coalesce((p->>'sort')::int, sort), active = coalesce((p->>'active')::boolean, active)
    where id = (p->>'id')::int returning id into sid;
    if sid is null then raise exception 'SERVICE_NOT_FOUND'; end if;
  end if;
  perform app.audit('service.save', null, sid::text, p);
  return jsonb_build_object('id', sid);
end $$;

create or replace function public.admin_generate_cards(p_count int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b int; codes text[] := '{}'; c text; n int;
begin
  perform app.require_staff('admin');
  if p_count is null or p_count < 1 or p_count > 2000 then raise exception 'COUNT_INVALID'; end if;
  select coalesce(max(batch), 0) + 1 into b from app.cards;
  while coalesce(array_length(codes, 1), 0) < p_count loop
    c := 'ERC-' || app.rand_code(8);
    insert into app.cards(code, batch) values (c, b) on conflict (code) do nothing;
    get diagnostics n = row_count;
    if n = 1 then codes := codes || c; end if;
  end loop;
  perform app.audit('cards.generate', null, b::text, jsonb_build_object('count', p_count));
  return jsonb_build_object('batch', b, 'codes', to_jsonb(codes));
end $$;

create or replace function public.admin_cards(p_batch int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  return jsonb_build_object(
    'batches', (select coalesce(jsonb_agg(x order by (x->>'batch')::int desc), '[]') from (
        select jsonb_build_object('batch', batch, 'total', count(*), 'stock', count(*) filter (where status = 'stock'),
               'assigned', count(*) filter (where status = 'assigned'), 'created_at', min(created_at)) x
        from app.cards group by batch) b),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'status', k.status, 'customer', c.full_name) order by k.code), '[]')
              from app.cards k left join app.customers c on c.id = k.customer_id
              where k.batch = coalesce(p_batch, (select max(batch) from app.cards))));
end $$;

create or replace function public.admin_issue_gift(p_customer uuid, p_title_tr text, p_title_en text, p_expires date, p_kind text default 'manual') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare gid uuid;
begin
  perform app.require_staff('admin');
  if length(btrim(coalesce(p_title_tr, ''))) < 2 then raise exception 'TITLE_REQUIRED'; end if;
  insert into app.gifts(customer_id, kind, title_tr, title_en, expires_on, created_by)
  values (p_customer, coalesce(p_kind, 'manual'), btrim(p_title_tr), coalesce(nullif(btrim(p_title_en), ''), btrim(p_title_tr)), p_expires, auth.uid())
  returning id into gid;
  perform app.audit('gift.issue', p_customer, gid::text, null);
  return jsonb_build_object('id', gid);
end $$;

create or replace function public.admin_staff_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'full_name', full_name, 'phone', phone, 'role', role, 'active', active,
          'linked', auth_user_id is not null) order by role, full_name), '[]') from app.staff);
end $$;

-- Owner manages admins/owners; admins can manage reception only
create or replace function public.admin_staff_save(p_phone text, p_full_name text, p_role text, p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.staff := app.require_staff('admin'); ph text := app.norm_phone(p_phone); cur app.staff;
begin
  if ph is null then raise exception 'PHONE_INVALID'; end if;
  if p_role not in ('owner','admin','reception') then raise exception 'ROLE_INVALID'; end if;
  if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
  select * into cur from app.staff where phone = ph;
  if me.role <> 'owner' and (p_role <> 'reception' or coalesce(cur.role, 'reception') <> 'reception') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if cur.id = me.id and (not coalesce(p_active, true) or p_role <> me.role) then raise exception 'CANNOT_CHANGE_SELF'; end if;
  insert into app.staff(phone, full_name, role, active) values (ph, btrim(p_full_name), p_role, coalesce(p_active, true))
  on conflict (phone) do update set full_name = excluded.full_name, role = excluded.role, active = excluded.active;
  perform app.audit('staff.save', null, ph, jsonb_build_object('role', p_role, 'active', p_active));
  return public.admin_staff_list();
end $$;
