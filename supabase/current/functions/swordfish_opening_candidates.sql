-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- swordfish_opening_candidates(p_refs text[], p_as_at date)
CREATE OR REPLACE FUNCTION public.swordfish_opening_candidates(p_refs text[], p_as_at date DEFAULT NULL::date)
 RETURNS TABLE(reference text, account_id uuid, matches integer, swordfish_payments integer, swordfish_paid numeric, has_split boolean, opening_on date, capital_handed_over numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with refs as (select distinct upper(btrim(r)) as reference from unnest(coalesce(p_refs, array[]::text[])) r where btrim(coalesce(r, '')) <> ''),
  hit as (
    select r.reference, d.id, d.swordfish_opening_on, d.capital_handed_over,
           count(*) over (partition by r.reference) as matches
      from refs r
      join public.debtor_accounts d
        on upper(d.case_number) = r.reference or upper(d.swordfish_reference) = r.reference
  )
  select h.reference, h.id, h.matches::integer,
         coalesce(p.n, 0)::integer, coalesce(p.paid, 0)::numeric,
         exists (select 1 from public.payment_allocations a where a.account_id = h.id and a.status <> 'reversed'),
         h.swordfish_opening_on, coalesce(h.capital_handed_over, 0)::numeric
    from hit h
    left join lateral (
      select count(*) as n, sum(x.amount) as paid
        from public.account_payments x
       where x.account_id = h.id and x.paid_over_in_swordfish
         and x.reversed_at is null and x.rejected_at is null and not x.is_demo
         and (x.received_at at time zone 'Africa/Johannesburg')::date <= coalesce(p_as_at, public.raptor_today())
    ) p on true
   where public.current_user_role() = 'Administrator' and public.has_capability('finance.view')
$function$;
