-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_draft_row_value(p_row_id uuid, p_key text, p_value text)
CREATE OR REPLACE FUNCTION public.set_draft_row_value(p_row_id uuid, p_key text, p_value text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  update public.handover_draft_rows
     set values = values || jsonb_build_object(p_key, nullif(btrim(p_value), ''))
   where id = p_row_id;
end $function$;
