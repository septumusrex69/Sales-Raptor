-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- clients_awaiting_first_handover()
CREATE OR REPLACE FUNCTION public.clients_awaiting_first_handover()
 RETURNS TABLE(company_id uuid, name text, mandate_signed_at timestamp with time zone, account_owner_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select c.id, c.name, c.mandate_signed_at, c.account_owner_id
    from public.companies c
   where c.parent_company_id is null
     and c.mandate_signed_at is not null
     and not exists (
       select 1 from public.debtor_accounts a
         join public.companies s on s.id = a.company_id
        where s.id = c.id or s.parent_company_id = c.id)
   order by c.mandate_signed_at;
$function$;
