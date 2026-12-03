-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_application_notify()
CREATE OR REPLACE FUNCTION public.leave_application_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_name text;
begin
  select nullif(btrim(name), '') into v_name from public.profiles where id = new.user_id;
  insert into public.notifications (user_id, type, message, link)
  select a, 'leave.applied',
         coalesce(v_name, 'Somebody') || ' applied for ' || trim_scale(new.days)::text || ' day'
           || case when new.days = 1 then '' else 's' end || ' of ' || new.kind || ' leave from '
           || to_char(new.starts_on, 'FMDD Mon YYYY') || ' to ' || to_char(new.ends_on, 'FMDD Mon YYYY') || '. Waiting for your approval.',
         '/people/leave'
    from public.leave_approvers(new.user_id) a;
  return new;
end $function$;
