-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- allocate_swordfish_line(p_line uuid, p_kind text, p_note text)
CREATE OR REPLACE FUNCTION public.allocate_swordfish_line(p_line uuid, p_kind text, p_note text DEFAULT NULL::text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_l public.bank_statement_lines%rowtype;
  v_account text;
  v_open date;
  v_left numeric;
  v_amt numeric;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to allocate.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('payover', 'drawing') then
    raise exception 'A line off the holding is a Swordfish payover or a Swordfish-era drawing.' using errcode = '22023';
  end if;
  perform 1 from public.swordfish_holding s where s.id for update;
  if not found then
    raise exception 'Nothing is held for Swordfish payovers yet. Set the holding in Trust settings first.' using errcode = '22023';
  end if;
  select * into v_l from public.bank_statement_lines where id = p_line for update;
  if not found then raise exception 'That statement line no longer exists.' using errcode = 'P0002'; end if;
  if v_l.direction is distinct from 'debit' then
    raise exception 'Only money paid OUT comes off the Swordfish holding; money in is placed or allocated as before.'
      using errcode = '22023';
  end if;
  if v_l.allocation_kind is not null or v_l.status in ('allocated', 'reconciled') then
    raise exception 'That line is already allocated.' using errcode = '22023';
  end if;
  select trust_account_number, trust_opening_date into v_account, v_open from public.firm_settings where id = true;
  if v_l.bank_account is distinct from v_account then
    raise exception 'That line is not on the trust account.' using errcode = '22023';
  end if;
  if v_open is null or v_l.txn_date <= v_open then
    raise exception 'That line is dated on or before the trust opening (%), so it is inside the opening balance already and cannot come off the holding.',
      coalesce(to_char(v_open, 'DD Mon YYYY'), 'not captured') using errcode = '22023';
  end if;
  v_amt := abs(v_l.amount);
  select x.left_over into v_left from public.swordfish_holding_figures() x;
  if round(v_amt, 2) > round(coalesce(v_left, 0), 2) then
    raise exception 'That line is R % and only R % is left held for Swordfish payovers.',
      to_char(v_amt, 'FM999999999990.00'), to_char(coalesce(v_left, 0), 'FM999999999990.00') using errcode = '22023';
  end if;

  perform set_config('raptor.swordfish_line', 'on', true);
  update public.bank_statement_lines
     set status = 'allocated', allocation_kind = 'other', swordfish_kind = p_kind,
         allocation_reason = case p_kind when 'payover' then 'Swordfish payover' else 'Swordfish-era drawing' end
                             || coalesce(' - ' || v_note, ''),
         allocated_at = public.raptor_now(), allocated_by = auth.uid()
   where id = p_line;
  perform set_config('raptor.swordfish_line', '', true);
  return round(v_left - v_amt, 2);
end $function$;
