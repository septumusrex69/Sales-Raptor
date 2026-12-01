-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- collections_share(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.collections_share(p_from date, p_to date)
 RETURNS TABLE(company_id uuid, company_name text, collected numeric, ours numeric, vat numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with col as (
    select a.company_id, sum(p.amount) as collected
      from public.account_payments p
      join public.debtor_accounts a on a.id = p.account_id
     where (coalesce(p.approved_at, p.received_at) at time zone 'Africa/Johannesburg')::date between p_from and p_to
       and p.reversed_at is null and p.rejected_at is null and p.returned_unpaid_on is null
     group by a.company_id
  ), earned as (
    select b.company_id, b.company_name, b.interest + b.costs + b.commission as ours, b.commission_vat as vat
      from public.business_income(p_from, p_to) b
     where b.company_id is not null
  )
  select coalesce(c.company_id, e.company_id), coalesce(co.name, e.company_name),
         coalesce(c.collected, 0), coalesce(e.ours, 0), coalesce(e.vat, 0)
    from col c
    full join earned e on e.company_id = c.company_id
    left join public.companies co on co.id = coalesce(c.company_id, e.company_id)
   where public.has_capability('business.income')
     and coalesce(c.company_id, e.company_id) is not null
   order by 3 desc, 2
$function$;
