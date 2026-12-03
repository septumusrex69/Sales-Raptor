-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_approved_handover_draft()
CREATE OR REPLACE FUNCTION public.protect_approved_handover_draft()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if old.state = 'approved' then
    -- Silently put back, like protect_closed_diary_entries next door. It does not raise: the
    -- screen has no way to reach an approved draft, so anything arriving here is a mistake
    -- somewhere else and refusing it loudly would only move the mistake.
    return old;
  end if;
  new.updated_at := now();
  return new;
end $function$;
