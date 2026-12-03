-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- decide_client_handover(p_submission uuid, p_status text, p_handover uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.decide_client_handover(p_submission uuid, p_status text, p_handover uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_s public.client_handover_submissions%rowtype;
begin
  select * into v_s from public.client_handover_submissions where id = p_submission;
  if not found then raise exception 'That handover is no longer there.' using errcode = 'P0002'; end if;
  if not public.may_load_accounts(v_s.company_id) then
    raise exception 'Only somebody who may load this client''s accounts can decide its handovers.' using errcode = '42501';
  end if;
  if v_s.status <> 'received' then
    raise exception 'That handover was already %.', v_s.status using errcode = '22023';
  end if;
  if p_status not in ('loaded', 'declined') then
    raise exception 'A handover is loaded or declined.' using errcode = '22023';
  end if;
  if p_status = 'declined' and length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Say why, so the client knows what to send instead.' using errcode = '23502';
  end if;
  update public.client_handover_submissions
     set status = p_status, handover_id = case when p_status = 'loaded' then p_handover end,
         decline_reason = case when p_status = 'declined' then btrim(p_reason) end,
         decided_by = auth.uid(), decided_by_name = (select name from public.profiles where id = auth.uid()),
         decided_at = public.raptor_now()
   where id = p_submission;
end $function$;
