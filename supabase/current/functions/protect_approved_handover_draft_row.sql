-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_approved_handover_draft_row()
CREATE OR REPLACE FUNCTION public.protect_approved_handover_draft_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if (select state from public.handover_drafts where id = old.draft_id) = 'approved' then
    return old;
  end if;
  new.updated_at := now();
  return new;
end $function$;
