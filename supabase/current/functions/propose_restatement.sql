-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- propose_restatement(p_payment uuid, p_note text)
CREATE OR REPLACE FUNCTION public.propose_restatement(p_payment uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c jsonb; f jsonb; v_id uuid;
begin
  if not (public.has_capability('finance.view') and public.has_capability('payment.approve')) then
    raise exception 'Proposing a correction needs the trust account and Approve a payment.' using errcode = '42501';
  end if;
  /* S20 review: one correction at a time per account -- the account row is held until this commits. */
  perform 1 from public.debtor_accounts d join public.account_payments p on p.account_id = d.id
    where p.id = p_payment for update of d;
  if exists (select 1 from public.payment_restatements where payment_id = p_payment and status = 'proposed') then
    raise exception 'A correction for this payment is already waiting for approval.' using errcode = '22023';
  end if;
  c := public.restatement_compute(p_payment);
  f := public.restatement_figures(c);
  insert into public.payment_restatements (account_id, payment_id, blocked_reason, figures, interest_correction,
    capital_correction, client_correction, firm_correction, note, proposed_at, proposed_by)
  values ((c ->> 'account_id')::uuid, p_payment, f ->> 'blocked', f,
    (f ->> 'interest_correction')::numeric, (f ->> 'capital_correction')::numeric,
    (f ->> 'client_correction')::numeric, (f ->> 'firm_correction')::numeric,
    nullif(btrim(coalesce(p_note, '')), ''), public.raptor_now(), auth.uid())
  returning id into v_id;
  insert into public.payment_restatement_events (restatement_id, at, by_id, action, detail)
  values (v_id, public.raptor_now(), auth.uid(), 'proposed', jsonb_build_object('blocked', f ->> 'blocked'));
  return v_id;
end $function$;
