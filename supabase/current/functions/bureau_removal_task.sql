-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- bureau_removal_task(p_account uuid, p_ending text, p_why text)
CREATE OR REPLACE FUNCTION public.bureau_removal_task(p_account uuid, p_ending text, p_why text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.debtor_accounts%rowtype;
  v_owner uuid;
  v_task uuid;
begin
  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then return null; end if;

  -- NOTHING TO REMOVE IF NOTHING WAS LISTED. A task telling somebody to delist an account that was
  -- never listed is the warning that fires when nothing is wrong, and people stop reading those.
  if coalesce(btrim(v_a.bureaus_listed), '') = '' and v_a.listing_date is null then
    return null;
  end if;

  -- A WRITE-OFF LEAVES THE LISTING STANDING. The debt was not paid and was not given back: the
  -- adverse record is still true, and removing it would be telling the bureaus something false.
  -- The other three endings all mean the firm has no claim left, so the listing must come off.
  if p_ending not in ('paid_up', 'settled', 'withdrawn') then
    return null;
  end if;

  select assigned_to into v_owner from public.debtor_accounts where id = p_account;
  if v_owner is null then
    select p.id into v_owner from public.companies c
      left join public.profiles p on p.name = c.liaison where c.id = v_a.company_id;
  end if;
  if v_owner is null then return null; end if;

  insert into public.tasks (title, type, status, priority, owner_id, due_date, company_id,
                            related_to_label)
  values (
    'Remove the credit bureau listing on ' || coalesce(v_a.case_number, 'this account')
      || ' - ' || case p_ending when 'paid_up' then 'paid in full'
                                when 'settled' then 'settled'
                                else 'withdrawn by the client' end
      || coalesce(' (' || nullif(btrim(v_a.bureaus_listed), '') || ')', ''),
    'Admin', 'Not Started', 'High', v_owner, public.raptor_today() + 2, v_a.company_id,
    coalesce(v_a.case_number, 'Account'))
  returning id into v_task;
  return v_task;
end $function$;
