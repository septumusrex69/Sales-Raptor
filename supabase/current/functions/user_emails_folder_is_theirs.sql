-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- user_emails_folder_is_theirs()
CREATE OR REPLACE FUNCTION public.user_emails_folder_is_theirs()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.folder_id is not null and new.folder_id is distinct from old.folder_id
     and not exists (select 1 from public.mail_folders f where f.id = new.folder_id and f.user_id = new.user_id) then
    raise exception 'That folder is not yours.';
  end if;
  return new;
end
$function$;
