-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_manual_payment(p_account uuid, p_amount numeric, p_received_on date, p_paid_to_client boolean, p_method text, p_reference text, p_details text, p_confirm_duplicate boolean, p_proof_document uuid)
CREATE OR REPLACE FUNCTION public.record_manual_payment(p_account uuid, p_amount numeric, p_received_on date, p_paid_to_client boolean, p_method text DEFAULT 'EFT'::text, p_reference text DEFAULT NULL::text, p_details text DEFAULT NULL::text, p_confirm_duplicate boolean DEFAULT false, p_proof_document uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_payment uuid;
  v_dupes integer;
  v_doc_account uuid;
  v_doc_payment uuid;
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_handover date;
begin
  if not public.may_record_payment() then
    raise exception 'You are not allowed to record payments.' using errcode = '42501';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'A payment has to be more than nothing.';
  end if;
  if p_received_on is null then
    raise exception 'Say when the money was received.';
  end if;
  if p_received_on > public.raptor_today() then
    raise exception 'That date is in the future. A payment is recorded when the money is in.';
  end if;

  select handover_date into v_handover from public.debtor_accounts where id = p_account;
  if not found then
    raise exception 'That account no longer exists.';
  end if;
  if v_handover is not null and p_received_on < v_handover then
    raise exception 'That date is before the account was handed over on %. The firm had nothing to receive yet.',
      to_char(v_handover, 'DD Mon YYYY');
  end if;

  if v_reference is null then
    raise exception 'Put the reference on it — the one on the bank statement, or the client''s own.'
      using errcode = '23502';
  end if;

  if coalesce(p_paid_to_client, false) then
    if p_proof_document is null then
      raise exception 'A PTC needs the client''s confirmation attached — a PDF, an email, a screenshot.'
        using errcode = '23514';
    end if;
    select account_id, payment_id into v_doc_account, v_doc_payment
      from public.account_documents where id = p_proof_document;
    if v_doc_account is null then
      raise exception 'That confirmation is no longer on the account.';
    end if;
    if v_doc_account <> p_account then
      raise exception 'That confirmation belongs to a different account.';
    end if;
    if v_doc_payment is not null then
      raise exception 'That confirmation is already the proof of another payment.';
    end if;
  end if;

  if not p_confirm_duplicate then
    select count(*) into v_dupes
      from public.account_payments
     where account_id = p_account
       and amount = p_amount
       and reversed_at is null
       and (received_at at time zone 'Africa/Johannesburg')::date = p_received_on;
    if v_dupes > 0 then
      raise exception 'There is already a payment of % on this account on %. Confirm if this is a second one.',
        to_char(p_amount, 'FM999999990.00'), to_char(p_received_on, 'YYYY-MM-DD')
        using errcode = '23505';
    end if;
  end if;

  insert into public.account_payments (
    account_id, received_at, amount, method, reference, details,
    source, paid_to_client, created_by
  ) values (
    p_account,
    (p_received_on::timestamp at time zone 'Africa/Johannesburg'),
    p_amount,
    coalesce(nullif(btrim(p_method), ''), 'EFT'),
    v_reference,
    nullif(btrim(p_details), ''),
    'manual', coalesce(p_paid_to_client, false), auth.uid()
  ) returning id into v_payment;

  -- THE PROOF IS TIED TO THE PAYMENT, so the document list says what it is for and the payment can
  -- be traced back to what justified it. The id is the DOCUMENT's, not the payment's -- written
  -- the other way round a moment ago, which would have left every PTC's confirmation unlinked.
  if p_proof_document is not null then
    update public.account_documents set payment_id = v_payment where id = p_proof_document;
  end if;

  return v_payment;
end $function$;
