-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_account_mail_fields()
CREATE OR REPLACE FUNCTION public.protect_account_mail_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or public.current_user_role() = 'Administrator' then
    return new;
  end if;
  new.account_id := old.account_id;
  new.query_id := old.query_id;
  new.direction := old.direction;
  new.subject := old.subject;
  new.body := old.body;
  new.debtor_address := old.debtor_address;
  new.message_id := old.message_id;
  new.received_by := old.received_by;
  new.occurred_at := old.occurred_at;
  new.attachment_names := old.attachment_names;
  new.email_folder := old.email_folder;
  new.email_uid := old.email_uid;
  new.correspondent := old.correspondent;
  return new;
end $function$;
