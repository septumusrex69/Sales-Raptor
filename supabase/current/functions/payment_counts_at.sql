-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payment_counts_at(p account_payments)
CREATE OR REPLACE FUNCTION public.payment_counts_at(p account_payments)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select case when public.payment_cycle_day(p) = (p.received_at at time zone 'Africa/Johannesburg')::date
              then p.received_at
              else (public.payment_cycle_day(p)::timestamp + time '12:00') at time zone 'Africa/Johannesburg' end
$function$;
