-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refresh_account_contact_search()
CREATE OR REPLACE FUNCTION public.refresh_account_contact_search()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_account uuid := coalesce(new.account_id, old.account_id);
begin
  update public.debtor_accounts
     set contact_search = public.account_contact_terms(v_account)
   where id = v_account
     and contact_search is distinct from public.account_contact_terms(v_account);
  if tg_op = 'UPDATE' and old.account_id is distinct from new.account_id then
    update public.debtor_accounts set contact_search = public.account_contact_terms(old.account_id) where id = old.account_id;
  end if;
  return null;
end
$function$;
