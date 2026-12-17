-- Quick linking of event packs: scan any green (7xxx) + any cream (5xxx) + any brown (6xxx) card.
-- No owner name; cards stay inactive until the pack's first use (see 20261217000018).
create or replace function public.staff_gift_pack_link(p_codes text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; pk app.gift_packs; c text; g app.gift_cards; ks text[]; mains int := 0; friends int := 0; main_code text; out_codes text[] := '{}';
begin
  st := app.require_staff();
  if coalesce(array_length(p_codes, 1), 0) <> 3 then raise exception 'COUNT_INVALID'; end if;
  select array_agg(distinct app.gift_key(x)) into ks from unnest(p_codes) x;
  if array_length(ks, 1) <> 3 then raise exception 'GIFT_CODE_DUPLICATE'; end if;
  foreach c in array ks loop
    select * into g from app.gift_cards where code_key = c for update;
    if not found then raise exception 'GIFT_NOT_FOUND'; end if;
    if g.status <> 'inactive' or g.pack_id is not null then raise exception 'GIFT_ALREADY_LINKED'; end if;
    if g.code ~ '^7' then mains := mains + 1; main_code := g.code;
    elsif g.code ~ '^[56]' then friends := friends + 1;
    else raise exception 'GIFT_NOT_EVENT_CARD'; end if;
  end loop;
  if mains <> 1 or friends <> 2 then raise exception 'GIFT_PACK_SHAPE'; end if;
  insert into app.gift_packs(event, owner_name, owner_phone, unlock_each, created_by, owner_pending)
  values ('Davet', 'Paket ' || main_code, null, 1000, st.id, true) returning * into pk;
  foreach c in array ks loop
    select * into g from app.gift_cards where code_key = c;
    if g.code ~ '^7' then
      update app.gift_cards set kind = 'event_main', pack_id = pk.id, initial_amount = 2000, balance = 2000, locked_amount = 2000, expires_at = null, holder_name = null where id = g.id;
    else
      update app.gift_cards set kind = 'event_friend', pack_id = pk.id, initial_amount = 1000, balance = 1000, locked_amount = 0, expires_at = null, holder_name = null where id = g.id;
    end if;
    out_codes := out_codes || g.code;
  end loop;
  perform app.audit('gift.pack_link', null, pk.id::text, jsonb_build_object('codes', to_jsonb(out_codes)));
  return jsonb_build_object('pack', pk.id, 'main', main_code, 'codes', to_jsonb(out_codes),
    'linked_today', (select count(*) from app.gift_packs where owner_pending and created_at::date = now()::date));
end $$;

-- undo a quick link, only while none of the pack's cards has been used
create or replace function public.staff_gift_pack_unlink(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff; g app.gift_cards; pid bigint;
begin
  st := app.require_staff();
  select * into g from app.gift_cards where code_key = app.gift_key(p_code);
  if not found or g.pack_id is null then raise exception 'GIFT_NOT_FOUND'; end if;
  pid := g.pack_id;
  if exists (select 1 from app.gift_cards where pack_id = pid and status <> 'inactive') then raise exception 'GIFT_PACK_USED'; end if;
  update app.gift_cards set kind = 'gift', pack_id = null, initial_amount = null, balance = 0, locked_amount = 0, holder_name = null where pack_id = pid;
  delete from app.gift_packs where id = pid;
  perform app.audit('gift.pack_unlink', null, pid::text, jsonb_build_object('code', g.code));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.staff_gift_pack_link(text[]), public.staff_gift_pack_unlink(text) from public, anon;
grant execute on function public.staff_gift_pack_link(text[]), public.staff_gift_pack_unlink(text) to authenticated;
