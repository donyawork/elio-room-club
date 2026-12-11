-- ELIO ROOM Club — event packs (davet paketi): one green card for the guest + two cream cards for her friends.
-- Green card: 2.000 TL, locked. Each cream card (1.000 TL) unlocks 1.000 TL of the green card the first time
-- a friend spends it. The pack owner cannot spend her own cream cards. Pack cards share one last day (p_last_day).

alter table app.gift_cards
  add column kind text not null default 'gift' check (kind in ('gift', 'event_main', 'event_friend')),
  add column pack_id bigint,
  add column locked_amount numeric(12,2) not null default 0 check (locked_amount >= 0);

create table app.gift_packs (
  id           bigserial primary key,
  event        text,
  owner_name   text not null check (length(owner_name) between 2 and 80),
  owner_phone  text,                       -- normalised; the owner may not spend her own cream cards
  unlock_each  numeric(12,2) not null check (unlock_each > 0),
  created_by   uuid references app.staff(id),
  created_at   timestamptz not null default now()
);
alter table app.gift_packs enable row level security;
alter table app.gift_cards add constraint gift_cards_pack_fk foreign key (pack_id) references app.gift_packs(id);
create index gift_cards_pack on app.gift_cards(pack_id) where pack_id is not null;

-- who spent a card (needed for cream cards)
alter table app.gift_card_tx add column user_name text, add column user_phone text;

-- one unlock per cream card
create table app.gift_pack_unlocks (
  friend_card_id bigint primary key references app.gift_cards(id),
  main_card_id   bigint not null references app.gift_cards(id),
  tx_id          bigint not null references app.gift_card_tx(id),
  amount         numeric(12,2) not null,
  created_at     timestamptz not null default now()
);
alter table app.gift_pack_unlocks enable row level security;

