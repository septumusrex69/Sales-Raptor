-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- business_month(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.business_month(p_from date, p_to date)
 RETURNS TABLE(earned numeric, drawn numeric, still_in_trust numeric, invoiced numeric, invoices_paid numeric, owed_by_clients numeric, expenses numeric, expenses_vat numeric, made numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with firm as (
    select coalesce(sum(amount) filter (where public.firm_entry_kind(reason) not in ('drawing', 'charge_recovered', 'bank_charge', 'transfer_in')), 0) as earned,
           coalesce(-sum(amount) filter (where public.firm_entry_kind(reason) = 'drawing'), 0) as drawn,
           coalesce(-sum(amount) filter (where public.firm_entry_kind(reason) = 'bank_charge'), 0) as bank_charges
      from public.trust_creditor_entries
     where party = 'firm'
       and (entry_at at time zone 'Africa/Johannesburg')::date between p_from and p_to
  ),
  held as (
    select coalesce(sum(amount), 0) as bal from public.trust_creditor_entries where party = 'firm'
  ),
  charges as (
    select coalesce(sum(amount + vat) filter (where cancelled_at is null), 0) as invoiced,
           coalesce(sum(amount + vat) filter (where cancelled_at is null and paid_at is not null), 0) as paid
      from public.client_charges
     where raised_on between p_from and p_to
       /* S10: billed in Swordfish, so not invoiced again on the cut-over day. */
       and kind <> 'brought_forward'
  ),
  owing as (
    select coalesce(sum(amount + vat), 0) as bal from public.client_charges
     where cancelled_at is null and paid_at is null
       /* S10: a brought-forward CREDIT is owed to the client, not by them. */
       and amount > 0
  ),
  spent as (
    select coalesce(sum(amount), 0) as ex, coalesce(sum(vat), 0) as vat
      from public.business_expenses
     where cancelled_at is null and incurred_on between p_from and p_to
  )
  select f.earned, f.drawn, h.bal, c.invoiced, c.paid, o.bal, s.ex, s.vat,
         f.earned + c.invoiced - s.ex - f.bank_charges
    from firm f, held h, charges c, owing o, spent s
   where public.has_capability('business.view')
$function$;
