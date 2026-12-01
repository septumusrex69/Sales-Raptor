-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- finance_capabilities()
CREATE OR REPLACE FUNCTION public.finance_capabilities()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select array['finance.view', 'business.view', 'business.income', 'people.pay',
               'payment.approve', 'payment.reverse', 'payment.move', 'payover.approve', 'payover.pay']
$function$;
