-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- whatsapp_match_account(p_msisdn text, p_clerk uuid)
CREATE OR REPLACE FUNCTION public.whatsapp_match_account(p_msisdn text, p_clerk uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select m.account_id from public.whatsapp_messages m
      where right(m.msisdn, 9) = public.wa_number_key(p_msisdn) and m.account_id is not null
        and m.direction = 'outbound'
      order by (m.clerk_id is not distinct from p_clerk) desc, m.occurred_at desc limit 1),
    (select a.id from public.account_contacts c
       join public.debtor_accounts a on a.id = c.account_id
      where c.kind in ('mobile', 'phone', 'work', 'other') and c.retired_at is null
        and public.wa_number_key(c.value) = public.wa_number_key(p_msisdn)
      order by (a.assigned_to is not distinct from p_clerk and p_clerk is not null) desc,
               (a.book = 'closed') asc, a.last_action_at desc nulls last, a.created_at desc limit 1)
  )
$function$;
