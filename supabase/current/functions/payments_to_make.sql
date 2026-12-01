-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_to_make()
CREATE OR REPLACE FUNCTION public.payments_to_make()
 RETURNS TABLE(kind text, id uuid, payee text, amount numeric, reference text, status text, due_on date, since timestamp with time zone, detail text, company_id uuid, account_id uuid, case_number text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 'payover', r.id, coalesce(c.name, 'Client'), r.net_payover,
         public.payment_out_reference('payover', r.invoice_number),
         /* SCHEDULED: approved, before its payout day and not released early (11 Oct). It is
            listed so the month ahead can be seen, and it is not yet a payment to make. */
         case when r.status = 'approved' and r.released_at is null
                   and public.raptor_today() < public.payover_pays_on(r.period_end)
              then 'scheduled' else r.status end,
         /* THE DAY IT IS DUE: the 11th, payover_lag_months after the cycle closed on the 10th. */
         (r.period_end + make_interval(months => coalesce(f.payover_lag_months, 1)))::date + 1,
         coalesce(r.sent_at, r.approved_at), nullif(btrim(coalesce(c.banking_details, '')), ''),
         r.company_id, null::uuid, r.invoice_number
    from public.payover_runs r
    left join public.companies c on c.id = r.company_id
    left join public.firm_settings f on true
   where public.has_capability('finance.view') and r.status in ('approved', 'sent')
     and r.net_payover > 0
  union all
  select 'refund', o.id, o.payable_to, o.amount,
         public.payment_out_reference('refund', coalesce(d.case_number, d.account_number)), 'due',
         null::date, o.instructed_at, o.reason, d.company_id, o.account_id, d.case_number
    from public.trust_payments_out o
    left join public.debtor_accounts d on d.id = o.account_id
   where public.has_capability('finance.view') and o.paid_at is null and o.cancelled_at is null
   order by 7 nulls last, 8
$function$;
