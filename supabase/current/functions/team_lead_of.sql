-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- team_lead_of(p_user uuid)
CREATE OR REPLACE FUNCTION public.team_lead_of(p_user uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select t.lead_id from public.profiles p join public.teams t on t.id = p.team_id where p.id = p_user
$function$;
