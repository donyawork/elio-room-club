-- Pre-linked event packs: the three cards of a pack (7NNN + 5NNN + 6NNN) are linked in advance
-- but stay inactive. The first use of any card in the pack activates the whole pack.
-- The owner's name/phone is taken when the green card is first used (owner_pending).
alter table app.gift_packs add column if not exists owner_pending boolean not null default false;

create or replace function app.gift_json(g app.gift_cards, p_history boolean default false)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'id', g.id, 'code', g.code, 'batch', g.batch, 'holder_name', g.holder_name, 'kind', g.kind,
    'state', case when g.status = 'void' then 'void'
                  when g.status = 'inactive' and g.pack_id is not null then 'active'
                  when g.status = 'inactive' then 'inactive'
                  when g.expires_at < now() then 'expired' when g.balance = 0 then 'empty' else 'active' end,
    'prelinked', (g.status = 'inactive' and g.pack_id is not null),
    'initial_amount', g.initial_amount, 'balance', g.balance, 'locked', g.locked_amount,
    'usable', greatest(g.balance - g.locked_amount, 0),
    'activated_at', g.activated_at, 'expires_at', g.expires_at,
    'activated_by', (select s.full_name from app.staff s where s.id = g.activated_by),
    'pack', case when g.pack_id is null then null else (select jsonb_build_object(
        'id', p.id, 'event', p.event, 'owner_name', p.owner_name, 'owner_pending', p.owner_pending, 'unlock_each', p.unlock_each,
        'main', (select m.code from app.gift_cards m where m.pack_id = p.id and m.kind = 'event_main'),
        'friends', coalesce((select jsonb_agg(jsonb_build_object('code', f.code,
              'used', exists (select 1 from app.gift_pack_unlocks u where u.friend_card_id = f.id),
              'used_by', (select t.user_name from app.gift_card_tx t join app.gift_pack_unlocks u on u.tx_id = t.id where u.friend_card_id = f.id))
            order by f.id) from app.gift_cards f where f.pack_id = p.id and f.kind = 'event_friend'), '[]'))
      from app.gift_packs p where p.id = g.pack_id) end)
  || case when p_history then jsonb_build_object('history', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'amount', t.amount, 'balance_after', t.balance_after, 'at', t.created_at, 'note', t.note,
        'user_name', t.user_name,
        'staff', (select s.full_name from app.staff s where s.id = t.staff_id),
        'reversed', exists (select 1 from app.gift_card_tx r where r.reverses = t.id)) order by t.created_at desc, t.id desc)
      from app.gift_card_tx t where t.card_id = g.id), '[]')) else '{}'::jsonb end
$function$;

create or replace function public.staff_gift_use(p_code text, p_amount numeric, p_op_id uuid, p_note text default null, p_user_name text default null, p_user_phone text default null)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare st app.staff; g app.gift_cards; pk app.gift_packs; m app.gift_cards; ph text; tx bigint; c app.gift_cards;
begin
  st := app.require_staff();
  if exists (select 1 from app.gift_card_tx where op_id = p_op_id) then
    select c2.* into g from app.gift_cards c2 join app.gift_card_tx t on t.card_id = c2.id where t.op_id = p_op_id;
    return app.gift_json(g, true);
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_INVALID'; end if;
  select * into g from app.gift_cards where code_key = app.gift_key(p_code) for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.status = 'inactive' and g.pack_id is null then raise exception 'GIFT_NOT_ACTIVE'; end if;
  if g.status = 'void' then raise exception 'GIFT_VOID'; end if;
  if g.pack_id is not null then select * into pk from app.gift_packs where id = g.pack_id for update; end if;
  ph := case when nullif(btrim(p_user_phone), '') is null then null else app.norm_phone(p_user_phone) end;
  if nullif(btrim(p_user_phone), '') is not null and ph is null then raise exception 'PHONE_INVALID'; end if;
  if g.kind in ('event_friend', 'event_main') and length(btrim(coalesce(p_user_name, ''))) < 2 then raise exception 'GIFT_USER_REQUIRED'; end if;
  -- first use of a pre-linked pack: activate all its cards
  if g.status = 'inactive' and g.pack_id is not null then
    for c in select * from app.gift_cards where pack_id = g.pack_id and status = 'inactive' for update loop
      update app.gift_cards set status = 'active', activated_at = now(), activated_by = st.id where id = c.id;
      insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, note)
      values (c.id, 'activate', c.initial_amount, c.balance, st.id, case when c.kind = 'event_main' then 'Davet paketi — kilitli' else 'Davet paketi — arkadaş kartı' end);
    end loop;
    select * into g from app.gift_cards where id = g.id for update;
  end if;
  if g.expires_at < now() then raise exception 'GIFT_EXPIRED'; end if;
  if p_amount > g.balance then raise exception 'GIFT_INSUFFICIENT'; end if;
  if p_amount > g.balance - g.locked_amount then raise exception 'GIFT_LOCKED'; end if;
  if g.kind = 'event_friend' and p_amount <> g.balance then raise exception 'GIFT_FULL_ONLY'; end if;
  if g.kind = 'event_main' and mod(p_amount, pk.unlock_each) <> 0 then raise exception 'GIFT_STEP_ONLY'; end if;
  if g.kind = 'event_friend' then
    if pk.owner_phone is not null and ph = pk.owner_phone then raise exception 'GIFT_OWNER_FRIEND_CARD'; end if;
  end if;
  if g.kind = 'event_main' and pk.owner_pending then
    if ph is not null and exists (select 1 from app.gift_card_tx t join app.gift_cards f on f.id = t.card_id
        where f.pack_id = pk.id and f.kind = 'event_friend' and t.kind = 'redeem' and t.user_phone = ph) then
      raise exception 'GIFT_OWNER_FRIEND_CARD'; end if;
    update app.gift_packs set owner_name = btrim(p_user_name), owner_phone = ph, owner_pending = false where id = pk.id;
    update app.gift_cards set holder_name = btrim(p_user_name) where id = g.id;
  end if;
  update app.gift_cards set balance = balance - p_amount where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id, note, user_name, user_phone)
  values (g.id, 'redeem', -p_amount, g.balance, st.id, p_op_id, nullif(btrim(p_note), ''), nullif(btrim(p_user_name), ''), ph)
  returning id into tx;
  if g.kind = 'event_friend' and not exists (select 1 from app.gift_pack_unlocks where friend_card_id = g.id) then
    select * into m from app.gift_cards where pack_id = g.pack_id and kind = 'event_main' for update;
    if found then
      update app.gift_cards set locked_amount = greatest(locked_amount - pk.unlock_each, 0) where id = m.id;
      insert into app.gift_pack_unlocks(friend_card_id, main_card_id, tx_id, amount) values (g.id, m.id, tx, pk.unlock_each);
    end if;
  end if;
  perform app.audit('gift.redeem', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount, 'user', p_user_name));
  return app.gift_json(g, true);
