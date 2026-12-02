-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trusted_devices_remove(p_user_id uuid, p_device_id uuid)
CREATE OR REPLACE FUNCTION public.trusted_devices_remove(p_user_id uuid, p_device_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  if p_user_id is distinct from auth.uid()
     and public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator can remove somebody else''s devices.';
  end if;
  delete from public.trusted_devices d
   where d.user_id = p_user_id
     and (p_device_id is null or d.id = p_device_id);
  get diagnostics n = row_count;
  return n;
end
$function$;
