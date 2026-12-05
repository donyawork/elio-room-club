-- ELIO ROOM Club — permissions for the birthday/referral/report functions
revoke all on all functions in schema app from public, anon, authenticated;
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.club_catalog() to anon;
grant execute on function public.referral_lookup(text) to anon;
alter function app.birthday_in(date, int) set search_path = '';
