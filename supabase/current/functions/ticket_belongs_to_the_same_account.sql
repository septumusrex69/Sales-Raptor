-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- ticket_belongs_to_the_same_account()
CREATE OR REPLACE FUNCTION public.ticket_belongs_to_the_same_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ticket uuid;
  v_ticket_account uuid;
begin
  /* ONE FUNCTION, TWO TABLES, because it is one rule: a ticket link may only point at a ticket on
     the row's own account. Both tables call their account column `account_id`; only the name of
     the link differs, and plpgsql resolves the field when the branch runs. */
  if tg_table_name = 'account_documents' then
    v_ticket := new.query_id;
  else
    v_ticket := new.query_id;
  end if;
  if v_ticket is null then return new; end if;

  select account_id into v_ticket_account from public.account_queries where id = v_ticket;

  /* A SHEET TICKET'S OWN MAIL (S15): no account on the ticket and none on the email -- both sides
     agree there is no debtor, which is the one case the rule can answer for a sheet. Mail only:
     a document still needs an account to be filed on. */
  if tg_table_name = 'account_emails' and v_ticket_account is null and new.account_id is null
     and exists (select 1 from public.account_queries where id = v_ticket) then
    return new;
  end if;

  /* A SHEET-LEVEL TICKET HAS NO ACCOUNT. It may not be linked to an account's row: "belongs to the
     same account" is unanswerable when one side has none, and unanswerable is not the same as yes. */
  if v_ticket_account is null or new.account_id is null or v_ticket_account <> new.account_id then
    raise exception 'That ticket belongs to a different account.' using errcode = '23503';
  end if;
  return new;
end $function$;
