-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- check_template_attachment()
CREATE OR REPLACE FUNCTION public.check_template_attachment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  attached record;
begin
  if new.attachment_id is null then
    return new;
  end if;
  if new.attachment_id = new.id then
    raise exception 'A template cannot attach itself.';
  end if;
  select kind, scope into attached from public.message_templates where id = new.attachment_id;
  if attached.kind is distinct from 'letter' then
    raise exception 'Only a letter can be attached to an email (tried to attach a %).', attached.kind;
  end if;
  if attached.scope is distinct from new.scope then
    raise exception 'A % email cannot attach a % letter.', new.scope, attached.scope;
  end if;
  return new;
end;
$function$;
