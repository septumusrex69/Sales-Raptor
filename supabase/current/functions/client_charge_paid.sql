-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_charge_paid(p_charge uuid)
CREATE OR REPLACE FUNCTION public.client_charge_paid(p_charge uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select coalesce(sum(amount), 0) from public.client_payment_applications where client_charge_id = p_charge $function$;
