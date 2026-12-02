-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- sync_account_diary_date()
CREATE OR REPLACE FUNCTION public.sync_account_diary_date()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  target uuid := coalesce(new.account_id, old.account_id);
begin
  update public.debtor_accounts
     set diary_date = (
       select min(due_on) from public.diary_entries
        where account_id = target and state = 'open' and kind <> 'campaign'
     )
   where id = target;
  return null;
end;
$function$;
