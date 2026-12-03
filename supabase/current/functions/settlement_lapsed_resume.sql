-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- settlement_lapsed_resume(p_accounts uuid[])
CREATE OR REPLACE FUNCTION public.settlement_lapsed_resume(p_accounts uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; v_n integer := 0;
begin
  for r in
    select distinct s.account_id
      from public.account_settlements s
      join public.workflow_run_holds h on h.cause = 'settlement' and h.cause_id = s.id and h.ended_on is null
     where s.status = 'approved'
       and s.expires_on < public.settlement_today()
       and (p_accounts is null or s.account_id = any (p_accounts))
  loop
    v_n := v_n + public.workflow_resume_account(r.account_id, 'The settlement lapsed unpaid', 'settlement');
  end loop;
  return v_n;
end
$function$;
