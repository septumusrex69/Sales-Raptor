-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- parked_credits()
CREATE OR REPLACE FUNCTION public.parked_credits()
 RETURNS TABLE(allocation_id uuid, account_id uuid, case_number text, debtor text, client text, amount numeric, parked_on date, ripe_on date, ripe boolean, taken_at timestamp with time zone, reason text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select a.id, a.account_id, d.case_number,
         coalesce(nullif(btrim(coalesce(d.debtor_first_name, d.debtor_initials, '')
           || ' ' || coalesce(d.debtor_surname, '')), ''), 'Unknown debtor'),
         c.name, a.excess_credit,
         (a.excess_decided_at at time zone 'Africa/Johannesburg')::date,
         a.excess_parked_until,
         a.excess_parked_until <= public.raptor_today(),
         a.excess_taken_at,
         a.excess_taken_reason
    from public.payment_allocations a
    join public.debtor_accounts d on d.id = a.account_id
    left join public.companies c on c.id = d.company_id
   where public.has_capability('finance.view')
     and a.excess_disposal = 'parked'
   order by a.excess_parked_until
$function$;
