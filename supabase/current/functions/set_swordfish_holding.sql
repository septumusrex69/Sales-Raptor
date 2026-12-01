-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_swordfish_holding(p_amount numeric, p_reason text)
CREATE OR REPLACE FUNCTION public.set_swordfish_holding(p_amount numeric, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_open_amount numeric;
  v_open date;
  v_paid numeric;
  v_old numeric;
begin
  if not public.has_capability('finance.view') or public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator with the trust account may set what is held for Swordfish.' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'The holding is an amount of nought or more.' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) < 10 then
    raise exception 'Say where the figure comes from (for example, the bank balance less what Raptor holds).' using errcode = '22023';
  end if;
  select trust_opening_balance, trust_opening_date into v_open_amount, v_open
    from public.firm_settings where id = true;
  if v_open is null then
    raise exception 'Capture the trust account opening balance first: the holding is part of the opening, and is dated by it.'
      using errcode = '22023';
  end if;
  if round(p_amount, 2) > coalesce(v_open_amount, 0) then
    raise exception 'The trust account held R % at the opening; no more than that can be held for Swordfish.',
      to_char(coalesce(v_open_amount, 0), 'FM999999999990.00') using errcode = '22023';
  end if;
  select s.amount into v_old from public.swordfish_holding s where s.id for update;
  select x.paid_out into v_paid from public.swordfish_holding_figures() x;
  if round(p_amount, 2) < coalesce(v_paid, 0) then
    raise exception 'R % has already been paid out of the holding, so it cannot be set below that.',
      to_char(v_paid, 'FM999999999990.00') using errcode = '22023';
  end if;

  insert into public.swordfish_holding (id, amount, reason, set_by, set_at)
  values (true, round(p_amount, 2), v_reason, auth.uid(), public.raptor_now())
  on conflict (id) do update
     set amount = excluded.amount, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at;

  insert into public.finance_setting_changes (setting, old_value, new_value, reason, changed_by)
  values ('swordfish_holding',
          case when v_old is null then 'Not set' else to_char(v_old, 'FM999999999990.00') end,
          to_char(round(p_amount, 2), 'FM999999999990.00') || ' at the end of ' || v_open,
          v_reason, auth.uid());
end $function$;
