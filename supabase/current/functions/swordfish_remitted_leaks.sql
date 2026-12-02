-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- swordfish_remitted_leaks()
CREATE OR REPLACE FUNCTION public.swordfish_remitted_leaks()
 RETURNS TABLE(allocations bigint, receipt_fees bigint, trust_entries bigint, engine_interest bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with r as (select id from account_payments where paid_over_in_swordfish),
  ra as (select a.id from payment_allocations a join r on r.id = a.payment_id)
  select
    (select count(*) from ra),
    (select count(*) from account_fees f join r on r.id = f.payment_id where f.source = 'raptor'),
    (select count(*) from trust_creditor_entries t
      where t.payment_id in (select id from r) or t.allocation_id in (select id from ra)),
    (select count(*) from account_interest_accruals i
      where i.source = 'engine'
        and not exists (
          select 1 from payment_allocations a join account_payments p on p.id = a.payment_id
           where a.account_id = i.account_id and not p.paid_over_in_swordfish))
$function$;
