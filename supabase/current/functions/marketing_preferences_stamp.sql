-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_preferences_stamp()
CREATE OR REPLACE FUNCTION public.marketing_preferences_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  new.changed_at := now();
  new.changed_by := auth.uid();
  insert into public.marketing_preference_history (email, status, how, reason, campaign_id, changed_at, changed_by)
  values (new.email, new.status, new.how, new.reason, new.campaign_id, new.changed_at, new.changed_by);
  return new;
end $function$;
