-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- profile_status_locks_sign_in()
CREATE OR REPLACE FUNCTION public.profile_status_locks_sign_in()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if new.status = 'Inactive' then
    update auth.users set banned_until = now() + interval '100 years' where id = new.id;
    delete from auth.sessions where user_id = new.id;
  elsif new.status = 'Active' then
    update auth.users set banned_until = null where id = new.id;
  end if;
  return new;
end $function$;
