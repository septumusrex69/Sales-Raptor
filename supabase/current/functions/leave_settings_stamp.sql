-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_settings_stamp()
CREATE OR REPLACE FUNCTION public.leave_settings_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k text;
  o jsonb;
  n jsonb;
  v_user uuid;
begin
  new.updated_by := auth.uid();
  new.updated_at := public.raptor_now();
  o := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  n := to_jsonb(new);
  v_user := (n ->> 'user_id')::uuid;
  foreach k in array case when tg_table_name = 'leave_person_settings' then array['carry_cap']
                          else array['carry_cap', 'year_start_month', 'year_start_day', 'carried_expiry_months', 'also_approvers'] end loop
    if coalesce(o -> k, 'null'::jsonb) is distinct from coalesce(n -> k, 'null'::jsonb) then
      insert into public.leave_setting_changes (setting, user_id, old_value, new_value, changed_by, changed_at)
      values (k, v_user, o ->> k, n ->> k, auth.uid(), public.raptor_now());
    end if;
  end loop;
  return new;
end $function$;