create or replace function app.gift_json(g app.gift_cards, p_history boolean default false) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', g.id, 'code', g.code, 'batch', g.batch, 'holder_name', g.holder_name, 'kind', g.kind,
    'state', case when g.status = 'void' then 'void' when g.status = 'inactive' then 'inactive'
                  when g.expires_at < now() then 'expired' when g.balance = 0 then 'empty' else 'active' end,
    'initial_amount', g.initial_amount, 'balance', g.balance, 'locked', g.locked_amount,
    'usable', greatest(g.balance - g.locked_amount, 0),
    'activated_at', g.activated_at, 'expires_at', g.expires_at,
    'activated_by', (select s.full_name from app.staff s where s.id = g.activated_by),
    'pack', case when g.pack_id is null then null else (select jsonb_build_object(
        'id', p.id, 'event', p.event, 'owner_name', p.owner_name, 'unlock_each', p.unlock_each,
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
$$;

-- Build a pack from three cards (new codes are registered on the spot; existing ones must be unsold)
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
    if g.status <> 'inactive' then raise exception 'GIFT_ALREADY_ACTIVE'; end if;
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

-- Spend from any gift card. Cream cards need the name of the person using them, and the pack owner cannot use them.
-- The first spend of a cream card unlocks its share of the green card.
create or replace function public.staff_gift_use(p_code text, p_amount numeric, p_op_id uuid, p_note text default null,
  p_user_name text default null, p_user_phone text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards; pk app.gift_packs; m app.gift_cards; ph text; tx bigint;
begin
  st := app.require_staff();
  if exists (select 1 from app.gift_card_tx where op_id = p_op_id) then
    select c.* into g from app.gift_cards c join app.gift_card_tx t on t.card_id = c.id where t.op_id = p_op_id;
    return app.gift_json(g, true);
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'AMOUNT_INVALID'; end if;
  select * into g from app.gift_cards where code_key = app.gift_key(p_code) for update;
  if not found then raise exception 'GIFT_NOT_FOUND'; end if;
  if g.status = 'inactive' then raise exception 'GIFT_NOT_ACTIVE'; end if;
  if g.status = 'void' then raise exception 'GIFT_VOID'; end if;
  if g.expires_at < now() then raise exception 'GIFT_EXPIRED'; end if;
  if p_amount > g.balance then raise exception 'GIFT_INSUFFICIENT'; end if;
  if p_amount > g.balance - g.locked_amount then raise exception 'GIFT_LOCKED'; end if;
  ph := case when nullif(btrim(p_user_phone), '') is null then null else app.norm_phone(p_user_phone) end;
  if g.kind = 'event_friend' then
    if length(btrim(coalesce(p_user_name, ''))) < 2 then raise exception 'GIFT_USER_REQUIRED'; end if;
    if nullif(btrim(p_user_phone), '') is not null and ph is null then raise exception 'PHONE_INVALID'; end if;
    select * into pk from app.gift_packs where id = g.pack_id;
    if pk.owner_phone is not null and ph = pk.owner_phone then raise exception 'GIFT_OWNER_FRIEND_CARD'; end if;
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
end $$;

-- Undo also re-locks the green card when the undone spend was the one that unlocked it
create or replace function public.admin_gift_reverse(p_tx bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; t app.gift_card_tx; g app.gift_cards; u app.gift_pack_unlocks; m app.gift_cards;
begin
  st := app.require_staff('admin');
  select * into t from app.gift_card_tx where id = p_tx;
  if not found or t.kind not in ('redeem', 'activate') then raise exception 'GIFT_TX_NOT_FOUND'; end if;
  if exists (select 1 from app.gift_card_tx where reverses = t.id) then raise exception 'ALREADY_REVERSED'; end if;
  select * into g from app.gift_cards where id = t.card_id for update;
  if t.kind = 'activate' then
    if g.pack_id is not null then raise exception 'GIFT_PACK_CARD'; end if;
    if exists (select 1 from app.gift_card_tx x where x.card_id = g.id and x.kind = 'redeem'
               and not exists (select 1 from app.gift_card_tx r where r.reverses = x.id)) then raise exception 'GIFT_IN_USE'; end if;
    update app.gift_cards set status = 'inactive', initial_amount = null, balance = 0, activated_at = null, activated_by = null, expires_at = null, holder_name = null
    where id = g.id returning * into g;
  else
    select * into u from app.gift_pack_unlocks where tx_id = t.id;
    if found then
      select * into m from app.gift_cards where id = u.main_card_id for update;
      if m.balance - m.locked_amount < u.amount then raise exception 'GIFT_IN_USE'; end if;  -- the unlocked part was already spent
      update app.gift_cards set locked_amount = locked_amount + u.amount where id = m.id;
      delete from app.gift_pack_unlocks where tx_id = t.id;
    end if;
    update app.gift_cards set balance = balance - t.amount where id = g.id returning * into g;
  end if;
  insert into app.gift_card_tx(card_id, kind, amount, balance_after, staff_id, reverses) values (g.id, 'reverse', -t.amount, g.balance, st.id, t.id);
  perform app.audit('gift.reverse', null, g.id::text, jsonb_build_object('code', g.code, 'tx', t.id));
  return app.gift_json(g, true);
end $$;

-- Admin: packs and how many friends each guest brought
create or replace function public.admin_gift_packs(p_event text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.require_staff('admin') is null then null else coalesce((select jsonb_agg(x order by (x->>'created_at') desc) from (
    select jsonb_build_object('id', p.id, 'event', p.event, 'owner_name', p.owner_name, 'owner_phone', p.owner_phone, 'created_at', p.created_at,
      'main', (select jsonb_build_object('code', m.code, 'balance', m.balance, 'locked', m.locked_amount) from app.gift_cards m where m.pack_id = p.id and m.kind = 'event_main'),
      'friends_total', (select count(*) from app.gift_cards f where f.pack_id = p.id and f.kind = 'event_friend'),
      'friends_came', (select count(*) from app.gift_pack_unlocks u join app.gift_cards f on f.id = u.friend_card_id where f.pack_id = p.id)) x
    from app.gift_packs p where p_event is null or p.event = p_event) s), '[]') end
$$;

-- Card numbers: regular cards stay in 1001–4999; event cards get their own ranges (e.g. cream 5001…, green 7001…)
create or replace function public.admin_gift_generate_range(p_count int, p_start int, p_batch text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare codes text[] := '{}'; n int; c text; abc text := 'ABCDEFGHJKLMNPRSTUVYZ';
begin
  perform app.require_staff('admin');
  if p_count is null or p_count < 1 or p_count > 1998 then raise exception 'COUNT_INVALID'; end if;
  if p_start is null or p_start < 1001 or p_start > 98000 then raise exception 'VALUE_INVALID'; end if;
  select coalesce(max(x), p_start - 1) into n from (
    select substring(code_key from '^([0-9]{4,6})[A-Z]{3}$')::int x from app.gift_cards) s
  where x between p_start and p_start + 1998;
  if n + p_count > p_start + 1998 then raise exception 'COUNT_INVALID'; end if;
  for i in 1 .. p_count loop
    loop
      c := (n + i)::text || '-' || (select string_agg(substr(abc, 1 + floor(random() * length(abc))::int, 1), '') from generate_series(1, 3));
      exit when not exists (select 1 from app.gift_cards where code_key = app.gift_key(c)) and not app.gift_code_taken(app.gift_key(c));
    end loop;
    codes := codes || c;
  end loop;
  insert into app.gift_cards(code, code_key, batch) select x, app.gift_key(x), nullif(btrim(p_batch), '') from unnest(codes) x;
  perform app.audit('gift.generate', null, null, jsonb_build_object('count', p_count, 'batch', p_batch, 'first', codes[1]));
  return jsonb_build_object('codes', to_jsonb(codes));
end $$;

create or replace function public.admin_gift_generate(p_count int, p_batch text default null) returns jsonb
language sql security definer set search_path = '' as $$
  select public.admin_gift_generate_range(p_count, 1001, p_batch)
$$;

-- The old spend function goes through the new one, so locks and cream-card rules always apply
create or replace function public.staff_gift_redeem(p_code text, p_amount numeric, p_op_id uuid, p_note text default null) returns jsonb
language sql security definer set search_path = '' as $$
  select public.staff_gift_use(p_code, p_amount, p_op_id, p_note, null, null)
$$;

revoke all on function public.staff_gift_pack_create(text, text[], text, text, text, numeric, numeric, date), public.staff_gift_use(text, numeric, uuid, text, text, text),
  public.admin_gift_packs(text), public.admin_gift_generate_range(int, int, text) from public, anon;
grant execute on function public.staff_gift_pack_create(text, text[], text, text, text, numeric, numeric, date), public.staff_gift_use(text, numeric, uuid, text, text, text),
  public.admin_gift_packs(text), public.admin_gift_generate_range(int, int, text) to authenticated;
