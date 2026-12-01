-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trusted_device_seen(p_device_id text)
CREATE OR REPLACE FUNCTION public.trusted_device_seen(p_device_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or p_device_id is null or p_device_id !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  update public.trusted_devices
     set last_seen_at = now()
   where user_id = auth.uid()
     and device_hash = encode(sha256(convert_to(p_device_id, 'UTF8')), 'hex');
  return found;
end
$function$;
