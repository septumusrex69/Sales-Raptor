-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- debtor_accounts_desk_guard()
CREATE OR REPLACE FUNCTION public.debtor_accounts_desk_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_user = 'authenticated'
     and new.assigned_to is distinct from old.assigned_to
     and not public.may_hand_out(new.company_id) then
    raise exception 'Only somebody who hands out accounts may move this account to another desk.'
      using errcode = '42501';
  end if;
  return new;
end
$function$;
