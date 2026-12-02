-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- department_head_is_member()
CREATE OR REPLACE FUNCTION public.department_head_is_member()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.head_id is not null and not exists (
    select 1 from public.profiles p where p.id = new.head_id and p.department_id = new.id
  ) then
    raise exception 'A department''s head must be in it. Put them in % first.', new.name
      using errcode = 'check_violation';
  end if;
  return new;
end $function$;
