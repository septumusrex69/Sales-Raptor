-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_history()
CREATE OR REPLACE FUNCTION public.change_request_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'INSERT' then
    insert into public.change_request_events (request_id, kind, by_id, at) values (new.id, 'sent', new.created_by, new.created_at);
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.change_request_events (request_id, kind, from_status, to_status, body, by_id)
    values (new.id, 'status', old.status, new.status,
            case when new.status in ('declined', 'done') then nullif(btrim(coalesce(new.admin_note, '')), '') end, auth.uid());
  end if;
  if new.reviewed_at is distinct from old.reviewed_at and new.reviewed_at is not null then
    insert into public.change_request_events (request_id, kind, body, by_id, at)
    values (new.id, 'reviewed', new.review_summary, null, new.reviewed_at);
  end if;
  if new.tested_at is distinct from old.tested_at and new.tested_at is not null then
    insert into public.change_request_events (request_id, kind, body, by_id, at)
    values (new.id, 'tested', case when new.tested_ok then 'It works' else 'Not right yet' end
                              || coalesce(': ' || nullif(btrim(coalesce(new.tested_note, '')), ''), ''), new.tested_by, new.tested_at);
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.change_request_events (request_id, kind, body, by_id)
    values (new.id, 'assigned', (select name from public.profiles where id = new.assigned_to), auth.uid());
    if new.assigned_to is not null and new.assigned_to is distinct from auth.uid() then
      insert into public.notifications (user_id, type, message, link)
      values (new.assigned_to, 'change_request.assigned', 'R-' || new.number || ' was given to you: ' || coalesce(new.review_title, left(btrim(new.description), 90)),
              '/requests?r=' || new.number);
    end if;
  end if;
  return new;
end
$function$;
