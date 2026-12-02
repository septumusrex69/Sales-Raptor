-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_close_account(p_account uuid)
CREATE OR REPLACE FUNCTION public.may_close_account(p_account uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- SECURITY DEFINER for the same reason current_user_role is: it reads the caller's own profile
  -- and the client's liaison, and must answer the same whatever the caller may read. The liaison
  -- of a sub-account's main client counts too: the portal and the client page treat a client and
  -- its sub-accounts as one relationship, looked after by one liaison.
  select coalesce(public.current_user_role() = 'Administrator', false)
      or exists (
        select 1
          from public.debtor_accounts a
          join public.companies c on c.id = a.company_id
          left join public.companies parent on parent.id = c.parent_company_id
         where a.id = p_account
           and auth.uid() is not null
           and (c.account_owner_id = auth.uid() or parent.account_owner_id = auth.uid()))
$function$;
