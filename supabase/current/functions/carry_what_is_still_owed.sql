-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- carry_what_is_still_owed()
CREATE OR REPLACE FUNCTION public.carry_what_is_still_owed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v_start date; v_prev uuid;
begin
  if new.line_kind <> 'carried' then return new; end if;
  select company_id, period_start into v_company, v_start from public.payover_runs where id = new.run_id;
  select r.id into v_prev
    from public.payover_runs r
   where r.company_id = v_company
     and r.period_start < v_start
     and r.status in ('approved', 'sent', 'paid')
     and r.net_payover < 0
     and r.carried_out_run_id is null
     and r.settled_direct_receipt_id is null
   order by r.period_start desc limit 1;
  if v_prev is not null then
    new.carried_amount := round(new.carried_amount + public.client_run_paid(v_prev), 2);
  end if;
  return new;
end $function$;
