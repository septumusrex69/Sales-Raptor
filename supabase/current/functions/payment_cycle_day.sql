-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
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
    /* AN IMPORTED TRUST RECEIPT RUNS ON SWORDFISH'S IMPORT DATE (Raptor H23, 10 Dec). Stephan, with Swordfish's own
       remittance beside Raptor's: "can you make the trust payments also work on the import date as well". That
       remittance (payments 20 Sep - 10 Oct) carries receipts banked Friday 18 Sep and none banked Friday 9 Oct:
       Swordfish remits a receipt in the cycle it was CAPTURED, and a run built on bank dates can never agree with
       it. Only a receipt that came from Swordfish and is Raptor's to remit; one Swordfish paid over keeps its bank
       day (it is on no run, and the collectors' figures count it there), and a receipt captured in Raptor is
       untouched -- its bank day, as Stephan ruled on 8 Nov. Never earlier than the day the money moved. */
    case when p.source = 'swordfish' and not coalesce(p.paid_to_client, false) and not coalesce(p.paid_over_in_swordfish, false)
              and p.captured_on is not null
         then greatest(p.captured_on, (p.received_at at time zone 'Africa/Johannesburg')::date) end,
    case when coalesce(p.paid_to_client, false) and public.ptc_cycle_on_capture()
         then coalesce(p.captured_on, (p.created_at at time zone 'Africa/Johannesburg')::date)
         else (p.received_at at time zone 'Africa/Johannesburg')::date end)
$function$;
