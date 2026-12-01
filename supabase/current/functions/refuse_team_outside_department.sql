-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_team_outside_department()
CREATE OR REPLACE FUNCTION public.refuse_team_outside_department()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_want text; v_kind text;
begin
  if new.team_id is null then return new; end if;
  v_want := case
    when new.role in ('Sales Manager','Sales Representative') then 'Sales'
    when new.role in ('Liaison Manager','Liaison') then 'Communications'
    when new.role in ('Call Centre Manager','Pre-legal Team Leader','Pre-legal Agent') then 'Call centre'
    else null end;
  if v_want is null then return new; end if;
  select kind into v_kind from public.teams where id = new.team_id;
  if v_kind is distinct from v_want then
    raise exception '% works in %, so they cannot be in a % team.',
      new.role, v_want, coalesce(v_kind, 'missing')
      using errcode = 'check_violation';
  end if;
  return new;
end $function$;
