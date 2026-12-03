-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- whatsapp_record_status(p_wa_message_id text, p_status text)
CREATE OR REPLACE FUNCTION public.whatsapp_record_status(p_wa_message_id text, p_status text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_rank constant jsonb := '{"sent": 1, "delivered": 2, "read": 3}';
begin
  if p_status not in ('sent', 'delivered', 'read', 'failed') then return false; end if;
  update public.whatsapp_messages m set status = p_status
   where m.wa_message_id = p_wa_message_id and m.direction = 'outbound'
     and (p_status = 'failed' or coalesce((v_rank ->> p_status)::int, 0) > coalesce((v_rank ->> m.status)::int, 0));
  return found;
end $function$;
