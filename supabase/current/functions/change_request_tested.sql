-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_tested(p_number bigint, p_ok boolean, p_note text)
CREATE OR REPLACE FUNCTION public.change_request_tested(p_number bigint, p_ok boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r public.change_requests;
  v_who text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from public.change_requests where number = p_number;
  if r.id is null then
    raise exception 'There is no request R-%.', p_number;
  end if;
  if auth.uid() is distinct from r.created_by and coalesce(public.current_user_role(), '') <> 'Administrator' then
    raise exception 'Only the person who asked for R-% can say whether it works.', p_number;
  end if;
  if r.status <> 'done' then
    raise exception 'R-% is not done yet, so there is nothing to test.', p_number;
  end if;
  if not p_ok and v_note is null then
    raise exception 'Say what is still not right, so it can be fixed.';
  end if;
  select coalesce(name, 'Somebody') into v_who from public.profiles where id = auth.uid();

  if p_ok then
    update public.change_requests
       set tested_ok = true, tested_note = v_note, tested_at = now(), tested_by = auth.uid()
     where id = r.id;
  else
    -- Back to Accepted: the request is open again, and the note says what to fix.
    update public.change_requests
       set status = 'accepted', tested_ok = false, tested_note = v_note, tested_at = now(), tested_by = auth.uid()
     where id = r.id;
  end if;

  insert into public.notifications (user_id, type, message, link)
  select p.id, 'change_request.tested',
         case when p_ok then v_who || ' tested R-' || p_number || ' and it works' || coalesce(': ' || v_note, '.')
              else v_who || ' tested R-' || p_number || ' and it is not right yet: ' || v_note end,
         '/requests?r=' || p_number
    from public.profiles p
   where p.role = 'Administrator' and p.status = 'Active' and p.id is distinct from auth.uid();
end
$function$;
