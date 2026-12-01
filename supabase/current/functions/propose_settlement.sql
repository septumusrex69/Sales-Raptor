-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- propose_settlement(p_account uuid, p_amount numeric, p_balance numeric, p_note text)
CREATE OR REPLACE FUNCTION public.propose_settlement(p_account uuid, p_amount numeric, p_balance numeric, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_a public.debtor_accounts%rowtype;
begin
  -- ANYBODY SIGNED IN. A proposal is the debtor's offer written down; it is quoted to nobody and
  -- grants nothing, so the gate is on approval, where the figure becomes something to say.
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  select * into v_a from public.debtor_accounts where id = p_account;
  if not found then raise exception 'That account no longer exists.' using errcode = 'P0002'; end if;
  if v_a.ended_as is not null then
    raise exception 'That account is already closed as %.', v_a.ended_as using errcode = '22023';
  end if;
  if coalesce(p_amount, 0) <= 0 then
    raise exception 'A settlement is an amount, so it has to be more than nothing.' using errcode = '22023';
  end if;
  if coalesce(p_balance, 0) <= p_amount then
    raise exception 'That is the whole balance or more. A payment in full is not a settlement.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.account_settlements
              where account_id = p_account and status in ('proposed', 'approved')) then
    raise exception 'There is already an offer on this account. Withdraw it first.' using errcode = '23505';
  end if;
  insert into public.account_settlements
    (account_id, amount, balance_at_offer, balance_as_at, proposed_by, proposal_note)
  values (p_account, round(p_amount, 2), round(p_balance, 2), public.settlement_today(), auth.uid(),
          nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end
$function$;
