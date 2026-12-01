-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_non_letter_attachment()
CREATE OR REPLACE FUNCTION public.refuse_non_letter_attachment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare k text;
begin
  if new.attachment_id is null then return new; end if;
  if new.attachment_id = new.id then
    raise exception 'A template cannot attach itself.' using errcode = 'check_violation';
  end if;
  select kind into k from public.message_templates where id = new.attachment_id;
  if k is null then
    raise exception 'That attachment is not a template in the library.' using errcode = 'check_violation';
  end if;
  if k <> 'letter' then
    raise exception 'An email can only attach a letter, and that one is a %.', k
      using errcode = 'check_violation';
  end if;
  return new;
end $function$;
