-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- business_drawings(p_from date, p_to date)
CREATE OR REPLACE FUNCTION public.business_drawings(p_from date, p_to date)
 RETURNS TABLE(id uuid, entry_at timestamp with time zone, amount numeric, reference text, drawn_by text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select e.id, e.entry_at, -e.amount,
         substring(e.reason from length('Drawn to the business account - ') + 1),
         p.name
    from public.trust_creditor_entries e
    left join public.profiles p on p.id = e.created_by
   where e.party = 'firm'
     and public.firm_entry_kind(e.reason) = 'drawing'
     and (e.entry_at at time zone 'Africa/Johannesburg')::date between p_from and p_to
     and public.has_capability('business.view')
   order by e.entry_at desc
$function$;
