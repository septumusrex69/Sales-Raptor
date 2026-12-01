-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- marketing_record_results(p_results jsonb)
CREATE OR REPLACE FUNCTION public.marketing_record_results(p_results jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v integer;
begin
  update public.marketing_sends s
     set state = r.state,
         resend_id = coalesce(r.resend_id, s.resend_id),
         error = r.error,
         sent_at = case when r.state = 'sent' then now() else s.sent_at end,
         claimed_at = case when r.state = 'queued' then null else s.claimed_at end,
         updated_at = now()
    from jsonb_to_recordset(p_results) as r(id uuid, state text, resend_id text, error text)
   where s.id = r.id;
  get diagnostics v = row_count;
  -- A campaign with nothing left to send is finished.
  update public.marketing_campaigns c
     set status = 'sent', finished_at = now(), updated_at = now()
   where c.status = 'sending'
     and not exists (select 1 from public.marketing_sends x
                      where x.campaign_id = c.id and x.state in ('queued', 'sending'));
  return v;
end $function$;
