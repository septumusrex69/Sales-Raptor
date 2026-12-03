-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- debtor_search_key(p_case text, p_account text, p_client_ref text, p_legacy text, p_swordfish text, p_id text, p_contacts text)
CREATE OR REPLACE FUNCTION public.debtor_search_key(p_case text, p_account text, p_client_ref text, p_legacy text, p_swordfish text, p_id text, p_contacts text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select lower(concat_ws(' ', p_case, p_account, p_client_ref, p_legacy, p_swordfish, p_id, p_contacts))
$function$;
