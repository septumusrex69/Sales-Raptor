-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_balances()
CREATE OR REPLACE FUNCTION public.client_balances()
 RETURNS TABLE(company_id uuid, client text, code text, in_trust numeric, charges_due numeric, net numeric, last_paid_on date, last_paid numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with t as (
    select company_id, sum(amount) as bal from public.trust_creditor_entries
     where party = 'client' and company_id is not null group by company_id
  ),
  ch as (
    select c.company_id, sum(c.amount + c.vat - case when c.settlement = 'invoice' then public.client_charge_paid(c.id) else 0 end) as due
      from public.client_charges c
      left join public.payover_runs r on r.id = c.payover_run_id
     where c.cancelled_at is null
       and ((c.settlement = 'set_off' and (c.payover_run_id is null or r.status not in ('approved', 'sent', 'paid')))
         or (c.settlement = 'invoice' and c.paid_at is null))
     group by c.company_id
  ),
  lp as (
    select distinct on (company_id) company_id,
           (paid_at at time zone 'Africa/Johannesburg')::date as on_day, net_payover
      from public.payover_runs where paid_at is not null
     order by company_id, paid_at desc
  ),
  who as (select company_id from t union select company_id from ch)
  select w.company_id, co.name, co.code,
         coalesce(t.bal, 0), coalesce(ch.due, 0), coalesce(t.bal, 0) - coalesce(ch.due, 0),
         lp.on_day, lp.net_payover
    from who w
    join public.companies co on co.id = w.company_id
    left join t on t.company_id = w.company_id
    left join ch on ch.company_id = w.company_id
    left join lp on lp.company_id = w.company_id
   where public.has_capability('finance.view') or public.has_capability('business.view')
   order by coalesce(t.bal, 0) - coalesce(ch.due, 0), co.name
$function$;
