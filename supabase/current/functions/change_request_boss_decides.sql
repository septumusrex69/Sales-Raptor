-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_boss_decides()
CREATE OR REPLACE FUNCTION public.change_request_boss_decides()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.status is distinct from old.status then
    new.parked_at := null; new.parked_by := null;
  end if;
  if new.parked_at is not null and old.parked_at is null then
    if new.status not in ('new', 'accepted') then
      raise exception 'Only a request still waiting on a decision can be parked.' using errcode = '22023';
    end if;
    new.build_requested_at := null; new.build_requested_by := null;
  end if;
  if coalesce(current_setting('role', true), '') = 'service_role' then return new; end if;
  if not public.has_capability('raptor.boss') and (
       (new.status is distinct from old.status
        and ((old.status in ('new', 'declined') and new.status = 'accepted') or new.status = 'declined'))
    or (old.build_requested_at is null and new.build_requested_at is not null)
    or (new.parked_at is distinct from old.parked_at)) then
    raise exception 'Only the Big Boss approves, declines or parks what gets built in Raptor.' using errcode = '42501';
  end if;
  return new;
end $function$;
