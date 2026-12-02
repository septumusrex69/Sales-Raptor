-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_account(p_company uuid)
CREATE OR REPLACE FUNCTION public.client_account(p_company uuid)
 RETURNS TABLE(entry_on date, sort_at timestamp with time zone, kind text, description text, reference text, amount numeric, balance numeric, run_id uuid, charge_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with entries as (
    /* THE PAYOVER AS IT WAS BEFORE ANY CHARGE CAME OFF IT. The firm's own sequence names the two
       separately -- "payover due to client" and then "withdrawal fee subtracted from payover" --
       so the gross is shown and the charge is its own line. net_payover already has the charge
       taken off, which is why it is added back here and deducted again below. */
    select (r.approved_at at time zone 'Africa/Johannesburg')::date as entry_on,
           r.approved_at as sort_at, 'payover_due' as kind,
           'Payover due to client' as description, r.invoice_number as reference,
           r.net_payover + r.charges_set_off as amount, r.id as run_id, null::uuid as charge_id
      from public.payover_runs r
     where r.company_id = p_company and r.status in ('approved','sent','paid')

    union all
    select (r.approved_at at time zone 'Africa/Johannesburg')::date, r.approved_at + interval '1 second',
           'charge_set_off', c.description, r.invoice_number,
           -(c.amount + c.vat), r.id, c.id
      from public.client_charges c
      join public.payover_runs r on r.id = c.payover_run_id
     where c.company_id = p_company and c.cancelled_at is null
       and r.status in ('approved','sent','paid')

    union all
    select (r.paid_at at time zone 'Africa/Johannesburg')::date, r.paid_at,
           'payover_paid', 'Payover paid to client',
           coalesce(r.eft_reference, r.invoice_number), -r.net_payover, r.id, null::uuid
      from public.payover_runs r
     where r.company_id = p_company and r.paid_at is not null

    union all
    select c.raised_on, c.raised_on::timestamptz, 'invoice_raised', c.description,
           c.invoice_number, -(c.amount + c.vat), null::uuid, c.id
      from public.client_charges c
     where c.company_id = p_company and c.settlement = 'invoice'
       and c.cancelled_at is null

    union all
    select (c.paid_at at time zone 'Africa/Johannesburg')::date, c.paid_at,
           'invoice_paid', 'Invoice paid by client', c.paid_reference,
           c.amount + c.vat, null::uuid, c.id
      from public.client_charges c
     where c.company_id = p_company and c.paid_at is not null and c.cancelled_at is null
  )
  select e.entry_on, e.sort_at, e.kind, e.description, e.reference, e.amount,
         sum(e.amount) over (order by e.sort_at, e.kind
                             rows between unbounded preceding and current row) as balance,
         e.run_id, e.charge_id
    from entries e
   where public.has_capability('finance.view')
   order by e.sort_at, e.kind
$function$;
