-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- assign_case_number()
CREATE OR REPLACE FUNCTION public.assign_case_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.case_number is null or btrim(new.case_number) = '' then
    new.case_number := public.next_case_number(new.company_id, new.account_number);
  end if;
  return new;
end $function$;
