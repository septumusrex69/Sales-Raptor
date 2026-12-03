-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_sender_today(p_sender text)
CREATE OR REPLACE FUNCTION public.marketing_sender_today(p_sender text)
 RETURNS TABLE(used integer, first_sent_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    (select count(*)::int from public.marketing_sends s
      where s.sender = p_sender and s.state in ('sending', 'sent', 'bounced', 'complained')
        and (coalesce(s.sent_at, s.claimed_at) at time zone 'Africa/Johannesburg')::date
            = (now() at time zone 'Africa/Johannesburg')::date),
    (select min(s.sent_at) from public.marketing_sends s where s.sender = p_sender and s.sent_at is not null)
$function$;
