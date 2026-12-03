-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-03 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- demand_letters_paid(p_company uuid)
CREATE OR REPLACE FUNCTION public.demand_letters_paid(p_company uuid)
 RETURNS TABLE(paid integer, used integer, available integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with p as (
    select coalesce(sum(trunc(l.quantity)), 0)::integer as n
      from public.client_quotes q
      join public.client_charges c on c.id = q.charge_id
      join public.client_quote_lines l on l.quote_id = q.id and l.kind = 'letter_of_demand'
     where q.company_id = p_company and q.status = 'invoiced'
       and c.cancelled_at is null and c.paid_at is not null
  ), u as (
    select count(*)::integer as n from public.demand_letter_claims where company_id = p_company
  )
  select p.n, u.n, greatest(p.n - u.n, 0) from p, u
   where public.has_capability('client.view')
$function$;
