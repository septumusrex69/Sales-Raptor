-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_results_due(p_now timestamp with time zone)
CREATE OR REPLACE FUNCTION public.marketing_results_due(p_now timestamp with time zone DEFAULT raptor_now())
 RETURNS TABLE(campaign_id uuid, name text, finished_at timestamp with time zone, recipients text[])
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select c.id, c.name, c.finished_at, st.recipients
    from public.marketing_campaigns c
    cross join public.marketing_results_settings st
   where st.enabled and cardinality(st.recipients) > 0
     and c.status = 'sent' and c.finished_at is not null and c.results_sent_at is null
     and c.finished_at + make_interval(hours => st.after_hours) <= p_now
   order by c.finished_at
$function$;
