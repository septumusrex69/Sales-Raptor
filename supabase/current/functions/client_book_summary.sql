-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_book_summary(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.client_book_summary(p_from date, p_to date)
 RETURNS TABLE(company_id uuid, name text, account_owner_id uuid, mandate_signed_at timestamp with time zone, first_handover date, last_handover date, accounts integer, capital numeric, collected numeric, period_accounts integer, period_capital numeric, value_band text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with acct as (
    select a.id, a.handover_date, a.capital_handed_over, coalesce(a.commission_rate, 0) as rate,
           coalesce(c.parent_company_id, c.id) as client
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
  ),
  pay as (
    select ac.client, p.amount, p.received_at::date as day, ac.rate
      from public.account_payments p
      join acct ac on ac.id = p.account_id
     where p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
       and p.approved_at is not null
  ),
  books as (
    select client, min(handover_date) as first_day, max(handover_date) as last_day,
           count(*)::integer as accounts, coalesce(sum(capital_handed_over), 0) as capital,
           (count(*) filter (where handover_date between p_from and p_to))::integer as period_accounts,
           coalesce(sum(capital_handed_over) filter (where handover_date between p_from and p_to), 0) as period_capital
      from acct group by client
  ),
  money as (
    select client, coalesce(sum(amount), 0) as collected,
           coalesce(sum(amount * rate) filter (where day > public.raptor_today() - 365), 0) as earned_12m
      from pay group by client
  ),
  rated as (
    select b.*, coalesce(m.collected, 0) as collected,
           coalesce(m.earned_12m, 0)
             / greatest(1, ((public.raptor_today() - greatest(b.first_day, public.raptor_today() - 365)) / 30.4)::numeric) as per_month
      from books b left join money m on m.client = b.client
  ),
  banded as (
    select r.*, case when r.per_month > 0 then ntile(3) over (partition by (r.per_month > 0) order by r.per_month desc) end as third
      from rated r
  )
  select c.id, c.name, c.account_owner_id, c.mandate_signed_at,
         b.first_day, b.last_day, b.accounts, b.capital, b.collected, b.period_accounts, b.period_capital,
         case b.third when 1 then 'High' when 2 then 'Medium' when 3 then 'Low' end
    from banded b
    join public.companies c on c.id = b.client
   order by b.capital desc;
$function$;
