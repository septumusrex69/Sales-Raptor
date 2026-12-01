-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_balances()
CREATE OR REPLACE FUNCTION public.trust_balances()
 RETURNS TABLE(party text, who_id text, who_name text, who_detail text, balance numeric, entries bigint, last_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with by_party as (
    select e.party,
           case e.party when 'client' then e.company_id::text
                        when 'debtor' then coalesce(e.account_id::text, e.party)
                        else e.party end as who,
           sum(e.amount) as bal,
           count(*) as n,
           max(e.entry_at) as last_at
      from public.trust_creditor_entries e
     group by 1, 2
  )
  select b.party,
         b.who,
         case b.party
           when 'client' then coalesce(c.name, 'Unknown client')
           when 'debtor' then coalesce(nullif(btrim(coalesce(a.debtor_first_name, a.debtor_initials, '')
                                     || ' ' || coalesce(a.debtor_surname, '')), ''), 'Unknown debtor')
           when 'firm' then 'Bredell Ferreira'
           else 'Not yet identified'
         end,
         case b.party
           when 'client' then coalesce(c.code, '')
           when 'debtor' then coalesce(a.case_number, '')
           when 'firm' then 'Fees, interest and commission earned'
           else 'Receipts nobody has placed'
         end,
         round(b.bal, 2), b.n, b.last_at
    from by_party b
    left join public.companies c on b.party = 'client' and c.id::text = b.who
    left join public.debtor_accounts a on b.party = 'debtor' and a.id::text = b.who
   where public.has_capability('finance.view')
     and round(b.bal, 2) <> 0
   order by abs(b.bal) desc
$function$;
