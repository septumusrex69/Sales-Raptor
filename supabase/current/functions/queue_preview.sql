-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- queue_preview(p_payment uuid)
CREATE OR REPLACE FUNCTION public.queue_preview(p_payment uuid)
 RETURNS TABLE(receipt_fee_excl numeric, receipt_fee_vat numeric, to_interest numeric, to_costs numeric, to_capital numeric, excess_credit numeric, commission numeric, commission_vat numeric, to_client numeric, due_to_bf numeric, bf_takes numeric, interest_before numeric, costs_before numeric, capital_before numeric, interest_after numeric, costs_after numeric, capital_after numeric, has_rate boolean, interest_open numeric, interest_open_from date, interest_total numeric, interest_cant numeric, interest_retained numeric, rf_total numeric, rf_cant numeric, rf_retained numeric, to_receipt_fees numeric, fees_total numeric, fees_cant numeric, fees_retained numeric, to_fees numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.account_payments%rowtype;
  e record;
  v_earlier boolean;
begin
  select * into v from public.account_payments where id = p_payment;
  if not found then return; end if;
  select exists (
    select 1 from public.account_payments p
     where p.account_id = v.account_id and p.id <> v.id
       and p.approved_at is null and p.reversed_at is null and p.suspended_at is null
       and p.rejected_at is null and not p.is_demo and not coalesce(p.paid_over_in_swordfish, false)
       and (p.received_at, p.created_at, p.id) < (v.received_at, v.created_at, v.id)) into v_earlier;

  if v_earlier then
    begin
      for e in
        select p.id from public.account_payments p
         where p.account_id = v.account_id and p.id <> v.id
           and p.approved_at is null and p.reversed_at is null and p.suspended_at is null
           and p.rejected_at is null and not p.is_demo and not coalesce(p.paid_over_in_swordfish, false)
           and (p.received_at, p.created_at, p.id) < (v.received_at, v.created_at, v.id)
         order by p.received_at, p.created_at, p.id
      loop
        perform public.approve_payment(e.id);
      end loop;
      return query select * from public.preview_allocation(
        v.account_id, v.amount, v.paid_to_client,
        (v.received_at at time zone 'Africa/Johannesburg')::date, v.id);
      /* ALWAYS: the earlier approvals were only ever a question. */
      raise exception using errcode = 'RQSIM', message = 'queue_preview: rolled back';
    exception
      when sqlstate 'RQSIM' then return;
      when others then null;  /* an earlier one would not approve: preview this one alone, below */
    end;
  end if;

  return query select * from public.preview_allocation(
    v.account_id, v.amount, v.paid_to_client,
    (v.received_at at time zone 'Africa/Johannesburg')::date, v.id);
end $function$;
