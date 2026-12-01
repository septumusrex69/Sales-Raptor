-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_delete(p_number integer)
CREATE OR REPLACE FUNCTION public.change_request_delete(p_number integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not public.has_capability('raptor.boss') then
    raise exception 'Only the Big Boss deletes a request.' using errcode = '42501';
  end if;
  select status into v_status from public.change_requests where number = p_number for update;
  if not found then
    raise exception 'Request % is not there any more.', p_number using errcode = 'P0002';
  end if;
  if v_status = 'building' then
    raise exception 'Request % is being built. Wait until it is done, then delete it.', p_number using errcode = '22023';
  end if;
  delete from public.change_requests where number = p_number;
end $function$;
