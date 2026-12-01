-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- payover_work_queue(p_period_start date)
CREATE OR REPLACE FUNCTION public.payover_work_queue(p_period_start date DEFAULT NULL::date)
 RETURNS TABLE(run_id uuid, company_id uuid, client text, client_code text, invoice_number text, period_start date, period_end date, payments integer, trust_capital numeric, ptc_set_off numeric, net_payover numeric, exceptions integer, status text, next_step text, approved_at timestamp with time zone, sent_at timestamp with time zone, paid_at timestamp with time zone, eft_reference text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select r.id, r.company_id, c.name, c.code, r.invoice_number, r.period_start, r.period_end,
         (select count(*)::integer from public.payover_run_lines l
           where l.run_id = r.id and l.line_kind in ('trust', 'ptc')),
         r.trust_capital, r.due_to_bf, r.net_payover,
         (select count(*)::integer from public.payover_run_blockers(r.id)),
         r.status,
         case r.status
           when 'needs_review' then 'fix'
           when 'ready' then 'approve'
           when 'approved' then 'email'
           when 'sent' then 'paid'
           else '' end,
         r.approved_at, r.sent_at, r.paid_at, r.eft_reference
    from public.payover_runs r
    join public.companies c on c.id = r.company_id
   where public.has_capability('finance.view')
     and r.status <> 'void'
     and (p_period_start is null or r.period_start = p_period_start)
   order by case r.status
              when 'needs_review' then 1 when 'ready' then 2
              when 'approved' then 3 when 'sent' then 4 else 5 end,
            r.net_payover desc
$function$;
