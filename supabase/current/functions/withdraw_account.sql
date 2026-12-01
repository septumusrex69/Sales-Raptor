-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- withdraw_account(p_account uuid, p_reason text, p_fees boolean, p_interest boolean, p_commission boolean, p_amount numeric, p_note text)
CREATE OR REPLACE FUNCTION public.withdraw_account(p_account uuid, p_reason text, p_fees boolean DEFAULT true, p_interest boolean DEFAULT false, p_commission boolean DEFAULT false, p_amount numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_b record;
  v_excl numeric := 0;
  v_vatable numeric := 0;
  v_vat numeric := 0;
  v_charge uuid;
  v_why text := nullif(btrim(coalesce(p_reason, '')), '');
  v_desc text;
begin
  -- ADMINISTRATORS AND THE CLIENT'S LIAISON (S15; was finance.view). The withdrawal charge it raises
  -- goes to the client set off against their payover, exactly as before; who may press it changed,
  -- not what it costs. Refunding the debtor's payments is withdraw_account_refunding, still finance.
  if not public.may_close_account(p_account) then
    raise exception 'Only an Administrator or this client''s liaison may withdraw an account.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why the client is withdrawing it.' using errcode = '22023';
  end if;

  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.ended_as is not null then
    raise exception 'That account is already closed as %.', v_a.ended_as using errcode = '22023';
  end if;

  select * into v_b from public.withdrawal_basis(p_account);

  if p_amount is not null then
    if p_amount < 0 then
      raise exception 'A withdrawal charge cannot be negative.' using errcode = '22023';
    end if;
    v_excl := round(p_amount, 2);
    v_vatable := v_excl;
    v_desc := 'Withdrawal of ' || coalesce(v_a.case_number, 'the account') || ' - agreed amount';
  else
    if p_fees then v_excl := v_excl + v_b.fees; v_vatable := v_vatable + v_b.fees; end if;
    if p_interest then v_excl := v_excl + v_b.interest; end if;
    if p_commission then v_excl := v_excl + v_b.commission; v_vatable := v_vatable + v_b.commission; end if;
    v_desc := 'Withdrawal of ' || coalesce(v_a.case_number, 'the account')
      || case when p_fees and p_interest and p_commission then ' - fees, interest and commission'
              when p_fees and p_interest then ' - fees and interest'
              when p_fees and p_commission then ' - fees and commission'
              when p_fees then ' - fees'
              when p_interest then ' - interest'
              when p_commission then ' - commission'
              else ' - no charge' end;
  end if;

  v_vat := round(v_vatable * coalesce(v_b.vat_rate, 0.15), 2);

  /*
   * THE CHARGE GOES TO THE CLIENT, NEVER ONTO THE ACCOUNT'S OWN LEDGER. A withdrawal fee that found
   * its way into account_fees would be a charge the DEBTOR never incurred, on a file the client has
   * taken back -- and it would ride in duplum and the Annexure B cap with it. The firm invoices its
   * client; the tariff is between the firm and the debtor, and the two are not the same book.
   */
  if v_excl > 0 then
    v_charge := public.raise_client_charge(
      p_company => v_a.company_id, p_kind => 'withdrawal', p_description => v_desc,
      p_amount => v_excl, p_vat => v_vat, p_settlement => 'set_off', p_account => p_account);
  end if;

  update public.debtor_accounts
     set ended_as = 'withdrawn', ended_on = public.raptor_today(), ended_reason = v_why,
         ended_note = nullif(btrim(coalesce(p_note, '')), ''),
         ended_by = auth.uid(), ended_at = public.raptor_now(),
         -- A CLOSED ACCOUNT IS NOT ALSO ON HOLD. Two states at once is what `book` exists to stop.
         hold_reason = null, hold_review_on = null,
         -- AND ON NOBODY'S DESK: it is the firm's now, not the collector's (Stephan, S15).
         assigned_to = null
   where id = p_account;

  -- CLOSING STOPS EVERY SEQUENCE, and a withdrawal above all: the client has taken the file back,
  -- so a notice going out on it afterwards is the firm writing to a debtor on nobody's mandate.
  perform public.stop_workflows_on_close(p_account, 'Withdrawn by the client - ' || v_why);
  -- AND THE LISTING COMES OFF. The firm has no claim left on an account it has handed back, so an
  -- adverse record still standing in its name is one nobody is entitled to keep there.
  perform public.bureau_removal_task(p_account, 'withdrawn', v_why);

  return v_charge;
end $function$;
