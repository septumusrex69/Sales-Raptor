-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mark_balance_stale()
CREATE OR REPLACE FUNCTION public.mark_balance_stale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.account_id is not null then
    perform public.bump_balance_version(old.account_id);
  end if;
  if tg_op <> 'DELETE' and new.account_id is not null
     and (tg_op = 'INSERT' or new.account_id is distinct from old.account_id) then
    perform public.bump_balance_version(new.account_id);
  end if;
  return null;
end;
$function$;
