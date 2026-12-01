-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- campaign_counts(p_ids uuid[])
CREATE OR REPLACE FUNCTION public.campaign_counts(p_ids uuid[])
 RETURNS TABLE(campaign_id uuid, pending integer, sending integer, sent integer, skipped integer, failed integer, cancelled integer, fees numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select x.campaign_id, sum(x.pending)::int, sum(x.sending)::int, sum(x.sent)::int, sum(x.skipped)::int,
         sum(x.failed)::int, sum(x.cancelled)::int, sum(x.fees)
    from (
      select m.campaign_id,
             count(*) filter (where m.state = 'pending') as pending,
             count(*) filter (where m.state = 'sending') as sending,
             count(*) filter (where m.state = 'sent') as sent,
             count(*) filter (where m.state = 'skipped') as skipped,
             count(*) filter (where m.state = 'failed') as failed,
             count(*) filter (where m.state = 'cancelled') as cancelled,
             coalesce(sum(m.fee_excl_vat) filter (where m.state = 'sent'), 0) as fees
        from public.campaign_messages m
       where m.campaign_id = any(p_ids)
       group by m.campaign_id
      union all
      select d.campaign_id,
             count(*) filter (where d.state = 'open'),
             0,
             count(*) filter (where d.state = 'done'),
             0, 0,
             count(*) filter (where d.state = 'cancelled'),
             0
        from public.diary_entries d
       where d.campaign_id = any(p_ids)
       group by d.campaign_id
    ) x
   group by x.campaign_id
$function$;
