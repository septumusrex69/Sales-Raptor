-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_fee_raised_by_a_login()
CREATE OR REPLACE FUNCTION public.account_fee_raised_by_a_login()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then return new; end if;
  new.created_by := auth.uid();
  if new.credits_fee_id is not null or new.source = 'credit_note' then return new; end if;
  if new.source = 'swordfish' then
    if not public.may_load_accounts((select a.company_id from public.debtor_accounts a where a.id = new.account_id)) then
      raise exception 'Only somebody who may load this client''s accounts imports its fees.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.source is distinct from 'raptor' and new.source is distinct from 'workflow' then
    raise exception 'A fee raised from a login is Raptor''s own; it cannot be filed as %.', coalesce(new.source, 'nothing') using errcode = '42501';
  end if;
  if not public.may_work_account(new.account_id) then
    raise exception 'A fee is raised by somebody who may work the account: its own desk or team, a team leader, a liaison or an Administrator.' using errcode = '42501';
  end if;
  if coalesce(new.amount_excl_vat, 0) < 0 or coalesce(new.vat_amount, 0) < 0 then
    raise exception 'A fee is never negative. A fee is taken back with a credit note, by an Administrator.' using errcode = '42501';
  end if;
  return new;
end;
$function$;
