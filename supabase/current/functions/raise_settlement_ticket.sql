-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- raise_settlement_ticket(p_settlement uuid)
CREATE OR REPLACE FUNCTION public.raise_settlement_ticket(p_settlement uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_s public.account_settlements%rowtype;
        v_a record;
        v_by text;
        v_q uuid;
        v_ticket bigint;
begin
  select * into v_s from public.account_settlements where id = p_settlement;
  if not found or v_s.status <> 'proposed' then return null; end if;
  /* One ticket per offer. A second call (the backfill, a replay) finds the first and leaves it. */
  select id into v_q from public.account_queries where settlement_id = p_settlement;
  if found then return v_q; end if;
  select d.case_number, concat_ws(' ', d.debtor_first_name, d.debtor_surname) as debtor,
         c.name as client, c.account_owner_id as liaison
    into v_a
    from public.debtor_accounts d join public.companies c on c.id = d.company_id
   where d.id = v_s.account_id;
  select name into v_by from public.profiles where id = v_s.proposed_by;
  insert into public.account_queries
    (account_id, kind, stage, status, owner_id, raised_by, raised_by_name, raised_at, chase_on, settlement_id,
     description)
  values
    (v_s.account_id, 'settlement', 'liaison', 'open', v_a.liaison, v_s.proposed_by, v_by, v_s.proposed_at,
     public.settlement_today(), v_s.id,
     'Settlement offer: ' || coalesce(nullif(btrim(v_a.debtor), ''), 'the debtor') || ' offers R'
       || to_char(v_s.amount, 'FM999999990.00') || ' once, in full, instead of R'
       || to_char(v_s.balance_at_offer, 'FM999999990.00') || '. Send the settlement proposal to '
       || coalesce(v_a.client, 'the client') || ' and record their answer on the account''s Settlement card.'
       || coalesce(' Note from ' || coalesce(v_by, 'the collector') || ': ' || v_s.proposal_note, ''))
  returning id, ticket_no into v_q, v_ticket;
  /* NOBODY TO TELL is a client with no liaison: the ticket still lands on the board, unassigned, which is where
     an unowned ticket is found. */
  if v_a.liaison is not null then
    insert into public.notifications (user_id, type, message, link)
    values (v_a.liaison, 'settlement.proposed',
      'High priority: a settlement needs ' || coalesce(v_a.client, 'the client') || '''s approval. '
        || coalesce(nullif(btrim(v_a.debtor), ''), 'A debtor') || coalesce(' (' || v_a.case_number || ')', '')
        || ' offers R' || to_char(v_s.amount, 'FM999999990.00') || ' instead of R'
        || to_char(v_s.balance_at_offer, 'FM999999990.00') || '. Ticket T-' || v_ticket || '.',
      '/queries/' || v_q);
  end if;
  return v_q;
end
$function$;
