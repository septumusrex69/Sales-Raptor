-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_hand_out(p_company uuid)
CREATE OR REPLACE FUNCTION public.may_hand_out(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select public.has_capability('book.hand_out') or public.may_load_accounts(p_company)
$function$;
