-- ELIO ROOM Club — services can be for women or men (laser: Kadın / Erkek); men's laser price list
alter table app.services add column segment text check (segment in ('kadin', 'erkek'));

update app.services set segment = 'kadin'
 where category_id = (select id from app.service_categories where name_tr = 'Lazer Epilasyon');

insert into app.services (category_id, segment, name_tr, name_en, note_tr, note_en, price, old_price, sort)
select c.id, 'erkek', v.tr, v.en, v.ntr, v.nen, v.price, v.old, v.sort
from app.service_categories c,
 (values
  ('Sırt + Bel', 'Back + Lower back', 'Tek seans', 'Single session', 4000, null::numeric, 201),
  ('Sırt + Bel', 'Back + Lower back', '6 seans', '6 sessions', 10000, null, 202),
  ('Koltuk Altı', 'Underarms', 'Tek seans', 'Single session', 2000, null, 203),
  ('Koltuk Altı', 'Underarms', '6 seans', '6 sessions', 6000, null, 204),
  ('Tüm Kol', 'Full arms', 'Tek seans', 'Single session', 3500, null, 205),
  ('Tüm Kol', 'Full arms', '6 seans', '6 sessions', 7000, null, 206),
  ('Göğüs', 'Chest', 'Tek seans', 'Single session', 3000, null, 207),
  ('Göğüs', 'Chest', '6 seans', '6 sessions', 7500, null, 208),
  ('Göbek', 'Abdomen', 'Tek seans', 'Single session', 3000, null, 209),
  ('Göbek', 'Abdomen', '6 seans', '6 sessions', 7500, null, 210),
  ('Ense', 'Nape', 'Tek seans', 'Single session', 2000, null, 211),
  ('Ense', 'Nape', '6 seans', '6 sessions', 6000, null, 212),
  ('Yüz (sakal üstü)', 'Face (above the beard)', 'Tek seans', 'Single session', 1500, null, 213),
  ('Yüz (sakal üstü)', 'Face (above the beard)', '6 seans', '6 sessions', 5500, null, 214),
  ('Şort Boyu Bacak', 'Legs (shorts length)', 'Tek seans', 'Single session', 5500, null, 215),
  ('Şort Boyu Bacak', 'Legs (shorts length)', '6 seans', '6 sessions', 15000, null, 216),
  ('Komple Vücut', 'Full body', '6 seans', '6 sessions', 45000, 64500, 217)
 ) v(tr, en, ntr, nen, price, old, sort)
where c.name_tr = 'Lazer Epilasyon';

create or replace function public.club_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
      'key', g.key, 'name_tr', g.name_tr, 'name_en', g.name_en,
      'categories', coalesce((select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name_tr', c.name_tr, 'name_en', c.name_en, 'icon', c.icon,
          'services', coalesce((select jsonb_agg(jsonb_build_object(
              'id', s.id, 'name_tr', s.name_tr, 'name_en', s.name_en, 'note_tr', s.note_tr, 'note_en', s.note_en,
              'price', s.price, 'price_max', s.price_max, 'old_price', s.old_price, 'segment', s.segment) order by s.sort, s.id)
            from app.services s where s.category_id = c.id and s.active), '[]')) order by c.sort, c.id)
        from app.service_categories c where c.group_id = g.id and c.active), '[]')) order by g.sort)
      from app.service_groups g), '[]'),
    'tiers', (select coalesce(jsonb_agg(app.tier_json(t) order by t.min_spend), '[]') from app.tiers t where t.active),
    'salon', (select jsonb_build_object('name', salon_name, 'whatsapp', whatsapp_phone, 'window_months', window_months) from app.settings))
$$;

create or replace function public.admin_save_service(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare sid int; seg text := nullif(p->>'segment', '');
begin
  perform app.require_staff('admin');
  if seg is not null and seg not in ('kadin', 'erkek') then raise exception 'SEGMENT_INVALID'; end if;
  if (p->>'id') is null then
    if length(btrim(coalesce(p->>'name_tr', ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
    insert into app.services(category_id, name_tr, name_en, note_tr, note_en, price, price_max, old_price, sort, active, segment)
    values ((p->>'category_id')::int, btrim(p->>'name_tr'), coalesce(nullif(btrim(p->>'name_en'), ''), btrim(p->>'name_tr')), nullif(p->>'note_tr', ''), nullif(p->>'note_en', ''),
            (p->>'price')::numeric, nullif(p->>'price_max', '')::numeric, nullif(p->>'old_price', '')::numeric,
            coalesce((p->>'sort')::int, 100), coalesce((p->>'active')::boolean, true), seg) returning id into sid;
  else
    update app.services set category_id = coalesce((p->>'category_id')::int, category_id), name_tr = coalesce(nullif(btrim(p->>'name_tr'), ''), name_tr),
      name_en = coalesce(nullif(btrim(p->>'name_en'), ''), name_en), note_tr = case when p ? 'note_tr' then nullif(p->>'note_tr', '') else note_tr end,
      note_en = case when p ? 'note_en' then nullif(p->>'note_en', '') else note_en end,
      price = coalesce(nullif(p->>'price', '')::numeric, price),
      price_max = case when p ? 'price_max' then nullif(p->>'price_max', '')::numeric else price_max end,
      old_price = case when p ? 'old_price' then nullif(p->>'old_price', '')::numeric else old_price end,
      segment = case when p ? 'segment' then seg else segment end,
      sort = coalesce((p->>'sort')::int, sort), active = coalesce((p->>'active')::boolean, active)
    where id = (p->>'id')::int returning id into sid;
    if sid is null then raise exception 'SERVICE_NOT_FOUND'; end if;
  end if;
  perform app.audit('service.save', null, sid::text, p);
  return jsonb_build_object('id', sid);
end $$;
