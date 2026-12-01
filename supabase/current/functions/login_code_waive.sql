-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- login_code_waive(p_user_id uuid)
CREATE OR REPLACE FUNCTION public.login_code_waive(p_user_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_until timestamptz := now() + interval '30 minutes';
begin
  if public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator can let somebody in without a code.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Another Administrator has to do this for you.';
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = p_user_id and p.role = 'Administrator' and p.status = 'Active') then
    raise exception 'Only an active Administrator is asked for a code.';
  end if;
  insert into public.login_code_waivers (user_id, granted_by, expires_at)
  values (p_user_id, auth.uid(), v_until)
  on conflict (user_id) do update
    set granted_by = excluded.granted_by, expires_at = excluded.expires_at;
  return v_until;
end
$function$;
