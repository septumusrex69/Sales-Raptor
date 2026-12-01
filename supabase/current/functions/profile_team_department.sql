-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- profile_team_department()
CREATE OR REPLACE FUNCTION public.profile_team_department()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_name text;
begin
  if new.team_id is not null then
    select t.department_id into new.department_id from public.teams t where t.id = new.team_id;
  end if;
  if tg_op = 'UPDATE' then
    if old.team_id is not null and new.team_id is distinct from old.team_id then
      select t.name into v_name from public.teams t where t.id = old.team_id and t.lead_id = new.id;
      if found then
        raise exception '% leads % -- choose another lead for % first.', new.name, v_name, v_name
          using errcode = 'check_violation';
      end if;
    end if;
    if old.department_id is not null and new.department_id is distinct from old.department_id then
      select d.name into v_name from public.departments d where d.id = old.department_id and d.head_id = new.id;
      if found then
        raise exception '% is the head of % -- choose another head for % first.', new.name, v_name, v_name
          using errcode = 'check_violation';
      end if;
    end if;
  end if;
  return new;
end $function$;
