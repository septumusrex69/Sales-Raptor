-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- unmatch_email(p_account uuid, p_account_email uuid, p_user_email uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.unmatch_email(p_account uuid, p_account_email uuid DEFAULT NULL::uuid, p_user_email uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_msg text;
  v_mail integer;
  v_copies integer;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to unmatch an email.' using errcode = '42501';
  end if;
  if p_account_email is null and p_user_email is null then
    raise exception 'Say which email to unmatch.' using errcode = '22023';
  end if;
  select coalesce(
    (select e.message_id from public.account_emails e where e.id = p_account_email and e.account_id = p_account),
    (select u.message_id from public.user_emails u where u.id = p_user_email and u.linked_account_id = p_account)
  ) into v_msg;
  select name into v_name from public.profiles where id = auth.uid();

  update public.user_emails
     set linked_account_id = null, moved_from_account_id = p_account,
         moved_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         linked_at = public.raptor_now(), linked_by = auth.uid()
   where linked_account_id = p_account
     and (id = p_user_email or (v_msg is not null and message_id = v_msg));
  get diagnostics v_mail = row_count;

  update public.account_emails
     set unmatched_at = public.raptor_now(), unmatched_by = auth.uid(), unmatched_by_name = v_name,
         unmatched_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where account_id = p_account and unmatched_at is null
     and (id = p_account_email or (v_msg is not null and message_id = v_msg));
  get diagnostics v_copies = row_count;

  if v_mail + v_copies = 0 then
    raise exception 'That email has already been unmatched.' using errcode = 'P0002';
  end if;
  return v_mail + v_copies;
end
$function$;
