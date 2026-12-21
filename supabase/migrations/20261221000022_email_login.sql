-- Customers sign in with e-mail + password (no SMS). Staff sign in with phone + password
-- (stored as a hidden e-mail <digits>@staff.elioroom.com, created only by the staff-auth edge function).
-- The customer record is still identified by phone number (DrKlinik data). Because an e-mail account
-- does not prove the phone, a self-made app account sees its history only after reception confirms
-- the person once at the salon ("app_verified_at"). Accounts made by reception are confirmed at once.

alter table app.customers
  add column if not exists email text,
  add column if not exists app_verified_at timestamptz,
  add column if not exists app_verified_by uuid;

-- accounts that already exist were made with an SMS code, which proved the phone
update app.customers set app_verified_at = coalesce(app_verified_at, now()) where auth_user_id is not null;

create or replace function app.auth_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid()
$$;

create or replace function app.customer_summary(c app.customers) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'member_id', c.member_id, 'full_name', c.full_name, 'phone', c.phone,
    'birthday', c.birthday, 'locale', c.locale, 'status', c.status,
    'kvkk_accepted', c.kvkk_accepted_at is not null, 'marketing_sms', c.marketing_sms,
    'member_since', c.created_at,
    'email', c.email, 'app_linked', c.auth_user_id is not null, 'app_verified', c.app_verified_at is not null)
$$;

-- ---------------------------------------------------------------- customer API
create or replace function public.my_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c app.customers; ok boolean;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if exists (select 1 from app.staff s where s.auth_user_id = auth.uid()) then raise exception 'STAFF_ACCOUNT' using errcode = '42501'; end if;
  select * into c from app.customers where auth_user_id = auth.uid();
  if c.id is null then return jsonb_build_object('status', 'needs_profile', 'email', app.auth_email()); end if;
  if c.status <> 'active' then raise exception 'ACCOUNT_BLOCKED' using errcode = '42501'; end if;
  ok := c.app_verified_at is not null;
  if ok then
    perform app.issue_birthday_gift(c.id);
    perform app.sync_tier_gifts(c.id);
  end if;
  return jsonb_build_object(
    'status', case when c.kvkk_accepted_at is null then 'needs_consent' else 'ready' end,
    'verified', ok,
    'profile', app.customer_summary(c),
    'membership', case when ok then app.membership(c.id) end,
    'credit', case when ok then app.credit_balance(c.id) else 0 end,
    'qr', app.ensure_qr(c.id),
    'gifts', case when ok then app.customer_gifts(c.id) else '[]'::jsonb end,
    'gift_history', case when ok then app.customer_gift_history(c.id, 30) else '[]'::jsonb end,
    'appointments', case when ok then app.customer_appointments(c.id, 10) else '[]'::jsonb end,
    'visits', case when ok then app.customer_visits(c.id, 300) else '[]'::jsonb end,
    'referral_code', c.member_id,
    'referral', app.referral_json(c.id));
end $$;

