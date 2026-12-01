-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trace_campaign_funnel(p_campaign uuid)
CREATE OR REPLACE FUNCTION public.trace_campaign_funnel(p_campaign uuid)
 RETURNS TABLE(account_id uuid, case_number text, debtor text, referred_at timestamp with time zone, searched_at timestamp with time zone, details_at timestamp with time zone, contact_at timestamp with time zone, promised_at timestamp with time zone, promised numeric, paid numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (
    select 1 from public.profiles where id = auth.uid() and status = 'Active'
  ), shift as (
    select (((now() at time zone 'Africa/Johannesburg')::date - public.raptor_today()) * interval '1 day') d
  ), ref as (
    select d.account_id, min(d.created_at) t0
      from public.diary_entries d
      join public.campaigns c on c.id = d.campaign_id and c.call_kind = 'trace'
     where d.campaign_id = p_campaign and exists (select 1 from me)
     group by d.account_id
  ), s1 as (
    select ref.*,
      least(
        (select min(t.created_at) from public.account_traces t where t.account_id = ref.account_id and t.created_at >= ref.t0),
        (select min(f.created_at) from public.account_fees f where f.account_id = ref.account_id
            and f.annexure_item = '4c' and f.created_at >= ref.t0)) searched_at,
      least(
        (select min(k.created_at) from public.account_contacts k where k.account_id = ref.account_id and k.created_at >= ref.t0),
        (select min(k.verified_at + (select d from shift)) from public.account_contacts k where k.account_id = ref.account_id
            and k.verified_at + (select d from shift) >= ref.t0),
        (select min(i.outcome_at + (select d from shift)) from public.account_trace_items i where i.account_id = ref.account_id
            and i.outcome = 'verified' and i.outcome_at + (select d from shift) >= ref.t0)) details_at
      from ref
  ), s2 as (
    select s1.*,
      case when s1.details_at is null then null else
        (select min(f.created_at) from public.account_fees f where f.account_id = s1.account_id
            and f.annexure_item = '7' and f.created_at >= s1.details_at) end contact_at
      from s1
  ), s3 as (
    select s2.*,
      case when s2.contact_at is null then null else
        (select min(p.created_at) from public.promises_to_pay p where p.account_id = s2.account_id and p.created_at >= s2.contact_at) end promised_at,
      case when s2.contact_at is null then null else
        (select sum(coalesce(p.total_promised, p.amount)) from public.promises_to_pay p where p.account_id = s2.account_id and p.created_at >= s2.contact_at) end promised,
      case when s2.contact_at is null then null else
        (select sum(m.amount) from public.account_payments m where m.account_id = s2.account_id and m.created_at >= s2.contact_at
            and m.reversed_at is null and m.rejected_at is null and not coalesce(m.is_demo, false)) end paid
      from s2
  )
  select s3.account_id, a.case_number,
         nullif(btrim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)), ''),
         s3.t0, s3.searched_at, s3.details_at, s3.contact_at, s3.promised_at, s3.promised, s3.paid
    from s3 join public.debtor_accounts a on a.id = s3.account_id
   order by a.case_number
$function$;
