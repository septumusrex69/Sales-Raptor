-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- collector_daily(p_user uuid, p_from timestamp with time zone, p_to timestamp with time zone)
CREATE OR REPLACE FUNCTION public.collector_daily(p_user uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS TABLE(on_day date, collected numeric, payments integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    public.payment_cycle_day(p) as on_day,
    sum(p.amount) as collected,
    count(*)::integer as payments
  from public.account_payments p
  cross join lateral (
    select dh.user_id
      from public.account_desk_history dh
     where dh.account_id = p.account_id
       and dh.effective_from <= p.received_at
     order by dh.effective_from desc
     limit 1
  ) h
  where p.reversed_at is null
    and public.payment_counts_at(p) >= p_from and public.payment_counts_at(p) < p_to and p.source not in ('moved', 'correction') and p.rejected_at is null and not p.is_demo
    and h.user_id is not null
    and (p_user is null or h.user_id = p_user)
  group by 1
  order by 1;
$function$;
