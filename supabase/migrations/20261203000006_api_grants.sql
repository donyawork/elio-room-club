-- ELIO ROOM Club — API permissions
-- =============================================================== grants
-- Only signed-in users may call the API; each function checks the role itself.
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.club_catalog() to anon;
alter default privileges in schema public revoke execute on functions from public, anon;
