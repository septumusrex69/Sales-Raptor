-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- trust_position()
CREATE OR REPLACE FUNCTION public.trust_position()
 RETURNS TABLE(trust_cash numeric, creditors numeric, debtors numeric, net_owed numeric, difference numeric, owed_to_clients numeric, owed_to_debtors numeric, owed_to_firm numeric, unidentified numeric, owed_by_clients numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cash as (
    select coalesce(max(f.trust_opening_balance), 0) + coalesce(sum(l.amount), 0) as bal
      from public.firm_settings f
      left join public.bank_statement_lines l
        on l.bank_account = f.trust_account_number
       and (f.trust_opening_date is null or l.txn_date > f.trust_opening_date)
  ),
  /*
   * THE FIRM'S SHARE NOT YET RECOVERED IS THE FIRM'S, WAITING: the PTC share (the firm, 13 Oct) and,
   * since 22 Oct, charges set off on a run below nil. DERIVED, NOT WRITTEN: the ledger is immutable,
   * and a credit written now would be credited again at approval.
   */
  ptc_pending as (
    select coalesce(sum(greatest(owed, 0)), 0) as bal from (
      select company_id,
             sum(case when party = 'client' and reason like '%Paid straight to the client%' then -amount
                      when party = 'firm' and reason like 'PTC share recovered%' then -amount
                      when party = 'client' and reason like 'Paid to the business account against PO-%' then -amount
                      when party = 'client' and reason like 'Charges set off against payover %' then -amount
                      when party = 'firm' and reason like 'Charges recovered from payover %' then -amount
                      else 0 end) as owed
        from public.trust_creditor_entries
       where company_id is not null
       group by company_id) x
  ),
  by_party as (
    select party, who, sum(bal) as bal from (
    select party,
           case party when 'client' then company_id::text
                      when 'debtor' then coalesce(account_id::text, party)
                      else party end as who,
           amount as bal
      from public.trust_creditor_entries
    union all
    select 'firm', 'firm', bal from ptc_pending
    ) e group by 1, 2
  ),
  held as (
    select
      coalesce(sum(bal) filter (where party = 'client'), 0) as clients,
      coalesce(sum(bal) filter (where party = 'debtor'), 0) as debtors,
      coalesce(sum(bal) filter (where party = 'firm'), 0) as firm,
      coalesce(sum(bal) filter (where party = 'unidentified'), 0) as unknown,
      coalesce(sum(bal) filter (where bal > 0), 0) as owed_out,
      coalesce(-sum(bal) filter (where bal < 0), 0) as owed_in,
      coalesce(sum(bal) filter (where party = 'client' and bal < 0), 0) as clients_owing
      from by_party
  ),
  swordfish as (
    select coalesce((select x.left_over from public.swordfish_holding_figures() x), 0) as bal
  ),
  unplaced as (
    select coalesce(sum(l.amount), 0) as bal
      from public.bank_statement_lines l
      join public.firm_settings f on true
     where l.bank_account = f.trust_account_number
       and l.direction = 'credit' and l.status = 'unallocated'
  )
  select c.bal,
         h.owed_out + u.bal + s.bal,
         h.owed_in,
         (h.owed_out + u.bal + s.bal) - h.owed_in,
         c.bal - ((h.owed_out + u.bal + s.bal) - h.owed_in),
         h.clients, h.debtors, h.firm, u.bal + h.unknown, -h.clients_owing
    from cash c, held h, unplaced u, swordfish s
   where public.has_capability('finance.view')
$function$;
