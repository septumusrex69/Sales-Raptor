-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- recovery_reasons(p_ids uuid[])
CREATE OR REPLACE FUNCTION public.recovery_reasons(p_ids uuid[])
 RETURNS TABLE(reason_key text, source text, label text, accounts integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with x as (
    select public.write_off_reason_key(a.ended_as, a.ended_reason, a.write_off_reason) k,
           case when a.ended_as = 'written_off' then btrim(a.ended_reason) else btrim(a.write_off_reason) end raw
      from public.debtor_accounts a
     where a.id = any(p_ids) and public.has_capability('campaign.run')
       and a.book = 'closed' and not coalesce(a.prescribed, false)
       and public.recovery_closure(a.ended_as, a.status, a.write_off_reason) = 'written_off'
  ), forms as (
    select k, raw, count(*) n from x group by k, raw
  )
  select k, split_part(k, ':', 1),
         case when k = 'none' then 'No reason recorded'
              else (array_agg(raw order by n desc, raw collate "C"))[1] end,
         sum(n)::int
    from forms group by k order by sum(n) desc, k
$function$;
