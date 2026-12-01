-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- may_load_accounts(p_company uuid)
CREATE OR REPLACE FUNCTION public.may_load_accounts(p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select public.has_capability('handover.upload')
     and (
       public.current_user_role() = 'Administrator'
       or exists (
         select 1
           from public.companies c
           join public.profiles liaison on liaison.id = c.account_owner_id
           join public.profiles me on me.id = auth.uid()
          where c.id = p_company
            and (liaison.id = me.id
                 or (me.department_id is not null and liaison.department_id = me.department_id))
       )
     )
$function$;
