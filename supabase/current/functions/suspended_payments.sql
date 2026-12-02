-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- suspended_payments()
CREATE OR REPLACE FUNCTION public.suspended_payments()
 RETURNS TABLE(payment_id uuid, account_id uuid, case_number text, debtor text, received_on date, amount numeric, reference text, details text, source text, suspended_on date, reason text, came_back_from uuid, came_back_reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    p.id, p.account_id, d.case_number,
    public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
    (p.received_at at time zone 'Africa/Johannesburg')::date,
    p.amount, p.reference, p.details, p.source,
    (p.suspended_at at time zone 'Africa/Johannesburg')::date,
    p.suspense_reason,
    was.id, was.reversal_reason
  from public.account_payments p
  join public.debtor_accounts d on d.id = p.account_id
  left join public.account_payments was on was.id = p.replaces_payment_id
  where public.may_approve_payment()
    and p.suspended_at is not null
    and p.approved_at is null
    and p.reversed_at is null
    and not p.is_demo
  order by p.suspended_at desc
$function$;
