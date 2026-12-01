-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_handover_without_mandate()
CREATE OR REPLACE FUNCTION public.refuse_handover_without_mandate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_why text;
begin
  if new.import_batch_id is null then
    v_why := public.client_work_refusal(new.company_id);
    if v_why is not null then
      raise exception '%', v_why using errcode = '23514';
    end if;
  end if;
  return new;
end
$function$;
