-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_wakes_on_account()
CREATE OR REPLACE FUNCTION public.client_wakes_on_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.companies c
     set dormant_at = null, dormant_reason = null, dormant_by = null,
         liaison_needed = not exists (select 1 from public.profiles p
                                       where p.id = c.account_owner_id
                                         and p.role in ('Liaison', 'Liaison Manager')
                                         and p.status = 'Active')
   where c.id = new.company_id and c.dormant_at is not null;
  return new;
end
$function$;
