-- ELIO ROOM Club — an icon per service category (key into web/assets/js/lib/icons.js)
alter table app.service_categories add column icon text check (icon is null or icon ~ '^[a-z]{2,20}$');

update app.service_categories c set icon = v.icon from (values
  ('Kaş Bakımı', 'brow'), ('Kirpik Bakımı', 'lash'), ('Kaş Vitamini', 'serum'), ('İpek Kirpik', 'lashext'),
  ('Avantajlı Paketler', 'gift'), ('El Bakımı', 'polish'), ('Ayak Bakımı', 'foot'), ('Nail Art & Ek Hizmetler', 'brush'),
  ('Cilt Bakımı', 'face'), ('Lazer Epilasyon', 'laser')) v(name, icon)
where c.name_tr = v.name;

create or replace function public.club_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
      'key', g.key, 'name_tr', g.name_tr, 'name_en', g.name_en,
      'categories', coalesce((select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name_tr', c.name_tr, 'name_en', c.name_en, 'icon', c.icon,
          'services', coalesce((select jsonb_agg(jsonb_build_object(
              'id', s.id, 'name_tr', s.name_tr, 'name_en', s.name_en, 'note_tr', s.note_tr, 'note_en', s.note_en,
              'price', s.price, 'price_max', s.price_max, 'old_price', s.old_price) order by s.sort, s.id)
            from app.services s where s.category_id = c.id and s.active), '[]')) order by c.sort, c.id)
        from app.service_categories c where c.group_id = g.id and c.active), '[]')) order by g.sort)
      from app.service_groups g), '[]'),
    'tiers', (select coalesce(jsonb_agg(app.tier_json(t) order by t.min_spend), '[]') from app.tiers t where t.active),
    'salon', (select jsonb_build_object('name', salon_name, 'whatsapp', whatsapp_phone, 'window_months', window_months) from app.settings))
$$;

create or replace function public.admin_get_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  return jsonb_build_object('settings', (select to_jsonb(s) from app.settings s),
    'tiers', (select coalesce(jsonb_agg(to_jsonb(t) order by t.min_spend), '[]') from app.tiers t),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name_tr', c.name_tr, 'group', g.name_tr, 'icon', c.icon) order by g.sort, c.sort), '[]')
                   from app.service_categories c join app.service_groups g on g.id = c.group_id),
    'services', (select coalesce(jsonb_agg(to_jsonb(s) order by s.category_id, s.sort, s.id), '[]') from app.services s));
end $$;

create or replace function public.admin_set_category_icon(p_category int, p_icon text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('admin');
  if p_icon is not null and p_icon !~ '^[a-z]{2,20}$' then raise exception 'VALUE_INVALID'; end if;
  update app.service_categories set icon = p_icon where id = p_category;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform app.audit('category.icon', null, p_category::text, jsonb_build_object('icon', p_icon));
  return jsonb_build_object('id', p_category, 'icon', p_icon);
end $$;

revoke all on function public.admin_set_category_icon(int, text) from public, anon;
grant execute on function public.admin_set_category_icon(int, text) to authenticated;
