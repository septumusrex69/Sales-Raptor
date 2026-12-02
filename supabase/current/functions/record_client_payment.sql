-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- record_client_payment(p_company uuid, p_amount numeric, p_received_on date, p_reference text, p_note text)
CREATE OR REPLACE FUNCTION public.record_client_payment(p_company uuid, p_amount numeric, p_received_on date, p_reference text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  v_amount numeric := round(coalesce(p_amount, 0), 2);
  v_owed numeric;
  v_left numeric;
  v_take numeric;
  v_id uuid;
  v_item record;
  v_run public.payover_runs%rowtype;
  v_rebuild uuid[] := '{}';
  v_open record;
begin
  if not (public.has_capability('finance.view') and public.has_capability('business.view')) then
    raise exception 'Recording a client''s payment to the business account needs both the trust and the business ticks.'
      using errcode = '42501';
  end if;
  if not exists (select 1 from public.companies where id = p_company) then
    raise exception 'No such client.' using errcode = 'P0002';
  end if;
  if v_amount <= 0 then
    raise exception 'Say how much the client paid.' using errcode = '22023';
  end if;
  if p_received_on is null or p_received_on > public.raptor_today() then
    raise exception 'Say the day the money reached the business account -- not a day in the future.' using errcode = '22023';
  end if;
  if v_ref is null then
    raise exception 'Put the reference on it -- the one on the business account statement.' using errcode = '23502';
  end if;
  perform 1 from public.payover_runs where company_id = p_company and net_payover < 0 for update;
  select coalesce(sum(remaining), 0) into v_owed from public.client_owed_items(p_company);
  if v_owed <= 0 then
    raise exception 'This client owes the firm nothing at the moment.' using errcode = '22023';
  end if;
  if v_amount > v_owed then
    raise exception 'The client owes R %. R % is more than that -- record what is owed, and say what the rest is for separately.',
      to_char(v_owed, 'FM999999990.00'), to_char(v_amount, 'FM999999990.00') using errcode = '22023';
  end if;

  insert into public.client_business_receipts (company_id, payover_run_id, amount, received_on, reference, note, created_by)
  values (p_company, null, v_amount, p_received_on, v_ref, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;

  v_left := v_amount;
  for v_item in select * from public.client_owed_items(p_company) loop
    exit when v_left <= 0;
    v_take := least(v_left, v_item.remaining);
    if v_item.kind = 'shortfall' then
      insert into public.client_payment_applications (receipt_id, payover_run_id, amount) values (v_id, v_item.id, v_take);
      select * into v_run from public.payover_runs where id = v_item.id;
      insert into public.trust_creditor_entries (party, company_id, amount, reason, payover_run_id, created_by)
      values ('client', p_company, v_take,
              'Paid to the business account against ' || v_run.invoice_number || ' (' || v_ref || ')'
                || case when v_take < v_item.remaining then ', in part' else '' end,
              v_item.id, auth.uid());
      if v_take >= v_item.remaining then
        update public.payover_runs set settled_direct_receipt_id = v_id where id = v_item.id;
      end if;
      if v_run.carried_out_run_id is not null then v_rebuild := v_rebuild || v_run.carried_out_run_id; end if;
    else
      insert into public.client_payment_applications (receipt_id, client_charge_id, amount) values (v_id, v_item.id, v_take);
      if v_take >= v_item.remaining then
        update public.client_charges
           set paid_at = (p_received_on::timestamp + interval '12 hours') at time zone 'Africa/Johannesburg',
               paid_reference = v_ref
         where id = v_item.id;
      end if;
    end if;
    v_left := round(v_left - v_take, 2);
  end loop;

  for v_open in select distinct r.company_id, r.period_start from public.payover_runs r where r.id = any(v_rebuild) loop
    perform public.build_payover_run(v_open.company_id, v_open.period_start);
  end loop;
  return v_id;
end $function$;
