-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_event_notify()
CREATE OR REPLACE FUNCTION public.change_request_event_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.change_requests;
  v_who text;
  v_for uuid;
begin
  if new.kind not in ('comment', 'question') then
    return new;
  end if;
  select * into r from public.change_requests where id = new.request_id;
  v_who := case when new.by_id is null then 'Claude'
                else coalesce((select name from public.profiles where id = new.by_id), 'Somebody') end;
  if new.kind = 'question' and new.by_id is null then
    v_for := coalesce(r.build_requested_by, r.decided_by, r.created_by);
    insert into public.notifications (user_id, type, message, link)
    values (v_for, 'change_request.question',
            'Claude has a question about R-' || r.number || case when v_for = r.created_by then ', your request' else '' end
            || ': ' || left(btrim(new.body), 120),
            '/requests?r=' || r.number);
    return new;
  end if;
  if new.by_id is distinct from r.created_by then
    insert into public.notifications (user_id, type, message, link)
    values (r.created_by, 'change_request.' || new.kind,
            case when new.kind = 'question' then v_who || ' has a question about your request R-' || r.number || ': '
                 else v_who || ' wrote on your request R-' || r.number || ': ' end || left(btrim(new.body), 120),
            '/requests?r=' || r.number);
  else
    insert into public.notifications (user_id, type, message, link)
    select p.id, 'change_request.reply', v_who || ' replied on R-' || r.number || ': ' || left(btrim(new.body), 120), '/requests?r=' || r.number
      from public.profiles p
     where p.role = 'Administrator' and p.status = 'Active' and p.id is distinct from new.by_id;
  end if;
  return new;
end
$function$;
