-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_awaiting_approval()
CREATE OR REPLACE FUNCTION public.trust_awaiting_approval()
 RETURNS TABLE(amount numeric, payments integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(sum(p.amount), 0), count(*)::integer
    from public.account_payments p
    join public.bank_statement_lines l on l.id = p.bank_line_id
    join public.firm_settings f on true
   where l.bank_account = f.trust_account_number
     and (f.trust_opening_date is null or l.txn_date > f.trust_opening_date)
     and p.approved_at is null and p.reversed_at is null and p.rejected_at is null
     and not p.paid_to_client and not p.is_demo
  having public.has_capability('finance.view')
$function$;
