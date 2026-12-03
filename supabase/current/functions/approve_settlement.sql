-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_settlement(p_id uuid, p_expires_on date, p_evidence text, p_amount numeric)
CREATE OR REPLACE FUNCTION public.approve_settlement(p_id uuid, p_expires_on date, p_evidence text, p_amount numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  raise exception 'Reload the page: approving a settlement now needs the client''s email pinned or the document uploaded.'
    using errcode = '22023';
end
$function$;
