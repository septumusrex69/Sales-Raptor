-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_ledger(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_ledger(p_company uuid)
 RETURNS TABLE(entry_on date, sort_at timestamp with time zone, kind text, description text, reference text, case_number text, amount numeric, balance numeric, run_id uuid, charge_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with lines as (
    select (e.entry_at at time zone 'Africa/Johannesburg')::date as entry_on, e.entry_at as sort_at,
           case when e.reason like 'Paid to the business account%' then 'paid_direct'
                when e.reason like 'Payment reversed:%' then 'reversal'
                when e.reason like 'Re-split:%' then 're_split'
                when e.reason like 'Payover % paid to the client' then 'payover_paid'
                when e.reason like 'Charges set off%' then 'set_off'
                when e.reason like 'Overpayment released%' then 'released'
                when e.amount < 0 then 'owed'
                else 'held' end as kind,
           e.reason as description, r.invoice_number as reference, d.case_number,
           e.amount + case when e.reason like 'Charges set off%' then coalesce((
               select sum(b.amount + b.vat) from public.client_charges b
                where b.payover_run_id = e.payover_run_id and b.kind = 'brought_forward'), 0)
             else 0 end as amount,
           r.id as run_id, null::uuid as charge_id
      from public.trust_creditor_entries e
      left join public.payment_allocations pa on pa.id = e.allocation_id
      left join public.payover_runs r on r.id = coalesce(e.payover_run_id,
             case when e.reason like 'Payment reversed:%' then pa.reversal_carried_run_id
                  else pa.payover_run_id end)
      left join public.debtor_accounts d on d.id = e.account_id
     where e.party = 'client' and e.company_id = p_company
    union all
    select c.raised_on, c.raised_on::timestamp at time zone 'Africa/Johannesburg', 'brought_forward',
           c.description, r.invoice_number, null::text, -(c.amount + c.vat), r.id, c.id
      from public.client_charges c
      left join public.payover_runs r on r.id = c.payover_run_id
                                      and r.status in ('approved', 'sent', 'paid')
     where c.company_id = p_company and c.cancelled_at is null and c.kind = 'brought_forward'
    union all
    select c.raised_on, c.raised_on::timestamptz + interval '12 hours', 'charge_pending',
           c.description || ' (comes off the next payover)', null, d.case_number,
           -(c.amount + c.vat), null, c.id
      from public.client_charges c
      left join public.payover_runs r on r.id = c.payover_run_id
      left join public.debtor_accounts d on d.id = c.account_id
     where c.company_id = p_company and c.cancelled_at is null and c.settlement = 'set_off'
       and c.kind <> 'brought_forward'
       and (c.payover_run_id is null or r.status not in ('approved', 'sent', 'paid'))
    union all
    select c.raised_on, c.raised_on::timestamptz + interval '12 hours', 'invoice_raised',
           c.description, c.invoice_number, d.case_number, -(c.amount + c.vat), null, c.id
      from public.client_charges c
      left join public.debtor_accounts d on d.id = c.account_id
     where c.company_id = p_company and c.cancelled_at is null and c.settlement = 'invoice'
    union all
    select (c.paid_at at time zone 'Africa/Johannesburg')::date, c.paid_at, 'invoice_paid',
           'Invoice paid by the client', coalesce(c.paid_reference, c.invoice_number), d.case_number,
           c.amount + c.vat, null, c.id
      from public.client_charges c
      left join public.debtor_accounts d on d.id = c.account_id
     where c.company_id = p_company and c.cancelled_at is null and c.settlement = 'invoice'
       and c.paid_at is not null
       and not exists (select 1 from public.client_payment_applications x where x.client_charge_id = c.id)
    union all
    select x_r.received_on, x_r.received_on::timestamptz + interval '13 hours', 'invoice_paid',
           'Paid by the client against ' || coalesce(c.invoice_number, 'an invoice'),
           x_r.reference, d.case_number, x.amount, null, c.id
      from public.client_payment_applications x
      join public.client_business_receipts x_r on x_r.id = x.receipt_id
      join public.client_charges c on c.id = x.client_charge_id
      left join public.debtor_accounts d on d.id = c.account_id
     where c.company_id = p_company
  )
  select l.entry_on, l.sort_at, l.kind, l.description, l.reference, l.case_number, l.amount,
         sum(l.amount) over (order by l.sort_at, l.kind rows between unbounded preceding and current row),
         l.run_id, l.charge_id
    from lines l
   where (public.has_capability('finance.view') or public.has_capability('business.view'))
     and not (l.kind = 'set_off' and l.amount = 0)
   order by l.sort_at, l.kind
$function$;
