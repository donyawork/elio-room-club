-- ELIO ROOM Club — gift card codes that are easy to read and type: card number + 3 random letters, e.g. 1001-KMT.
-- The number counts up (easy to talk about: "kart 1001"); the 3 letters make a neighbour's code impossible to guess.
-- Letters avoid I and O (confused with 1 and 0) and Turkish-only letters.

create or replace function public.admin_gift_generate(p_count int, p_batch text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare codes text[] := '{}'; n int; c text; abc text := 'ABCDEFGHJKLMNPRSTUVYZ';
begin
  perform app.require_staff('admin');
  if p_count is null or p_count < 1 or p_count > 2000 then raise exception 'COUNT_INVALID'; end if;
  select coalesce(max(substring(code_key from '^([0-9]{4,6})[A-Z]{3}$')::int), 1000) into n from app.gift_cards;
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
