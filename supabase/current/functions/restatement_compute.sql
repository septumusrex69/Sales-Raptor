-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- restatement_compute(p_payment uuid)
CREATE OR REPLACE FUNCTION public.restatement_compute(p_payment uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.account_payments%rowtype;
  v_acct public.debtor_accounts%rowtype;
  v_day date;
  v_old jsonb;
  v_rf_old jsonb;
  v_new jsonb := '{}'::jsonb;
  v_fees jsonb := '{}'::jsonb;
  v_acc_old numeric; v_rec_old numeric; v_acc_new numeric; v_rec_new numeric;
  v_cap_old numeric; v_cap_new numeric; v_covered date;
  v_imported boolean; v_sword boolean; v_disposed boolean;
  v_restore numeric;
  v_shadow uuid;
  v_map jsonb := '{}'::jsonb;
  v_order jsonb := '[]'::jsonb;
  e record;
begin
  select * into v from public.account_payments where id = p_payment;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if v.source = 'correction' then
    raise exception 'A correction is not itself restated.' using errcode = '22023';
  end if;
  if v.reversed_at is not null or v.rejected_at is not null or v.is_demo or coalesce(v.paid_over_in_swordfish, false)
     or v.suspended_at is not null then
    raise exception 'Only a live Raptor receipt on an account can be restated.' using errcode = '22023';
  end if;
  select * into v_acct from public.debtor_accounts where id = v.account_id;
  v_day := (v.received_at at time zone 'Africa/Johannesburg')::date;
  v_cap_old := coalesce(v_acct.capital_outstanding, 0);

  /* WHAT IS POSTED NOW, per real payment from the day on: its allocation plus any correction of it. */
  select coalesce(jsonb_object_agg(x.pid::text, x.fig), '{}'::jsonb) into v_old
    from (select coalesce(p.corrects_payment_id, p.id) as pid,
                 jsonb_build_object(
                   'to_interest', coalesce(sum(a.to_interest), 0), 'to_costs', coalesce(sum(a.to_costs), 0),
                   'to_capital', coalesce(sum(a.to_capital), 0), 'to_receipt_fee', coalesce(sum(a.to_receipt_fee), 0),
                   'to_fees', coalesce(sum(a.to_fees), 0), 'commission', coalesce(sum(a.commission), 0),
                   'commission_vat', coalesce(sum(a.commission_vat), 0), 'to_client', coalesce(sum(a.to_client), 0),
                   'due_to_bf', coalesce(sum(a.due_to_bf), 0), 'excess_credit', coalesce(sum(a.excess_credit), 0),
                   'half_a', coalesce(sum(a.half_a), 0), 'receipt_fee_excl', coalesce(sum(a.receipt_fee_excl), 0),
                   'receipt_fee_vat', coalesce(sum(a.receipt_fee_vat), 0),
                   'excess_disposed', bool_or(a.excess_disposal is not null and a.excess_disposal <> 'with_client'),
                   'run', max(r.invoice_number) filter (where r.status in ('approved', 'sent', 'paid'))) as fig
            from public.payment_allocations a
            join public.account_payments p on p.id = a.payment_id
            left join public.payover_runs r on r.id = a.payover_run_id
           where a.account_id = v.account_id and a.status <> 'reversed'
             and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day
           group by 1) x;
  select coalesce(jsonb_object_agg(f.pid::text, f.amt), '{}'::jsonb) into v_rf_old
    from (select f.payment_id as pid, sum(f.amount_excl_vat + coalesce(f.vat_amount, 0)) as amt
            from public.account_fees f
            join public.account_payments p on p.id = f.payment_id
           where f.account_id = v.account_id and f.annexure_item = '9' and f.source = 'raptor' and f.cancelled_at is null
             and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day
           group by 1) f;
  select coalesce(sum(amount_accrued), 0), coalesce(sum(amount_recoverable), 0), max(accrued_on + days)
    into v_acc_old, v_rec_old, v_covered
    from public.account_interest_accruals where account_id = v.account_id;
  select exists (select 1 from public.account_interest_accruals
                  where account_id = v.account_id and source not in ('engine', 'restatement')
                    and accrued_on + days > v_day) into v_imported;
  select exists (select 1 from public.account_payments q
                  where q.account_id = v.account_id and coalesce(q.paid_over_in_swordfish, false)
                    and q.reversed_at is null and (q.received_at at time zone 'Africa/Johannesburg')::date >= v_day)
    into v_sword;
  select coalesce(bool_or((value ->> 'excess_disposed')::boolean), false) into v_disposed
    from jsonb_each(v_old);

  begin
    update public.account_interest_accruals
       set amount_accrued = 0, amount_recoverable = 0, days = 0,
           accrued_on = coalesce(v_acct.handover_date - 1, date '1900-01-01')
     where account_id = v.account_id and source in ('engine', 'restatement') and accrued_on + days > v_day;

    select coalesce(sum(a.to_capital), 0) into v_restore
      from public.payment_allocations a join public.account_payments p on p.id = a.payment_id
     where a.account_id = v.account_id and a.status <> 'reversed'
       and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day;
    update public.debtor_accounts set capital_outstanding = coalesce(capital_outstanding, 0) + v_restore
     where id = v.account_id;

    update public.account_fees f
       set cancelled_at = public.raptor_now(), cancel_reason = 'restatement, rolled back'
      from public.account_payments p
     where f.payment_id = p.id and f.account_id = v.account_id and f.annexure_item = '9' and f.source = 'raptor'
       and f.cancelled_at is null and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day;

    update public.payment_allocations a set status = 'reversed'
      from public.account_payments p
     where a.payment_id = p.id and a.account_id = v.account_id and a.status <> 'reversed'
       and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day;

    for e in
      select p.* from public.account_payments p
       where p.account_id = v.account_id
         and (p.received_at at time zone 'Africa/Johannesburg')::date >= v_day
         and (p.approved_at is not null or p.id = v.id)
         and p.reversed_at is null and p.rejected_at is null and p.suspended_at is null
         and not p.is_demo and not coalesce(p.paid_over_in_swordfish, false) and p.source <> 'correction'
       order by p.received_at, p.created_at, p.id
    loop
      if e.id = v.id and e.approved_at is null then
        perform public.approve_payment(e.id);
        v_map := v_map || jsonb_build_object(e.id::text, e.id::text);
      else
        /* Its old allocation parked on an R0.00 placeholder (no movement, no fee), the payment itself unapproved
           and approved again in date order. */
        insert into public.account_payments (account_id, received_at, amount, method, reference, details, source,
                                             paid_to_client, created_by)
        values (e.account_id, e.received_at, 0, e.method, e.reference, 'restatement placeholder', 'restatement',
                e.paid_to_client, e.created_by)
        returning id into v_shadow;
        update public.payment_allocations set payment_id = v_shadow where payment_id = e.id;
        update public.account_payments set approved_at = null where id = e.id;
        perform public.approve_payment(e.id);
        v_map := v_map || jsonb_build_object(e.id::text, e.id::text);
      end if;
      v_order := v_order || jsonb_build_object(
        'id', e.id, 'day', (e.received_at at time zone 'Africa/Johannesburg')::date, 'amount', e.amount,
        'ptc', coalesce(e.paid_to_client, false), 'approved', e.approved_at is not null);
    end loop;

    /* INTEREST IS COMPARED OVER THE SAME DAYS (Raptor H22, finance review 3 Dec). The replay posts interest only up
       to each payment's own day, and what was posted before may run past the last of them: the Swordfish opening
       position posts interest up to the opening day with no payment on it. A payment found late and dated before
       that day was then "corrected" by every day of interest between the last payment and the opening day --
       R75.53 where R18.88 was the difference, on staging, rolled back. So the replay is carried to the day the
       account's interest was posted to before it began; nothing is posted when it already reaches it. */
    if v_covered is not null then
      perform public.accrue_interest_to(v.account_id, v_covered, null);
    end if;
    select coalesce(jsonb_object_agg(v_map ->> a.payment_id::text, to_jsonb(a)), '{}'::jsonb) into v_new
      from public.payment_allocations a
     where a.status <> 'reversed' and v_map ? a.payment_id::text;
    select coalesce(jsonb_object_agg(v_map ->> f.payment_id::text, to_jsonb(f)), '{}'::jsonb) into v_fees
      from public.account_fees f
     where f.annexure_item = '9' and f.source = 'raptor' and f.cancelled_at is null and v_map ? f.payment_id::text;
    select coalesce(sum(amount_accrued), 0), coalesce(sum(amount_recoverable), 0) into v_acc_new, v_rec_new
      from public.account_interest_accruals where account_id = v.account_id;
    select coalesce(capital_outstanding, 0) into v_cap_new from public.debtor_accounts where id = v.account_id;

    raise exception using errcode = 'RQSIM', message = 'restatement_compute: rolled back';
  exception when sqlstate 'RQSIM' then null;
  end;

  return jsonb_build_object(
    'payment_id', v.id, 'account_id', v.account_id, 'day', v_day, 'approved', v.approved_at is not null,
    'old', v_old, 'new', v_new, 'fees_new', v_fees, 'rf_old', v_rf_old, 'order', v_order,
    'acc_old', v_acc_old, 'acc_new', v_acc_new, 'rec_old', v_rec_old, 'rec_new', v_rec_new,
    'cap_old', v_cap_old, 'cap_new', v_cap_new, 'covered', v_covered,
    'imported', v_imported, 'swordfish_after', v_sword, 'excess_disposed', v_disposed,
    'in_duplum', coalesce(v_acct.in_duplum, false));
end $function$;
