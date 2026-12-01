-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_summary(p_client uuid)
CREATE OR REPLACE FUNCTION public.portal_summary(p_client uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with acct as (
    select a.id, a.book, a.ended_as, a.status, a.sub_status, a.bucket,
           coalesce(a.capital_handed_over, 0) as handed_over,
           coalesce(a.capital_outstanding, 0) as outstanding
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
     where coalesce(c.parent_company_id, c.id) = p_client
  ), paid as (
    select p.account_id,
           sum(p.amount) as to_date,
           sum(p.amount) filter (where (p.received_at at time zone 'Africa/Johannesburg')::date
                                       >= date_trunc('month', public.raptor_today())::date) as this_month
      from public.account_payments p
     where p.account_id in (select id from acct)
       and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
     group by p.account_id
  ), disputed as (
    select distinct q.account_id from public.account_queries q
     where q.account_id in (select id from acct) and q.kind = 'dispute' and q.status <> 'closed'
  ), lines as (
    select a.*, coalesce(p.to_date, 0) as paid_to_date, coalesce(p.this_month, 0) as paid_this_month,
           d.account_id is not null as is_disputed
      from acct a left join paid p on p.account_id = a.id left join disputed d on d.account_id = a.id
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
                 'accounts', count(*),
                 'open', count(*) filter (where book in ('active', 'on_hold') and ended_as is null),
                 'capital_handed_over', coalesce(sum(handed_over), 0),
                 'capital_outstanding', coalesce(sum(outstanding) filter (where book in ('active', 'on_hold') and ended_as is null), 0),
                 'paid_to_date', coalesce(sum(paid_to_date), 0),
                 'paid_this_month', coalesce(sum(paid_this_month), 0)) from lines),
    'groups', coalesce((select jsonb_agg(to_jsonb(g)) from (
                 select book, ended_as, status, sub_status, bucket,
                        paid_this_month > 0 as paid_now, is_disputed as disputed,
                        count(*) as accounts, sum(handed_over) as handed_over, sum(outstanding) as outstanding,
                        sum(paid_to_date) as paid_to_date
                   from lines
                  group by book, ended_as, status, sub_status, bucket, paid_this_month > 0, is_disputed) g), '[]'::jsonb)
  );
$function$;