-- Sign-up after the e-mail account exists. The phone ties the account to the salon record.
create or replace function public.complete_registration(p_full_name text, p_phone text, p_birthday date, p_kvkk boolean, p_marketing boolean, p_ref text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c app.customers; ph text; ref_id uuid; is_new boolean := false;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '42501'; end if;
  if exists (select 1 from app.staff s where s.auth_user_id = auth.uid()) then raise exception 'STAFF_ACCOUNT' using errcode = '42501'; end if;
  if not coalesce(p_kvkk, false) then raise exception 'KVKK_REQUIRED'; end if;
  if p_birthday is not null and (p_birthday > app.today_tr() or p_birthday < date '1900-01-01') then raise exception 'BIRTHDAY_INVALID'; end if;
  if nullif(btrim(coalesce(p_ref, '')), '') is not null then
    select id into ref_id from app.customers where member_id = upper(btrim(p_ref)) and status = 'active';
    if ref_id is null then raise exception 'REFERRAL_INVALID'; end if;
  end if;

  select * into c from app.customers where auth_user_id = auth.uid();
  if c.id is null then
    ph := app.norm_phone(p_phone);
    if ph is null then raise exception 'PHONE_INVALID'; end if;
    select * into c from app.customers where phone = ph for update;
    if c.id is not null and c.auth_user_id is not null then raise exception 'PHONE_TAKEN'; end if;
    if c.id is null then
      if length(btrim(coalesce(p_full_name, ''))) < 2 then raise exception 'NAME_REQUIRED'; end if;
      c := app.new_customer(p_full_name, ph, 'app', p_birthday);
      is_new := true;
    end if;
    update app.customers set auth_user_id = auth.uid(), app_verified_at = null, app_verified_by = null where id = c.id;
  end if;

  update app.customers set email = coalesce(app.auth_email(), email), kvkk_accepted_at = coalesce(kvkk_accepted_at, now()),
         marketing_sms = coalesce(p_marketing, false), marketing_changed_at = now(),
         birthday = coalesce(birthday, p_birthday)
   where id = c.id;
  if ref_id is not null and is_new and ref_id <> c.id
     and not exists (select 1 from app.payments where customer_id = c.id and voided_at is null) then
    update app.customers set referred_by = ref_id where id = c.id;
    perform app.audit('referral.joined', c.id, ref_id::text, null);
  end if;
  perform app.audit('customer.registered', c.id, null, jsonb_build_object('marketing', coalesce(p_marketing, false), 'new', is_new));
  return public.my_account();
end $$;

-- ---------------------------------------------------------------- staff API
create or replace function public.staff_whoami() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.staff;
begin
  if auth.uid() is null then return null; end if;
  select * into s from app.staff where auth_user_id = auth.uid();
  if s.id is null or not s.active then return null; end if;
  return jsonb_build_object('id', s.id, 'full_name', s.full_name, 'role', s.role);
end $$;

-- Reception has seen the person: show their history in the app
create or replace function public.staff_app_verify(p_customer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff := app.require_staff(); c app.customers;
begin
  update app.customers set app_verified_at = now(), app_verified_by = st.id
   where id = p_customer and auth_user_id is not null returning * into c;
  if c.id is null then raise exception 'APP_NOT_LINKED'; end if;
  perform app.audit('customer.app_verified', c.id, null, jsonb_build_object('email', c.email));
  return jsonb_build_object('ok', true);
end $$;

-- Wrong person claimed this record: remove the app account from it
create or replace function public.staff_app_unlink(p_customer uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare st app.staff := app.require_staff(); c app.customers; old_email text;
begin
  select * into c from app.customers where id = p_customer for update;
  if c.auth_user_id is null then raise exception 'APP_NOT_LINKED'; end if;
  old_email := c.email;
  update app.customers set auth_user_id = null, app_verified_at = null, app_verified_by = null, email = null where id = c.id;
  perform app.audit('customer.app_unlinked', c.id, null, jsonb_build_object('email', old_email, 'by', st.id));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- used only by the staff-auth edge function
-- Checks the caller (with the caller's own token) and returns what the function needs.
create or replace function public.staff_auth_target(p_kind text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.staff; s app.staff; c app.customers;
begin
  if p_kind = 'staff' then
    me := app.require_staff('admin');
    select * into s from app.staff where id = p_id;
    if s.id is null then raise exception 'STAFF_NOT_FOUND'; end if;
    if me.role <> 'owner' and s.role <> 'reception' then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
    if not s.active then raise exception 'STAFF_INACTIVE'; end if;
    return jsonb_build_object('phone', s.phone, 'auth_user_id', s.auth_user_id, 'by', me.id);
  elsif p_kind = 'customer' then
    me := app.require_staff();
    select * into c from app.customers where id = p_id;
    if c.id is null then raise exception 'CUSTOMER_NOT_FOUND'; end if;
    if c.auth_user_id is not null and exists (select 1 from app.staff x where x.auth_user_id = c.auth_user_id) then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    return jsonb_build_object('auth_user_id', c.auth_user_id, 'email', c.email, 'by', me.id);
  end if;
  raise exception 'KIND_INVALID';
end $$;

-- Records the account the function created. Callable only with the service role key.
create or replace function public.svc_auth_link(p_kind text, p_id uuid, p_user uuid, p_email text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'staff' then
    update app.staff set auth_user_id = p_user where id = p_id;
    insert into app.audit_log(actor_staff, action, entity_id, data) values (p_by, 'staff.password_set', p_id::text, null);
  elsif p_kind = 'customer' then
    update app.customers set auth_user_id = p_user, email = lower(p_email), app_verified_at = now(), app_verified_by = p_by
     where id = p_id and (auth_user_id is null or auth_user_id = p_user);
    if not found then raise exception 'APP_ALREADY_LINKED'; end if;
    insert into app.audit_log(actor_staff, action, customer_id, data) values (p_by, 'customer.app_created', p_id, jsonb_build_object('email', lower(p_email)));
  elsif p_kind = 'customer_reset' then
    insert into app.audit_log(actor_staff, action, customer_id, data) values (p_by, 'customer.temp_password', p_id, null);
  else
    raise exception 'KIND_INVALID';
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on all functions in schema app from public, anon, authenticated;
revoke all on function public.staff_app_verify(uuid) from public, anon;
revoke all on function public.staff_app_unlink(uuid) from public, anon;
revoke all on function public.staff_auth_target(text, uuid) from public, anon;
revoke all on function public.complete_registration(text, text, date, boolean, boolean, text) from public, anon;
grant execute on function public.staff_app_verify(uuid) to authenticated;
grant execute on function public.staff_app_unlink(uuid) to authenticated;
grant execute on function public.staff_auth_target(text, uuid) to authenticated;
grant execute on function public.complete_registration(text, text, date, boolean, boolean, text) to authenticated;
revoke all on function public.svc_auth_link(text, uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.svc_auth_link(text, uuid, uuid, text, uuid) to service_role;
