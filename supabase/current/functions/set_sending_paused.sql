-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_sending_paused(p_paused boolean)
CREATE OR REPLACE FUNCTION public.set_sending_paused(p_paused boolean)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_at timestamptz;
begin
  if public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator may pause or resume sending.' using errcode = '42501';
  end if;
  perform set_config('raptor.sending_paused', 'on', true);
  update public.firm_settings
     set sending_paused_at = case when p_paused then coalesce(sending_paused_at, now()) end,
         sending_paused_by = case when p_paused then coalesce(sending_paused_by, auth.uid()) end
   where id = true
  returning sending_paused_at into v_at;
  perform set_config('raptor.sending_paused', 'off', true);
  return v_at;
end;
$function$;
