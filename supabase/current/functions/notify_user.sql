-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- notify_user(p_user_id uuid, p_type text, p_message text, p_link text)
CREATE OR REPLACE FUNCTION public.notify_user(p_user_id uuid, p_type text, p_message text, p_link text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  new_id uuid;
begin
  -- Only staff may do this, and `auth.uid()` being null means no session at all.
  if auth.uid() is null then
    raise exception 'Not signed in.';
  end if;
  -- A notification for somebody who is not on the staff list is a typo, not a message.
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'No such person.';
  end if;

  insert into public.notifications (user_id, type, message, link)
  values (p_user_id, p_type, p_message, p_link)
  returning id into new_id;
  return new_id;
end;
$function$;
