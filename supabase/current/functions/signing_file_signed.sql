-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_file_signed()
CREATE OR REPLACE FUNCTION public.signing_file_signed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.state = 'signed' and coalesce(old.state, '') <> 'signed' and new.account_id is not null then
    insert into public.account_documents
      (account_id, name, storage_path, mime_type, kind, notes, uploaded_by_name, signing_request_id)
    values (
      new.account_id,
      new.title || ' — signed',
      'signing/' || new.token,
      'application/pdf',
      'Signed document',
      case when coalesce(new.signed_name, '') <> ''
        then 'Signed online by ' || new.signed_name else 'Signed online' end,
      coalesce(new.signed_name, 'The debtor'),
      new.id
    )
    on conflict (signing_request_id) where signing_request_id is not null do nothing;
  end if;
  return new;
end $function$;
