-- Manual tier: staff can give a customer a tier (e.g. Bronze for party guests) regardless of spend.
-- The shown tier is the higher of the spend tier and the manual tier.
alter table app.customers add column if not exists manual_tier text;
alter table app.customers add column if not exists manual_tier_until date;
alter table app.customers add column if not exists manual_tier_note text;
alter table app.customers add column if not exists manual_tier_by uuid;
alter table app.customers add column if not exists manual_tier_at timestamptz;

create or replace function app.membership(p_customer uuid)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare s numeric := app.spend(p_customer); cur app.tiers; nxt app.tiers; man app.tiers; w int; c app.customers; is_manual boolean := false;
begin
  select window_months into w from app.settings;
  select * into cur from app.tiers where active and min_spend <= s order by min_spend desc limit 1;
  select * into c from app.customers where id = p_customer;
  if c.manual_tier is not null and (c.manual_tier_until is null or c.manual_tier_until >= app.today_tr()) then
    select * into man from app.tiers where active and key = c.manual_tier;
    if man.id is not null and (cur.id is null or man.min_spend > cur.min_spend) then cur := man; is_manual := true; end if;
  end if;
  select * into nxt from app.tiers where active and min_spend > greatest(s, coalesce(cur.min_spend, -1)) order by min_spend asc limit 1;
  return jsonb_build_object(
    'spend', s, 'window_months', w,
    'tier', app.tier_json(cur),
    'manual', case when c.manual_tier is not null then jsonb_build_object('key', c.manual_tier, 'until', c.manual_tier_until,
                'note', c.manual_tier_note, 'applied', is_manual,
                'expired', c.manual_tier_until is not null and c.manual_tier_until < app.today_tr()) end,
    'next', case when nxt.id is null then null else app.tier_json(nxt) || jsonb_build_object('remaining', nxt.min_spend - s) end,
    'tiers', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'name_tr', name_tr, 'name_en', name_en, 'min_spend', min_spend) order by min_spend), '[]')
              from app.tiers where active));
end $function$;

create or replace function public.staff_set_manual_tier(p_customer uuid, p_tier text, p_until date default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st app.staff; k text := nullif(upper(btrim(coalesce(p_tier, ''))), '');
begin
  st := app.require_staff();
  if not exists (select 1 from app.customers where id = p_customer) then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  if k is not null and not exists (select 1 from app.tiers where active and key = k) then raise exception 'VALUE_INVALID'; end if;
  if p_until is not null and p_until < app.today_tr() then raise exception 'VALUE_INVALID'; end if;
  update app.customers set manual_tier = k, manual_tier_until = case when k is null then null else p_until end,
    manual_tier_note = case when k is null then null else nullif(btrim(p_note), '') end,
    manual_tier_by = st.id, manual_tier_at = now()
  where id = p_customer;
  perform app.audit('customer.manual_tier', p_customer, null, jsonb_build_object('tier', k, 'until', p_until, 'note', p_note));
  return app.membership(p_customer);
end $$;
revoke all on function public.staff_set_manual_tier(uuid, text, date, text) from public, anon;
grant execute on function public.staff_set_manual_tier(uuid, text, date, text) to authenticated;
