-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- call_campaigns_expire(p_campaign uuid, p_by uuid)
CREATE OR REPLACE FUNCTION public.call_campaigns_expire(p_campaign uuid DEFAULT NULL::uuid, p_by uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_n integer;
begin
  update public.diary_entries d
     set state = 'cancelled', outcome = coalesce(d.outcome, 'Campaign ended before it was worked')
    from public.campaigns c
   where d.campaign_id = c.id and d.state = 'open'
     and (case when p_campaign is null then c.ends_on < public.raptor_today() else c.id = p_campaign end);
  get diagnostics v_n = row_count;
  update public.campaigns c set status = 'finished', finished_at = coalesce(finished_at, now())
   where c.channel = 'call' and c.status = 'sending' and p_campaign is null and c.ends_on < public.raptor_today();
  return v_n;
end $function$;
