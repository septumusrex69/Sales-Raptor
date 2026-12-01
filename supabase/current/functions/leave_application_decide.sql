-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_application_decide(p_id uuid, p_approve boolean, p_reason text)
CREATE OR REPLACE FUNCTION public.leave_application_decide(p_id uuid, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.leave_applications;
  v_rec uuid;
  v_me text;
begin
  select * into v_a from public.leave_applications where id = p_id for update;
  if not found then
    raise exception 'That application was not found.' using errcode = '22023';
  end if;
  if v_a.user_id = auth.uid() then
    raise exception 'Nobody approves their own leave.' using errcode = '42501';
  end if;
  if not public.leave_may_approve(v_a.user_id) then
    raise exception 'This application is not yours to decide.' using errcode = '42501';
  end if;
  if v_a.status <> 'pending' then
    raise exception 'That application has already been %.', v_a.status using errcode = '22023';
  end if;
  select nullif(btrim(name), '') into v_me from public.profiles where id = auth.uid();

  if p_approve then
    insert into public.leave_records (user_id, kind, entry, starts_on, ends_on, start_half, end_half, days, note, application_id)
    values (v_a.user_id, v_a.kind, 'taken', v_a.starts_on, v_a.ends_on, v_a.start_half, v_a.end_half, v_a.days,
            coalesce('Applied for: ' || v_a.reason, 'Applied for in Raptor'), v_a.id)
    returning id into v_rec;
    update public.leave_applications
       set status = 'approved', decided_by = auth.uid(), decided_at = public.raptor_now(), leave_record_id = v_rec
     where id = p_id;
  else
    if length(btrim(coalesce(p_reason, ''))) < 3 then
      raise exception 'Say why the leave is declined.' using errcode = '22023';
    end if;
    update public.leave_applications
       set status = 'declined', decided_by = auth.uid(), decided_at = public.raptor_now(), decline_reason = btrim(p_reason)
     where id = p_id;
  end if;

  insert into public.notifications (user_id, type, message, link)
  values (v_a.user_id, 'leave.decided',
          'Your ' || v_a.kind || ' leave from ' || to_char(v_a.starts_on, 'FMDD Mon YYYY') || ' to '
            || to_char(v_a.ends_on, 'FMDD Mon YYYY') || ' was '
            || case when p_approve then 'approved' else 'declined' end || ' by ' || coalesce(v_me, 'an approver')
            || case when p_approve then '.' else ': ' || btrim(p_reason) end,
          '/people/leave');
  return case when p_approve then 'approved' else 'declined' end;
end $function$;
