-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- backdated_payments()
CREATE OR REPLACE FUNCTION public.backdated_payments()
 RETURNS TABLE(payment_id uuid, account_id uuid, case_number text, debtor text, client text, received_on date, captured_on date, approved_on date, amount numeric, paid_to_client boolean, captured_by text, later_allocated integer, later_invoiced integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id, p.account_id, d.case_number,
         public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
         c.name,
         (p.received_at at time zone 'Africa/Johannesburg')::date,
         coalesce(p.captured_on, (p.created_at at time zone 'Africa/Johannesburg')::date),
         (p.approved_at at time zone 'Africa/Johannesburg')::date,
         p.amount, coalesce(p.paid_to_client, false),
         (select pr.name from public.profiles pr where pr.id = p.created_by),
         l.later_allocated, l.later_invoiced
    from public.account_payments p
    join public.debtor_accounts d on d.id = p.account_id
    left join public.companies c on c.id = d.company_id
    left join public.payment_allocations own on own.payment_id = p.id and own.status <> 'reversed'
    cross join lateral (
      select count(*)::integer as later_allocated,
             count(*) filter (where public.allocation_is_invoiced(qa.payover_run_id))::integer as later_invoiced
        from public.account_payments q
        join public.payment_allocations qa on qa.payment_id = q.id and qa.status <> 'reversed'
       where q.account_id = p.account_id and q.id <> p.id and q.source <> 'correction'
         and q.received_at > p.received_at
         and (own.id is null or qa.computed_at < own.computed_at)
    ) l
   where public.may_approve_payment() and public.has_capability('finance.view')
     and p.reversed_at is null and p.rejected_at is null and not p.is_demo and p.source <> 'correction'
     and p.suspended_at is null
     and not coalesce(p.paid_over_in_swordfish, false)
     and l.later_allocated > 0
   order by (p.received_at at time zone 'Africa/Johannesburg')::date, p.id
$function$;
