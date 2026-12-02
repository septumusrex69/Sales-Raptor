-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- receipts_on_file(p_account uuid)
CREATE OR REPLACE FUNCTION public.receipts_on_file(p_account uuid)
 RETURNS TABLE(id uuid, received_at timestamp with time zone, amount numeric, paid_to_client boolean, paid_over_in_swordfish boolean, run_invoice text, run_status text, on_run boolean, to_client numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id, p.received_at, p.amount, p.paid_to_client, p.paid_over_in_swordfish,
         r.invoice_number, r.status, a.payover_run_id is not null,
         case when public.has_capability('finance.view') then coalesce(a.to_client, 0) end
    from public.account_payments p
    left join lateral (
      select x.payover_run_id, x.to_client from public.payment_allocations x
       where x.payment_id = p.id and x.status is distinct from 'reversed'
       order by x.computed_at desc nulls last limit 1) a on true
    left join public.payover_runs r on r.id = a.payover_run_id
   where (public.has_capability('finance.view') or public.may_close_account(p_account))
     and p.account_id = p_account and p.approved_at is not null and p.source <> 'correction'
     and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
   order by p.received_at, p.id
$function$;
