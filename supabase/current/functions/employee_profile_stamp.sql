-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- employee_profile_stamp()
CREATE OR REPLACE FUNCTION public.employee_profile_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k text;
  o jsonb;
  n jsonb;
begin
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'A profile belongs to one person and cannot be moved to another.' using errcode = '22023';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := public.raptor_now();
  o := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  n := to_jsonb(new);
  -- coalesce to JSON null on both sides, or a field left empty on a new profile reads as a change.
  -- The start date is no longer here: it is profiles.start_date, written by profile_start_date_history.
  foreach k in array array['job_title', 'ended_on', 'pay_basis', 'basic_salary', 'notes', 'employee_number'] loop
    if coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.employee_profile_history (user_id, field, old_value, new_value, changed_by, changed_at)
      values (new.user_id, k, o ->> k, n ->> k, auth.uid(), public.raptor_now());
    end if;
  end loop;
  return new;
end $function$;
