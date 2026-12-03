-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_tickets(p_client uuid)
CREATE OR REPLACE FUNCTION public.portal_tickets(p_client uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with mine as (
    select q.id, q.ticket_no, q.kind, q.status, q.stage, q.description, q.request_for, q.category,
           q.raised_at, q.closed_at, q.outcome, q.account_id, q.handover_id,
           a.case_number, a.account_number, a.client_reference,
           trim(concat_ws(' ', a.debtor_first_name, a.debtor_surname)) as debtor,
           h.reference as sheet_reference
      from public.account_queries q
      left join public.debtor_accounts a on a.id = q.account_id
      left join public.companies ca on ca.id = a.company_id
      left join public.handovers h on h.id = q.handover_id
      left join public.companies ch on ch.id = h.company_id
     where coalesce(ca.parent_company_id, ca.id, ch.parent_company_id, ch.id) = p_client
       and q.kind in ('dispute', 'import', 'litigation', 'client')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'ticketNo', m.ticket_no, 'kind', m.kind, 'status', m.status, 'stage', m.stage,
           'description', m.description, 'requestFor', m.request_for, 'category', m.category,
           'raisedAt', m.raised_at, 'closedAt', m.closed_at, 'outcome', m.outcome,
           'caseNumber', m.case_number, 'accountNumber', m.account_number, 'clientReference', m.client_reference,
           'debtor', nullif(m.debtor, ''), 'sheetReference', m.sheet_reference,
           'lastMessageAt', (select max(e.occurred_at) from public.account_emails e where e.query_id = m.id and e.correspondent = 'client'),
           'messages', (select count(*) from public.account_emails e where e.query_id = m.id and e.correspondent = 'client'))
         order by (m.status = 'open') desc, m.raised_at desc), '[]'::jsonb)
    from mine m
$function$;
