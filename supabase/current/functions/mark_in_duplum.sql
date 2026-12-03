-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_in_duplum()
CREATE OR REPLACE FUNCTION public.mark_in_duplum()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_account uuid := coalesce(new.account_id, old.account_id);
begin
  if v_account is not null and public.in_duplum_reached(v_account) then
    update public.debtor_accounts set in_duplum = true
     where id = v_account and in_duplum is distinct from true;
  end if;
  return null;
end $function$;
