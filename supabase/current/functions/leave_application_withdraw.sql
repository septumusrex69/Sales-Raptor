-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- leave_application_withdraw(p_id uuid)
CREATE OR REPLACE FUNCTION public.leave_application_withdraw(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_a public.leave_applications;
begin
  select * into v_a from public.leave_applications where id = p_id for update;
  if not found or v_a.user_id is distinct from auth.uid() then
    raise exception 'Only the person who applied can withdraw it.' using errcode = '42501';
  end if;
  if v_a.status <> 'pending' then
    raise exception 'That application has already been %.', v_a.status using errcode = '22023';
  end if;
  update public.leave_applications set status = 'withdrawn', decided_by = auth.uid(), decided_at = public.raptor_now()
   where id = p_id;
end $function$;
