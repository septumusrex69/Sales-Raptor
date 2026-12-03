-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- import_bank_lines(p_account text, p_label text, p_lines jsonb)
CREATE OR REPLACE FUNCTION public.import_bank_lines(p_account text, p_label text, p_lines jsonb)
 RETURNS TABLE(inserted integer, duplicates integer, allocated integer, unallocated integer, debits integer, notes integer, ambiguous integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  ln jsonb;
  v_id uuid;
  v_ref text;
  v_ids uuid[];
  v_account uuid;
  v_payment uuid;
  v_dir text;
  v_late date;
begin
  if not public.has_capability('finance.view') then
    raise exception 'The trust account is not yours to import into.' using errcode = '42501';
  end if;

  -- A STATEMENT CANNOT RUN AHEAD OF THE CLOCK (prompt 10): a line dated after today refuses the
  -- whole statement, before anything is written, so it cannot be half imported.
  select min((l->>'date')::date) filter (where (l->>'date')::date > public.raptor_today())
    into v_late from jsonb_array_elements(p_lines) l;
  if v_late is not null then
    raise exception 'That statement has a line dated %, after today (%). A statement cannot be dated after today.',
      to_char(v_late, 'DD Mon YYYY'), to_char(public.raptor_today(), 'DD Mon YYYY') using errcode = '22023';
  end if;

  inserted := 0; duplicates := 0; allocated := 0;
  unallocated := 0; debits := 0; notes := 0; ambiguous := 0;

  for ln in select * from jsonb_array_elements(p_lines) loop
    v_dir := ln->>'direction';
    v_id := null;

    -- ON CONFLICT DO NOTHING IS THE WHOLE DUPLICATE PROTECTION. Statements overlap at month ends
    -- and the firm will upload September, then September plus the first week of October.
    insert into public.bank_statement_lines (
      bank_account, bank_account_label, line_key, txn_date, amount, balance,
      description, direction, reference, status, imported_by
    ) values (
      p_account, p_label, ln->>'key', (ln->>'date')::date,
      (ln->>'amount')::numeric, nullif(ln->>'balance', '')::numeric,
      ln->>'description', v_dir, nullif(upper(ln->>'reference'), ''),
      case when v_dir = 'note' then 'excluded' else 'unallocated' end,
      auth.uid()
    )
    on conflict (line_key) do nothing
    returning id into v_id;

    if v_id is null then
      duplicates := duplicates + 1;
      continue;
    end if;
    inserted := inserted + 1;

    if v_dir = 'debit' then debits := debits + 1; continue; end if;
    if v_dir = 'note' then notes := notes + 1; continue; end if;

    v_ref := nullif(upper(ln->>'reference'), '');
    if v_ref is null then
      unallocated := unallocated + 1;
      continue;
    end if;

    -- THE CASE NUMBER FIRST (S18; since 9 Nov the client-code reference, S21): every notice tells the debtor to
    -- pay with it, and it is unique, so it names exactly one account or none.
    select array_agg(a.id) into v_ids
      from public.debtor_accounts a
     where upper(a.case_number) = v_ref;
    -- THEN THE ACCOUNT NUMBER, only if no case number has it. It is not unique the way case_number is, so a
    -- reference naming two accounts is counted and left for a person.
    if v_ids is null then
      select array_agg(a.id) into v_ids
        from public.debtor_accounts a
       where upper(a.account_number) = v_ref;
    end if;

    if v_ids is null or array_length(v_ids, 1) <> 1 then
      if v_ids is not null and array_length(v_ids, 1) > 1 then ambiguous := ambiguous + 1; end if;
      unallocated := unallocated + 1;
      continue;
    end if;
    v_account := v_ids[1];

    -- THE PAYMENT. received_at IS THE BANK'S DATE; paid_to_client is false (money in our trust).
    insert into public.account_payments (
      account_id, received_at, amount, method, reference, details, source, paid_to_client, created_by,
      bank_line_id
    ) values (
      v_account,
      ((ln->>'date')::date::timestamp at time zone 'Africa/Johannesburg'),
      (ln->>'amount')::numeric,
      'EFT', v_ref, ln->>'description', 'bank', false, auth.uid(),
      v_id
    ) returning id into v_payment;

    update public.bank_statement_lines
       set status = 'allocated', account_id = v_account, payment_id = v_payment,
           placed_at = public.raptor_now(), placed_by = auth.uid()
     where id = v_id;

    allocated := allocated + 1;
  end loop;

  return next;
end $function$;
