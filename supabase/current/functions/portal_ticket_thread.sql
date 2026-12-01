-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- portal_ticket_thread(p_client uuid, p_ticket_no bigint)
CREATE OR REPLACE FUNCTION public.portal_ticket_thread(p_client uuid, p_ticket_no bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with t as (
    select q.id
      from public.account_queries q
      left join public.debtor_accounts a on a.id = q.account_id
      left join public.companies ca on ca.id = a.company_id
      left join public.handovers h on h.id = q.handover_id
      left join public.companies ch on ch.id = h.company_id
     where q.ticket_no = p_ticket_no
       and coalesce(ca.parent_company_id, ca.id, ch.parent_company_id, ch.id) = p_client
       and q.kind in ('dispute', 'import', 'litigation', 'client')
  )
  select case when not exists (select 1 from t) then null else
    coalesce((select jsonb_agg(jsonb_build_object(
              'direction', e.direction, 'subject', e.subject, 'body', e.body, 'at', e.occurred_at,
              'from', case when e.direction = 'out' then coalesce(e.sent_by_name, 'Bredell Ferreira') else e.sent_by_name end,
              'attachments', coalesce(to_jsonb(e.attachment_names), '[]'::jsonb))
            order by e.occurred_at)
       from public.account_emails e where e.query_id = (select id from t) and e.correspondent = 'client'), '[]'::jsonb)
  end
$function$;
