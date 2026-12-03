-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- client_code_on_won()
CREATE OR REPLACE FUNCTION public.client_code_on_won()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.stage = 'Won' and new.company_id is not null then
    update public.companies c set code = public.propose_client_code(c.name, c.id)
     where c.id = new.company_id and c.code is null and c.parent_company_id is null;
  end if;
  return new;
end;
$function$;
