-- Applied as gift_no_expiry_flag: gift cards have no expiry (printed card has none).
-- settings.gift_expires=false switches expiry off; admin_gift_set_validity(0) = süresiz.
-- See the applied migration in Supabase for the full function bodies (staff_gift_sell, admin_gift_set_validity, admin_gift_overview).
alter table app.settings add column if not exists gift_expires boolean not null default true;
