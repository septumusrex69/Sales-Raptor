-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payments_rejected(p_since date)
CREATE OR REPLACE FUNCTION public.payments_rejected(p_since date DEFAULT NULL::date)
 RETURNS TABLE(payment_id uuid, account_id uuid, case_number text, account_number text, debtor text, client text, received_on date, amount numeric, reference text, bank_description text, source text, rejected_on date, rejected_at timestamp with time zone, rejected_by_name text, rejection_reason text, line_status text, bank_line_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    p.id, p.account_id, d.case_number, d.account_number,
    public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname),
    c.name,
    (p.received_at at time zone 'Africa/Johannesburg')::date,
    p.amount, p.reference, l.description, p.source,
    (p.rejected_at at time zone 'Africa/Johannesburg')::date, p.rejected_at,
    who.name, p.rejection_reason,
    l.status, l.id
  from public.account_payments p
  join public.debtor_accounts d on d.id = p.account_id
  left join public.companies c on c.id = d.company_id
  left join public.profiles who on who.id = p.rejected_by
  left join public.bank_statement_lines l on l.id = p.bank_line_id
  where public.may_approve_payment()
    and p.rejected_at is not null
    and not p.is_demo
    and (p_since is null or (p.rejected_at at time zone 'Africa/Johannesburg')::date >= p_since)
  order by p.rejected_at desc
$function$;
