-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_for_payment(p_account uuid, p_amount numeric, p_day date, p_exclude_payment uuid)
CREATE OR REPLACE FUNCTION public.settlement_for_payment(p_account uuid, p_amount numeric, p_day date, p_exclude_payment uuid)
 RETURNS account_settlements
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  /* A REPLAY FINDS THE SETTLEMENT THE PAYMENT ALREADY PAID (finance review, 30 Nov). First time round the offer is
     'approved' and nothing else has been received towards it. By the time another payment on the account is reversed
     and this one is replayed, the offer is 'paid' and a later receipt may sit inside its window -- so the same
     payment was split 50/50, or held as credit, the second time. reallocate_account names the payments it is
     replaying that were split as a settlement; for those the paid offer still counts and nothing disqualifies it.
     And only an EARLIER receipt was ever "something else received towards it": one captured after this payment
     cannot have been there when it was split. */
  with me as (
    select coalesce(p_exclude_payment::text = any(string_to_array(
             coalesce(current_setting('raptor.replay_settlement', true), ''), ',')), false) as was,
           (select x.created_at from public.account_payments x where x.id = p_exclude_payment) as made
  )
  select s.* from public.account_settlements s, me
   where s.account_id = p_account
     and (s.status = 'approved' or (me.was and s.status = 'paid'))
     and s.snap_capital is not null
     and p_day between (s.proposed_at at time zone 'Africa/Johannesburg')::date and s.expires_on
     and round(coalesce(p_amount, 0), 2) >= s.amount
     and (me.was or not exists (
       select 1 from public.account_payments p
        where p.account_id = s.account_id
          and p.id is distinct from p_exclude_payment
          and p.approved_at is not null
          and p.reversed_at is null and p.rejected_at is null and p.suspended_at is null
          and (me.made is null or p.created_at < me.made)
          and (p.received_at at time zone 'Africa/Johannesburg')::date
              between (s.proposed_at at time zone 'Africa/Johannesburg')::date and s.expires_on))
   order by s.approved_at desc
   limit 1
$function$;
