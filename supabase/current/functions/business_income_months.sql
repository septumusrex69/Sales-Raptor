-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- business_income_months(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.business_income_months(p_from date, p_to date)
 RETURNS TABLE(month date, interest numeric, costs numeric, commission numeric, commission_vat numeric, credit_taken numeric, charges_raised numeric, bank_interest numeric, other numeric, total numeric, collected numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with months as (
    select m::date as m_start, (m + interval '1 month' - interval '1 day')::date as m_end
      from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
  )
  select mo.m_start,
         coalesce(sum(b.interest), 0), coalesce(sum(b.costs), 0), coalesce(sum(b.commission), 0),
         coalesce(sum(b.commission_vat), 0), coalesce(sum(b.credit_taken), 0),
         coalesce(sum(b.charges_raised), 0), coalesce(sum(b.bank_interest), 0),
         coalesce(sum(b.other), 0), coalesce(sum(b.total), 0),
         (select coalesce(sum(p.amount), 0)
            from public.account_payments p
           where (coalesce(p.approved_at, p.received_at) at time zone 'Africa/Johannesburg')::date between mo.m_start and mo.m_end
             and p.reversed_at is null and p.rejected_at is null and p.returned_unpaid_on is null
             and p.account_id is not null)
    from months mo
    left join lateral public.business_income(mo.m_start, mo.m_end) b on true
   where public.has_capability('business.income')
   group by mo.m_start, mo.m_end
   order by mo.m_start
$function$;
