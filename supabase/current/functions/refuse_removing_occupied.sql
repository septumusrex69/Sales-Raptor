-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_removing_occupied()
CREATE OR REPLACE FUNCTION public.refuse_removing_occupied()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_table_name = 'teams' and exists (select 1 from public.profiles p where p.team_id = old.id) then
    raise exception '% still has people in it. Move them first.', old.name using errcode = 'check_violation';
  end if;
  if tg_table_name = 'departments' and (
       exists (select 1 from public.teams t where t.department_id = old.id)
    or exists (select 1 from public.profiles p where p.department_id = old.id)) then
    raise exception '% still has teams or people in it. Move them first.', old.name using errcode = 'check_violation';
  end if;
  return old;
end $function$;
