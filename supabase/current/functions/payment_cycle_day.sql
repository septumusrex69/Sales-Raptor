-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_cycle_day(p account_payments)
CREATE OR REPLACE FUNCTION public.payment_cycle_day(p account_payments)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    case when p.cycle_test_on is not null and exists (select 1 from public.deployment where kind = 'staging')
         then p.cycle_test_on end,
    case when coalesce(p.paid_to_client, false) and public.ptc_cycle_on_capture()
         then coalesce(p.captured_on, (p.created_at at time zone 'Africa/Johannesburg')::date)
         else (p.received_at at time zone 'Africa/Johannesburg')::date end)
$function$;
