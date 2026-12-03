-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- team_department_moves_members()
CREATE OR REPLACE FUNCTION public.team_department_moves_members()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  update public.profiles
     set department_id = new.department_id
   where team_id = new.id
     and department_id is distinct from new.department_id;
  return new;
end $function$;
