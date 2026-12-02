-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_run_payments(p_run uuid)
CREATE OR REPLACE FUNCTION public.payover_run_payments(p_run uuid)
 RETURNS TABLE(line_id uuid, allocation_id uuid, payment_id uuid, account_id uuid, case_number text, client_reference text, debtor text, line_kind text, paid_to_client boolean, received_at timestamp with time zone, captured_at timestamp with time zone, payment_amount numeric, receipt_fee numeric, to_interest numeric, to_costs numeric, to_capital numeric, commission numeric, commission_vat numeric, to_client numeric, due_to_bf numeric, excess_credit numeric, needs_rate boolean, capital_after numeric, carried_amount numeric, late_capture boolean, account_status text, handover_date date, capital_handed_over numeric, paid_in_full boolean, excess_disposal text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.allocation_id, a.payment_id, l.account_id,
         d.case_number, d.client_reference,
         public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
         l.line_kind, l.paid_to_client,
         p.received_at, p.created_at,
         l.payment_amount,
         coalesce(a.receipt_fee_excl, 0) + coalesce(a.receipt_fee_vat, 0),
         l.to_interest, l.to_costs, l.to_capital,
         l.commission, l.commission_vat,
         coalesce(a.to_client, 0), coalesce(a.due_to_bf, 0),
         l.excess_credit, l.needs_rate,
         coalesce(a.capital_after, 0), l.carried_amount,
         /* CAPTURED AFTER THE PREVIOUS CUT-OFF: older than the period it is paid over in, which
            the old report showed with no explanation at all. */
         coalesce(l.late, false),
         d.status, d.handover_date, d.capital_handed_over,
         coalesce(a.capital_after, coalesce(d.capital_outstanding, 0)) <= 0,
         /* WHAT WAS DECIDED ABOUT AN OVERPAYMENT on this line, so the client's advice can name a
            released one (the firm, 8 Oct): "there was an overpayment ... and that's being paid
            over to you directly without any commission". */
         a.excess_disposal
    from public.payover_run_lines l
    join public.payover_runs r on r.id = l.run_id
    left join public.payment_allocations a on a.id = l.allocation_id
    left join public.account_payments p on p.id = a.payment_id
    left join public.debtor_accounts d on d.id = l.account_id
   where l.run_id = p_run
     and public.has_capability('finance.view')
   order by coalesce(d.debtor_surname, ''), p.received_at, l.id
$function$;