end $function$;

-- a pre-linked card cannot be sold as a regular gift card or put into another pack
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
  if g.status <> 'inactive' or g.pack_id is not null then raise exception 'GIFT_ALREADY_ACTIVE'; end if;
  select gift_valid_months, gift_expires into months, expires from app.settings;
  update app.gift_cards set status = 'active', initial_amount = p_amount, balance = p_amount, activated_at = now(),
    activated_by = st.id, expires_at = case when expires then now() + make_interval(months => months) end, holder_name = h
  where id = g.id returning * into g;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, op_id, note)
  values (g.id, 'activate', p_amount, p_amount, st.id, p_op_id, h);
  perform app.audit('gift.activate', null, g.id::text, jsonb_build_object('code', g.code, 'amount', p_amount, 'holder', h));
  return app.gift_json(g, true);
end $$;

create or replace function public.staff_gift_pack_create(p_main text, p_friends text[], p_owner_name text, p_owner_phone text default null,
  p_event text default null, p_main_amount numeric default 2000, p_friend_amount numeric default 1000, p_last_day date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; pk app.gift_packs; c text; k text; g app.gift_cards; codes text[]; ph text; n int;
  exp timestamptz := case when p_last_day is null then null else ((p_last_day + 1)::timestamp at time zone 'Europe/Istanbul') end;
begin
  st := app.require_staff();
  if p_last_day is not null and p_last_day < current_date then raise exception 'VALUE_INVALID'; end if;
  if length(btrim(coalesce(p_owner_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
  n := coalesce(array_length(p_friends, 1), 0);
  if n < 1 or n > 5 then raise exception 'COUNT_INVALID'; end if;
  if p_main_amount is null or p_main_amount <= 0 or p_friend_amount is null or p_friend_amount <= 0 then raise exception 'AMOUNT_INVALID'; end if;
  ph := case when nullif(btrim(p_owner_phone), '') is null then null else app.norm_phone(p_owner_phone) end;
  if nullif(btrim(p_owner_phone), '') is not null and ph is null then raise exception 'PHONE_INVALID'; end if;
  codes := array[p_main] || p_friends;
  if (select count(distinct app.gift_key(x)) from unnest(codes) x) <> array_length(codes, 1) then raise exception 'GIFT_CODE_DUPLICATE'; end if;
  insert into app.gift_packs(event, owner_name, owner_phone, unlock_each, created_by)
  values (nullif(btrim(p_event), ''), btrim(p_owner_name), ph, least(p_friend_amount, p_main_amount / n), st.id) returning * into pk;
  foreach c in array codes loop
    k := app.gift_key(c);
    select * into g from app.gift_cards where code_key = k for update;
    if not found then
      if k !~ '^[A-Z0-9]{4,40}$' then raise exception 'GIFT_CODE_INVALID'; end if;
      if app.gift_code_taken(k) then raise exception 'GIFT_CODE_TAKEN'; end if;
      insert into app.gift_cards(code, code_key, batch) values (btrim(c), k, coalesce(nullif(btrim(p_event), ''), 'davet')) returning * into g;
    end if;
    if g.status <> 'inactive' or g.pack_id is not null then raise exception 'GIFT_ALREADY_ACTIVE'; end if;
    if c = p_main then
      update app.gift_cards set kind = 'event_main', pack_id = pk.id, status = 'active', initial_amount = p_main_amount, balance = p_main_amount,
        locked_amount = p_main_amount, activated_at = now(), activated_by = st.id, expires_at = exp, holder_name = btrim(p_owner_name)
      where id = g.id returning * into g;
      insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, note) values (g.id, 'activate', p_main_amount, p_main_amount, st.id, 'Davet paketi — kilitli');
    else
      update app.gift_cards set kind = 'event_friend', pack_id = pk.id, status = 'active', initial_amount = p_friend_amount, balance = p_friend_amount,
        locked_amount = 0, activated_at = now(), activated_by = st.id, expires_at = exp, holder_name = null
      where id = g.id returning * into g;
      insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, note) values (g.id, 'activate', p_friend_amount, p_friend_amount, st.id, 'Davet paketi — arkadaş kartı');
    end if;
  end loop;
  perform app.audit('gift.pack', null, pk.id::text, jsonb_build_object('owner', pk.owner_name, 'main', p_main, 'friends', to_jsonb(p_friends)));
  select * into g from app.gift_cards where code_key = app.gift_key(p_main);
  return app.gift_json(g, true);
end $$;
