-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_book(p_client uuid, p_search text, p_open_only boolean, p_limit integer, p_offset integer)
CREATE OR REPLACE FUNCTION public.portal_book(p_client uuid, p_search text DEFAULT NULL::text, p_open_only boolean DEFAULT true, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with acct as (
    select a.id, a.case_number, a.account_number, a.client_reference,
           trim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)) as debtor,
           coalesce(a.capital_handed_over, 0) as capital_handed_over,
           coalesce(a.capital_outstanding, 0) as capital_outstanding,
           a.status, a.sub_status, a.bucket, a.book, a.ended_as,
           c.name as client_name
      from public.debtor_accounts a
      join public.companies c on c.id = a.company_id
     where coalesce(c.parent_company_id, c.id) = p_client
       and (not p_open_only or a.book in ('active', 'on_hold'))
       and (nullif(trim(p_search), '') is null
            or concat_ws(' ', a.case_number, a.account_number, a.client_reference, a.debtor_first_name, a.debtor_surname)
               ilike '%' || trim(p_search) || '%')
  ), paid as (
    select p.account_id,
           sum(p.amount) as to_date,
           sum(p.amount) filter (where (p.received_at at time zone 'Africa/Johannesburg')::date
                                       >= date_trunc('month', public.raptor_today())::date) as this_month
      from public.account_payments p
     where p.account_id in (select id from acct)
       and p.reversed_at is null and p.rejected_at is null and not coalesce(p.is_demo, false)
     group by p.account_id
  ), lines as (
    select a.*, coalesce(p.to_date, 0) as paid_to_date, coalesce(p.this_month, 0) as paid_this_month,
           exists (select 1 from public.account_queries q
                    where q.account_id = a.id and q.kind = 'dispute' and q.status <> 'closed') as disputed
      from acct a left join paid p on p.account_id = a.id
  )
  select jsonb_build_object(
    'total', (select count(*) from lines),
    'totals', (select jsonb_build_object(
                 'capital_handed_over', coalesce(sum(capital_handed_over), 0),
                 'paid_this_month', coalesce(sum(paid_this_month), 0),
                 'paid_to_date', coalesce(sum(paid_to_date), 0),
                 'capital_outstanding', coalesce(sum(capital_outstanding), 0)) from lines),
    'rows', coalesce((select jsonb_agg(to_jsonb(l) - 'id' order by l.debtor, l.case_number)
                        from (select * from lines order by debtor, case_number
                               limit greatest(least(p_limit, 500), 1) offset greatest(p_offset, 0)) l), '[]'::jsonb)
  );
$function$;
