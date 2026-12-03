-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- section_129_version()
CREATE OR REPLACE FUNCTION public.section_129_version()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select v.id
    from public.workflow_versions v
   where v.state = 'active' and v.trigger_kind = 'by_hand'
     and exists (select 1 from public.workflow_nodes n where n.version_id = v.id and n.statutory)
   order by v.published_at desc nulls last, v.created_at desc
   limit 1
$function$;
