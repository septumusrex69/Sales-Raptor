-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_email_set_correspondent()
CREATE OR REPLACE FUNCTION public.account_email_set_correspondent()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  /* MAIL ON A SHEET TICKET IS THE CLIENT'S, always: a sheet has no debtor to write to or hear from. */
  if new.account_id is null then
    new.correspondent := 'client';
    return new;
  end if;
  new.correspondent := public.account_email_correspondent(new.account_id, new.debtor_address, new.in_reply_to);
  return new;
end $function$;
