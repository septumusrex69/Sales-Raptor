-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- fee_split(p_account uuid, p_exclude_payment uuid, p_new_fee_incl numeric, p_new_fee_day date, p_taken_before numeric, p_to_costs numeric, p_interest_pending numeric)
CREATE OR REPLACE FUNCTION public.fee_split(p_account uuid, p_exclude_payment uuid, p_new_fee_incl numeric, p_new_fee_day date, p_taken_before numeric, p_to_costs numeric, p_interest_pending numeric DEFAULT 0)
 RETURNS TABLE(rf_total numeric, rf_cant numeric, rf_retained numeric, to_receipt_fees numeric, fees_total numeric, fees_cant numeric, fees_retained numeric, to_fees numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  /* FEES ARE ORDERED ON THE FIRM'S DAY (Raptor H22, finance review 3 Dec). `date(incurred_at)` is the UTC day, so a
     fee raised between midnight and 02:00 in Johannesburg was filed under the day before -- ahead of a payment it came
     after. The new receipt fee is dated at the firm's midnight for the same reason. */
  with room as (select public.in_duplum_cost_room(p_account, p_interest_pending) as mm),
  fee_rows as (
    select 0 as sk, f.id, f.incurred_at,
           (f.counts_toward_fee_cap is not true) as is_receipt,
           f.amount_excl_vat + coalesce(f.vat_amount, 0) as incl,
           (public.fee_stands(f.cancelled_at, f.legacy_name) and f.billed is not false) as stands
      from public.account_fees_net f
     where f.account_id = p_account
       and (p_exclude_payment is null
            or coalesce(f.payment_id, '00000000-0000-0000-0000-000000000000'::uuid)
               is distinct from p_exclude_payment)
    union all
    select 1, '00000000-0000-0000-0000-000000000000'::uuid,
           (coalesce(p_new_fee_day, public.raptor_today())::timestamp at time zone 'Africa/Johannesburg'),
           true, greatest(coalesce(p_new_fee_incl, 0), 0), true
  ),
  roomed as (
    select r.*,
           /* THE NEW RECEIPT FEE TAKES ROOM TOO (S23, Stephan 23 Nov: "The cap still needs to obide by the induplum
              rule"). It is ordered after every standing fee on or before its day, so raised_before for it is
              exactly the room payment_split measured; what does not fit is rf_cant, the in duplum amount. */
           coalesce(sum(case when r.stands and r.sk = 0 then r.incl else 0 end)
             over (order by (r.incurred_at at time zone 'Africa/Johannesburg')::date, r.sk, r.incurred_at, r.id
                   rows between unbounded preceding and 1 preceding), 0) as raised_before
      from fee_rows r
  ),
  payable as (
    select r.sk, r.id, r.incurred_at, r.is_receipt, r.incl,
           case when not r.stands then 0
                when r.sk = 1 then least(greatest((select mm from room) - r.raised_before, 0), r.incl)
                else least(greatest((select mm from room) - r.raised_before, 0), r.incl) end as can
      from roomed r
  ),
  ordered as (
    select p.*,
           coalesce(sum(p.can) over (order by (p.incurred_at at time zone 'Africa/Johannesburg')::date, p.sk, p.incurred_at, p.id
                                     rows between unbounded preceding and 1 preceding), 0)
             as settled_before
      from payable p
  ),
  split as (
    select o.is_receipt, o.incl, o.can,
           least(greatest(coalesce(p_taken_before, 0) - o.settled_before, 0), o.can) as was,
           least(greatest(coalesce(p_taken_before, 0) + coalesce(p_to_costs, 0)
                          - o.settled_before, 0), o.can) as now_
      from ordered o
  )
  select
    coalesce(sum(incl) filter (where is_receipt), 0),
    coalesce(sum(incl - can) filter (where is_receipt), 0),
    coalesce(sum(was) filter (where is_receipt), 0),
    coalesce(sum(now_ - was) filter (where is_receipt), 0),
    coalesce(sum(incl) filter (where not is_receipt), 0),
    coalesce(sum(incl - can) filter (where not is_receipt), 0),
    coalesce(sum(was) filter (where not is_receipt), 0),
    coalesce(sum(now_ - was) filter (where not is_receipt), 0)
  from split
$function$;
