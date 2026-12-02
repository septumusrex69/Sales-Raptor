-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_claim(p_campaign uuid, p_limit integer)
CREATE OR REPLACE FUNCTION public.campaign_claim(p_campaign uuid, p_limit integer)
 RETURNS SETOF campaign_messages
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  update public.campaign_messages
     set state = 'failed', updated_at = now(),
         reason = 'Interrupted while sending: it may or may not have gone. Check the account before sending anything again.'
   where campaign_id = p_campaign and state = 'sending' and claimed_at < now() - interval '10 minutes';

  return query
  update public.campaign_messages m
     set state = 'sending', claimed_at = now(), updated_at = now()
   where m.id in (
     select x.id from public.campaign_messages x
      where x.campaign_id = p_campaign and x.state = 'pending'
        and exists (select 1 from public.campaigns c where c.id = p_campaign and c.status = 'sending')
      order by x.created_at, x.id
      limit greatest(1, least(coalesce(p_limit, 1), 100))
      for update skip locked)
  returning m.*;
end $function$;
