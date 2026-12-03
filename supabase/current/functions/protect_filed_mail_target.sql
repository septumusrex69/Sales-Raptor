-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- protect_filed_mail_target()
CREATE OR REPLACE FUNCTION public.protect_filed_mail_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- `is distinct from`, never a bare `<>`: NULL is not an Administrator, and a comparison that
  -- yields NULL would skip every line below.
  if not public.has_capability('mail.refile') then
    -- Only ever re-assert a link that was ALREADY set. Filing unfiled mail stays open to
    -- everyone, which is the everyday action.
    -- S10: and so is UNMATCHING it from a debtor account -- clearing the link, never pointing it
    -- at another account. Moving to a different account stays mail.refile.
    if old.linked_account_id is not null and new.linked_account_id is not null then
      new.linked_account_id := old.linked_account_id;
    end if;
    if old.linked_lead_id is not null then new.linked_lead_id := old.linked_lead_id; end if;
    if old.linked_deal_id is not null then new.linked_deal_id := old.linked_deal_id; end if;
    if old.linked_company_id is not null then new.linked_company_id := old.linked_company_id; end if;
    if old.linked_contact_id is not null then new.linked_contact_id := old.linked_contact_id; end if;
  end if;
  return new;
end;
$function$;
