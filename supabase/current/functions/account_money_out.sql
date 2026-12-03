-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_money_out(p_accounts uuid[])
CREATE OR REPLACE FUNCTION public.account_money_out(p_accounts uuid[])
 RETURNS TABLE(account_id uuid, out_id uuid, kind text, on_day date, amount numeric, detail text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.account_id, t.id, 'refund'::text,
         (t.instructed_at at time zone 'Africa/Johannesburg')::date,
         t.amount,
         case when t.paid_at is not null then 'paid' else 'instructed' end
    from public.trust_payments_out t
   where t.account_id = any(p_accounts) and public.money_reader()
     and t.kind = 'refund'
     and t.cancelled_at is null
  union all
  select a.account_id, a.id, 'moved'::text,
         (coalesce(a.excess_decided_at, a.computed_at) at time zone 'Africa/Johannesburg')::date,
         a.excess_credit,
         (select d.case_number from public.account_payments mp
            join public.debtor_accounts d on d.id = mp.account_id
           where mp.moved_from_allocation_id = a.id
           order by mp.received_at limit 1)
    from public.payment_allocations a
   where a.account_id = any(p_accounts) and public.money_reader()
     and a.excess_disposal = 'moved'
     and a.status <> 'reversed'
     and coalesce(a.excess_credit, 0) > 0
  union all
  /* RELEASED TO THE CLIENT: it leaves the account when the payover run that carries it is issued. */
  select a.account_id, a.id, 'released'::text,
         (r.approved_at at time zone 'Africa/Johannesburg')::date,
         a.excess_credit,
         r.invoice_number
    from public.payment_allocations a
    join lateral (
      select pr.approved_at, pr.invoice_number
        from public.payover_run_lines l
        join public.payover_runs pr on pr.id = l.run_id
       where l.allocation_id = a.id and coalesce(l.excess_credit, 0) <> 0
         and not public.payover_run_is_open(pr.status) and pr.status <> 'void'
         and pr.approved_at is not null
       order by pr.approved_at limit 1) r on true
   where a.account_id = any(p_accounts) and public.money_reader()
     and a.excess_disposal = 'released'
     and a.status <> 'reversed'
     and coalesce(a.excess_credit, 0) > 0
$function$;
