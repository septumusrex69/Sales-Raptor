-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- profile_start_date_history()
CREATE OR REPLACE FUNCTION public.profile_start_date_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    if new.start_date is null then return new; end if;
  elsif new.start_date is not distinct from old.start_date then
    return new;
  end if;
  insert into public.employee_profile_history (user_id, field, old_value, new_value, changed_by, changed_at)
  values (new.id, 'start_date',
          case when tg_op = 'UPDATE' then old.start_date::text end,
          new.start_date::text, auth.uid(), public.raptor_now());
  return new;
end $function$;
