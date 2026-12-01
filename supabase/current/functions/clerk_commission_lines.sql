-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clerk_commission_lines(p_from date, p_to date, p_user uuid)
CREATE OR REPLACE FUNCTION public.clerk_commission_lines(p_from date, p_to date, p_user uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, account_id uuid, case_number text, debtor text, company_id uuid, client text, received_on date, approved_on date, reversed_on date, reversal_reason text, amount numeric, paid_to_client boolean, holder_id uuid, holder_source text, client_rate numeric, client_rate_source text, account_override numeric, account_override_set boolean, account_override_reason text, client_override numeric, client_override_set boolean, client_override_reason text, payover_run_id uuid, counts_on date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from timestamptz := p_from::timestamp at time zone 'Africa/Johannesburg';
  v_to timestamptz := (p_to + 1)::timestamp at time zone 'Africa/Johannesburg';
begin
  if not public.has_capability('people.pay') then
    raise exception 'Pay is not yours to see.' using errcode = '42501';
  end if;
  return query
  select p.id, p.account_id, d.case_number,
         nullif(btrim(concat_ws(' ', d.debtor_first_name, d.debtor_surname)), ''),
         d.company_id, co.name,
         (p.received_at at time zone 'Africa/Johannesburg')::date,
         (p.approved_at at time zone 'Africa/Johannesburg')::date,
         (p.reversed_at at time zone 'Africa/Johannesburg')::date,
         p.reversal_reason,
         p.amount, coalesce(p.paid_to_client, false),
         h.user_id, h.source,
         coalesce(al.commission_rate, public.account_commission_rate(p.account_id)),
         case when al.commission_rate is not null then 'receipt'
              when public.account_commission_rate(p.account_id) is not null then 'account' end,
         ao.rate, coalesce(ao.rate is not null, false), ao.reason,
         cov.rate, coalesce(cov.rate is not null, false), cov.reason,
         pr.payover_run_id,
         k.counts_on
    from public.account_payments p
    join public.debtor_accounts d on d.id = p.account_id
    left join public.companies co on co.id = d.company_id
    cross join lateral (
      select case when coalesce(p.paid_to_client, false) or p.approved_at is not null
                  then public.payment_cycle_day(p) end as counts_on,
             case when coalesce(p.paid_to_client, false) then p.received_at
                  else coalesce(p.approved_at, p.received_at) end as counts_at
    ) k
    left join lateral (
      select dh.user_id, dh.source
        from public.account_desk_history dh
       where dh.account_id = p.account_id
         and dh.effective_from <= k.counts_at
       order by dh.effective_from desc
       limit 1
    ) h on true
    left join lateral (
      select a.commission_rate
        from public.payment_allocations a
       where a.payment_id = p.id and a.commission_rate is not null
       order by a.computed_at desc
       limit 1
    ) al on true
    left join lateral (
      select a.payover_run_id
        from public.payment_allocations a
       where a.payment_id = p.id and a.payover_run_id is not null
       order by a.computed_at desc
       limit 1
    ) pr on true
    left join lateral (
      select o.rate, o.reason
        from public.clerk_commission_overrides o
       where o.account_id = p.account_id
         and o.effective_from <= coalesce(k.counts_on, (p.received_at at time zone 'Africa/Johannesburg')::date)
       order by o.effective_from desc, o.set_at desc
       limit 1
    ) ao on true
    left join lateral (
      select o.rate, o.reason
        from public.clerk_commission_overrides o
       where o.company_id = d.company_id
         and o.effective_from <= coalesce(k.counts_on, (p.received_at at time zone 'Africa/Johannesburg')::date)
       order by o.effective_from desc, o.set_at desc
       limit 1
    ) cov on true
   where p.source not in ('moved', 'correction') and p.rejected_at is null and not p.is_demo
     and ((not coalesce(p.paid_to_client, false) and k.counts_on between p_from and p_to)
          or (coalesce(p.paid_to_client, false) and public.payment_cycle_day(p) <= p_to)
          or (p.reversed_at >= v_from and p.reversed_at < v_to))
     and (p_user is null or h.user_id = p_user)
   order by coalesce(k.counts_on, (p.received_at at time zone 'Africa/Johannesburg')::date), p.id;
end $function$;
