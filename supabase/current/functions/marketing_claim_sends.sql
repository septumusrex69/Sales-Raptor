-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_claim_sends(p_limit integer, p_campaign uuid)
CREATE OR REPLACE FUNCTION public.marketing_claim_sends(p_limit integer, p_campaign uuid DEFAULT NULL::uuid)
 RETURNS SETOF marketing_sends
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  update public.marketing_sends s
     set state = 'sending', claimed_at = now(), attempts = s.attempts + 1, updated_at = now()
   where s.id in (
     select x.id from public.marketing_sends x
       join public.marketing_campaigns c on c.id = x.campaign_id and c.status = 'sending'
      where (p_campaign is null or x.campaign_id = p_campaign)
        and (x.state = 'queued' or (x.state = 'sending' and x.claimed_at < now() - interval '15 minutes'))
      order by x.created_at, x.id
      limit greatest(1, least(coalesce(p_limit, 100), 100))
      for update of x skip locked)
  returning s.*;
$function$;
