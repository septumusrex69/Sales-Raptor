-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- accounts_ready_to_close(p_accounts uuid[])
CREATE OR REPLACE FUNCTION public.accounts_ready_to_close(p_accounts uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(account_id uuid, account_number text, case_number text, debtor text, company_id uuid, client text, kind text, settlement_id uuid, settlement_amount numeric, paid_toward numeric, capital_outstanding numeric, last_paid_on date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with settled as (
    select s.account_id, s.id as settlement_id, s.amount,
           coalesce((
             select sum(p.amount) from public.account_payments p
              where p.account_id = s.account_id
                and p.approved_at is not null
                and p.reversed_at is null and p.rejected_at is null and p.suspended_at is null
                and (p.received_at at time zone 'Africa/Johannesburg')::date
                    between (s.proposed_at at time zone 'Africa/Johannesburg')::date
                        and coalesce(s.expires_on, public.settlement_today())
           ), 0) as paid
      from public.account_settlements s
     where s.status = 'approved'
       and (p_accounts is null or s.account_id = any(p_accounts))
  ), found as (
    select st.account_id, 'settled'::text as kind, st.settlement_id, st.amount, st.paid
      from settled st
     where st.paid >= st.amount
    union all
    select d.id, 'residue', null::uuid, null::numeric, null::numeric
      from public.debtor_accounts d
     where d.ended_as is null
       and coalesce(d.capital_handed_over, 0) > 0
       and d.capital_outstanding < 50
       and exists (select 1 from public.account_payments p
                    where p.account_id = d.id and p.approved_at is not null
                      and p.reversed_at is null and p.rejected_at is null)
       and (p_accounts is null or d.id = any(p_accounts))
       and not exists (select 1 from settled st where st.account_id = d.id and st.paid >= st.amount)
  )
  select d.id, d.account_number, d.case_number,
         nullif(btrim(coalesce(d.debtor_first_name, '') || ' ' || coalesce(d.debtor_surname, '')), ''),
         d.company_id, c.name,
         f.kind, f.settlement_id, f.amount, f.paid, d.capital_outstanding,
         (select max((p.received_at at time zone 'Africa/Johannesburg')::date)
            from public.account_payments p
           where p.account_id = d.id and p.approved_at is not null
             and p.reversed_at is null and p.rejected_at is null)
    from found f
    join public.debtor_accounts d on d.id = f.account_id
    left join public.companies c on c.id = d.company_id
   where d.ended_as is null
   order by c.name nulls last, d.account_number
$function$;
