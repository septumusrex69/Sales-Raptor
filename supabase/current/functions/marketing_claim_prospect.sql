-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_claim_prospect(p_campaign uuid, p_sender text, p_cap integer, p_limit integer)
CREATE OR REPLACE FUNCTION public.marketing_claim_prospect(p_campaign uuid, p_sender text, p_cap integer, p_limit integer)
 RETURNS SETOF marketing_sends
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_used integer;
  v_take integer;
begin
  perform pg_advisory_xact_lock(hashtext('marketing-sender:' || p_sender));
  select t.used into v_used from public.marketing_sender_today(p_sender) t;
  v_take := least(greatest(coalesce(p_limit, 100), 1), 100, greatest(coalesce(p_cap, 0) - coalesce(v_used, 0), 0));
  if v_take <= 0 then
    return;
  end if;
  return query
  update public.marketing_sends s
     set state = 'sending', claimed_at = now(), attempts = s.attempts + 1, updated_at = now(), sender = p_sender
   where s.id in (
     select x.id from public.marketing_sends x
       join public.marketing_campaigns c on c.id = x.campaign_id and c.status = 'sending'
      where x.campaign_id = p_campaign
        and (x.state = 'queued' or (x.state = 'sending' and x.claimed_at < now() - interval '15 minutes'))
      order by x.created_at, x.id
      limit v_take
      for update of x skip locked)
  returning s.*;
end $function$;
