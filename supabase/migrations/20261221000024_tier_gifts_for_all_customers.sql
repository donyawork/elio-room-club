-- Tier gifts belong to the salon record, with or without an app account: issue them for everyone.
-- (The live database had a version of admin_dashboard / admin_import that limited this to confirmed app
--  accounts; the repo files 21/23 already contain the final form, this migration aligns the live copy.)
do $m$ declare d text; begin
  d := pg_get_functiondef('public.admin_dashboard()'::regprocedure);
  d := replace(d, ' and app_verified_at is not null', '');
  execute d;
  d := pg_get_functiondef('public.admin_import(text,jsonb,text)'::regprocedure);
  d := replace(d, 'if exists (select 1 from app.customers where id = x and app_verified_at is not null) then
        gifts := gifts + app.sync_tier_gifts(x);
      end if;', 'gifts := gifts + app.sync_tier_gifts(x);');
  execute d;
end $m$;
