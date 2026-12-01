-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_email_correspondent(p_account uuid, p_address text, p_in_reply_to text)
CREATE OR REPLACE FUNCTION public.account_email_correspondent(p_account uuid, p_address text, p_in_reply_to text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with a as (select lower(trim(coalesce(p_address, ''))) as addr),
  co as (
    select da.company_id, c.parent_company_id
    from debtor_accounts da left join companies c on c.id = da.company_id
    where da.id = p_account
  )
  select case
    when exists (
      select 1 from account_contacts ac, a
      where ac.account_id = p_account and ac.kind = 'email' and lower(trim(ac.value)) = a.addr
    ) then 'debtor'
    when exists (
      select 1 from companies k, co, a
      where a.addr <> '' and k.id in (co.company_id, co.parent_company_id) and lower(trim(k.email)) = a.addr
    ) or exists (
      select 1 from contacts p, co, a
      where a.addr <> '' and p.company_id in (co.company_id, co.parent_company_id) and lower(trim(p.email)) = a.addr
    ) or exists (
      select 1 from client_portal_users u, co, a
      where a.addr <> '' and u.company_id in (co.company_id, co.parent_company_id) and lower(trim(u.email)) = a.addr
    ) or exists (
      select 1 from account_emails r
      where p_in_reply_to is not null and r.message_id = p_in_reply_to
        and r.account_id = p_account and r.correspondent = 'client'
    ) then 'client'
    else 'debtor'
  end
$function$;
