-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- swordfish_holding_figures()
CREATE OR REPLACE FUNCTION public.swordfish_holding_figures()
 RETURNS TABLE(amount numeric, as_at date, paid_out numeric, payovers numeric, drawings numeric, lines integer, left_over numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with h as (select s.amount from public.swordfish_holding s where s.id),
  f as (select trust_account_number, trust_opening_date from public.firm_settings where id = true),
  gone as (
    select coalesce(sum(-l.amount), 0) as paid,
           coalesce(sum(-l.amount) filter (where l.swordfish_kind = 'payover'), 0) as payovers,
           coalesce(sum(-l.amount) filter (where l.swordfish_kind = 'drawing'), 0) as drawings,
           count(l.id)::integer as n
      from f join public.bank_statement_lines l
        on l.bank_account = f.trust_account_number
       and (f.trust_opening_date is null or l.txn_date > f.trust_opening_date)
     where l.swordfish_kind is not null and l.allocation_kind = 'other'
  )
  select h.amount, f.trust_opening_date, g.paid, g.payovers, g.drawings, g.n, round(h.amount - g.paid, 2)
    from h cross join f cross join gone g
$function$;
