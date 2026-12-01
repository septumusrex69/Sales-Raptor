-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clerk_commission_runs(p_companies uuid[])
CREATE OR REPLACE FUNCTION public.clerk_commission_runs(p_companies uuid[])
 RETURNS TABLE(run_id uuid, company_id uuid, period_start date, period_end date, status text, invoice_number text, net_payover numeric, carried_in numeric, approved_on date, settled_on date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_capability('people.pay') then
    raise exception 'Pay is not yours to see.' using errcode = '42501';
  end if;
  if not (public.has_capability('finance.view') or public.has_capability('business.view')) then
    raise exception 'The payover runs are read from the trust or business books, and you hold neither tick.'
      using errcode = '42501';
  end if;
  return query
  select r.id, r.company_id, r.period_start, r.period_end, r.status, r.invoice_number,
         r.net_payover, r.carried_in,
         (r.approved_at at time zone 'Africa/Johannesburg')::date,
         b.received_on
    from public.payover_runs r
    left join public.client_business_receipts b on b.id = r.settled_direct_receipt_id
   where r.company_id = any (p_companies)
     and r.status <> 'void'
   order by r.company_id, r.period_start;
end $function$;
