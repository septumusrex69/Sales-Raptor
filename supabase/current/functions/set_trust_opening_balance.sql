-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_trust_opening_balance(p_amount numeric, p_as_at date, p_reason text)
CREATE OR REPLACE FUNCTION public.set_trust_opening_balance(p_amount numeric, p_as_at date, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_old_amount numeric;
  v_old_date date;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.has_capability('finance.view') or public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator with the trust account may set its opening balance.' using errcode = '42501';
  end if;
  if p_amount is null or p_as_at is null then
    raise exception 'An opening balance is an amount AND the day it was the balance.' using errcode = '22023';
  end if;
  if p_as_at > public.raptor_today() then
    raise exception 'The opening balance cannot be dated in the future.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'Say where the figure comes from (for example, which bank statement).' using errcode = '22023';
  end if;

  select trust_opening_balance, trust_opening_date into v_old_amount, v_old_date
    from public.firm_settings where id = true;

  perform set_config('raptor.trust_opening', 'on', true);
  update public.firm_settings
     set trust_opening_balance = round(p_amount, 2), trust_opening_date = p_as_at,
         updated_at = now(), updated_by = auth.uid()
   where id = true;
  if not found then
    raise exception 'The firm''s settings row is missing.';
  end if;
  perform set_config('raptor.trust_opening', '', true);

  insert into public.finance_setting_changes (setting, old_value, new_value, reason, changed_by)
  values ('trust_opening_balance',
          case when v_old_date is null then 'Not set'
               else to_char(v_old_amount, 'FM999999999990.00') || ' at the end of ' || v_old_date end,
          to_char(round(p_amount, 2), 'FM999999999990.00') || ' at the end of ' || p_as_at,
          v_reason, auth.uid());
end;
$function$;
