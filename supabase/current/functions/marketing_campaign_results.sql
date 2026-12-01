-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_campaign_results()
CREATE OR REPLACE FUNCTION public.marketing_campaign_results()
 RETURNS TABLE(campaign_id uuid, total integer, queued integer, accepted integer, failed integer, skipped integer, delivered integer, delayed integer, bounced integer, complained integer, opened integer, clicked integer, unsubscribed integer, opted_in integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select s.campaign_id, count(*)::int,
         count(*) filter (where s.state in ('queued', 'sending'))::int,
         count(*) filter (where s.resend_id is not null and s.state in ('sent', 'bounced', 'complained'))::int,
         count(*) filter (where s.state = 'failed')::int,
         count(*) filter (where s.state = 'skipped')::int,
         count(*) filter (where s.delivered_at is not null and s.state <> 'bounced')::int,
         count(*) filter (where s.delayed_at is not null and s.delivered_at is null and s.state = 'sent')::int,
         count(*) filter (where s.state = 'bounced')::int,
         count(*) filter (where s.state = 'complained')::int,
         count(*) filter (where s.first_opened_at is not null)::int,
         count(*) filter (where s.first_clicked_at is not null)::int,
         count(*) filter (where s.unsubscribed_at is not null)::int,
         count(*) filter (where s.opted_in_at is not null)::int
    from public.marketing_sends s
   group by s.campaign_id
$function$;
