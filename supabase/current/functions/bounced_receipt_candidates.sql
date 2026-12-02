-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bounced_receipt_candidates(p_line uuid)
CREATE OR REPLACE FUNCTION public.bounced_receipt_candidates(p_line uuid)
 RETURNS TABLE(payment_id uuid, account_id uuid, account_number text, case_number text, debtor text, received_on date, amount numeric, reference text, named boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with l as (select * from public.bank_statement_lines where id = p_line and direction = 'debit')
  select p.id, d.id, d.account_number, d.case_number,
         nullif(btrim(coalesce(d.debtor_first_name, '') || ' ' || coalesce(d.debtor_surname, '')), ''),
         (p.received_at at time zone 'Africa/Johannesburg')::date, p.amount, p.reference,
         position(upper(d.account_number) in upper(coalesce(l.description, '') || ' ' || coalesce(l.reference, ''))) > 0
    from l
    join public.account_payments p on round(p.amount, 2) = round(-l.amount, 2)
    join public.debtor_accounts d on d.id = p.account_id
   where public.has_capability('finance.view')
     and p.approved_at is not null and p.reversed_at is null and p.rejected_at is null
     and not p.paid_to_client and not p.paid_over_in_swordfish and not p.is_demo
     and (p.received_at at time zone 'Africa/Johannesburg')::date <= l.txn_date
     and (p.received_at at time zone 'Africa/Johannesburg')::date >= l.txn_date - 60
   order by 9 desc, (p.received_at at time zone 'Africa/Johannesburg')::date desc
   limit 20
$function$;
