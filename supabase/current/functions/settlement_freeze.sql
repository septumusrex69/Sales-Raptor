-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_freeze()
CREATE OR REPLACE FUNCTION public.settlement_freeze()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v record;
begin
  if tg_op = 'INSERT' then
    new.offered_amount := coalesce(new.offered_amount, new.amount);
    select * into v from public.settlement_snapshot(new.account_id);
    new.snap_capital := v.capital; new.snap_interest := v.interest; new.snap_costs := v.costs;
  end if;
  if new.snap_capital is not null and new.status in ('proposed', 'approved')
     and new.amount >= new.snap_capital + new.snap_interest + new.snap_costs then
    raise exception 'R% is all this account can be collected for, or more. A settlement has to be less.',
      to_char(new.snap_capital + new.snap_interest + new.snap_costs, 'FM999999990.00') using errcode = '22023';
  end if;
  return new;
end
$function$;
