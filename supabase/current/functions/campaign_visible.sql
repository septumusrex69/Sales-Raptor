-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_visible(p_created_by uuid, p_team uuid)
CREATE OR REPLACE FUNCTION public.campaign_visible(p_created_by uuid, p_team uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.has_capability('campaign.run')
     and (public.current_user_role() = 'Administrator'
          or p_created_by = auth.uid()
          or (p_team is not null and p_team = (select p.team_id from public.profiles p where p.id = auth.uid())))
$function$;
