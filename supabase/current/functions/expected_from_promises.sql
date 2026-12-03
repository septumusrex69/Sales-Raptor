-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- expected_from_promises(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.expected_from_promises(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(account_id uuid, company_id uuid, client text, case_number text, debtor text, promises integer, promised numeric, bf_share numeric, client_share numeric, vat numeric, first_due date, last_due date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from date := coalesce(p_from, public.raptor_today());
  v_to date := coalesce(p_to, public.payover_cycle_end(public.payover_cycle_start(public.raptor_now())));
  v_vat numeric;
  v_fee_rate numeric;
  v_fee_cap numeric;
  acc record;
  pr record;
  b record;
  s record;
  v_rate numeric;
  v_bands jsonb;
  v_mandate timestamptz;
  v_cumulative numeric;
  v_commission numeric;
  v_interest numeric;
  v_costs numeric;
  v_capital numeric;
begin
  -- ADMINISTRATOR ONLY. security definer, so row-level security does not apply. IS DISTINCT
  -- FROM, NOT <>: an unauthenticated caller gets NULL from current_user_role(), and
  -- `null <> 'Administrator'` is NULL rather than true.
  if not public.has_capability('finance.view') then
    raise exception 'Trust is for people with finance access.' using errcode = '42501';
  end if;

  select vat_rate into v_vat from public.firm_settings limit 1;
  /* TODAY'S TARIFF, because the promises are due from today onwards. */
  select rate, cap_excl_vat into v_fee_rate, v_fee_cap
    from public.annexure_b_tariffs
   where item = '9' and public.raptor_today() >= effective_from
     and (effective_to is null or public.raptor_today() <= effective_to)
   order by effective_from desc limit 1;
  if v_fee_rate is null then return; end if;

  for acc in
    select d.id, d.company_id, c.name as client, d.case_number,
           public.debtor_full_name(d.debtor_first_name, d.debtor_second_name, d.debtor_surname) as debtor,
           public.account_commission_rate(d.id) as rate,
           null::jsonb as commission_bands, c.mandate_signed_at
      from public.debtor_accounts d
      join public.companies c on c.id = d.company_id
     where exists (
       select 1 from public.promises_to_pay p
        where p.account_id = d.id
          and p.due_on between v_from and v_to
          /* OPEN ONES ONLY. A promise already kept is money that has arrived and is in the run
             already; a broken or cancelled one is not expected from anybody. */
          and p.status not in ('kept', 'broken', 'cancelled')
          and p.amount > 0)
  loop
    select * into b from public.engine_balances(acc.id, null);
    v_interest := b.interest; v_costs := b.costs; v_capital := b.capital;

    v_rate := acc.rate; v_bands := acc.commission_bands; v_mandate := acc.mandate_signed_at;
    v_cumulative := 0;
    if v_bands is not null then
      select coalesce(sum(a.to_capital), 0) into v_cumulative
        from public.payment_allocations a
        join public.debtor_accounts d2 on d2.id = a.account_id
       where d2.company_id = acc.company_id and a.status <> 'reversed'
         and (v_mandate is null or a.computed_at >= v_mandate);
    end if;

    account_id := acc.id; company_id := acc.company_id; client := acc.client;
    case_number := acc.case_number; debtor := acc.debtor;
    promises := 0; promised := 0; bf_share := 0; client_share := 0; vat := 0;
    first_due := null; last_due := null;

    for pr in
      select p.amount, p.due_on
        from public.promises_to_pay p
       where p.account_id = acc.id
         and p.due_on between v_from and v_to
         and p.status not in ('kept', 'broken', 'cancelled')
         and p.amount > 0
       order by p.due_on, p.id
    loop
      select * into s from public.finance_split(
        pr.amount, v_interest, v_costs, v_capital, v_vat, v_fee_rate, v_fee_cap);

      v_commission := coalesce(
        public.finance_commission(s.to_capital, v_rate, v_bands, v_cumulative), 0);
      v_cumulative := v_cumulative + s.to_capital;

      promises := promises + 1;
      promised := promised + pr.amount;
      /* WHAT BF EARNS: interest and costs recovered plus commission. The VAT is SARS's and is
         reported beside it rather than inside it, exactly as the account preview does. */
      bf_share := bf_share + s.to_interest + s.to_costs + v_commission;
      client_share := client_share + s.to_capital - v_commission - round(v_commission * v_vat, 2);
      vat := vat + round(v_commission * v_vat, 2);
      if first_due is null then first_due := pr.due_on; end if;
      last_due := pr.due_on;

      /* AND THE BALANCES MOVE ON, which is the point of the walk. */
      v_interest := v_interest - s.to_interest;
      v_costs := v_costs + s.fee_excl + s.fee_vat - s.to_costs;
      v_capital := v_capital - s.to_capital;
    end loop;

    if promises > 0 then return next; end if;
  end loop;
end $function$;
