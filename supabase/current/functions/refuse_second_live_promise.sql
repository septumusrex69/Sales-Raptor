-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_second_live_promise()
CREATE OR REPLACE FUNCTION public.refuse_second_live_promise()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status in ('open', 'defaulted')
     and (tg_op = 'INSERT' or coalesce(old.status, '') not in ('open', 'defaulted'))
     and exists (
       select 1 from public.promises_to_pay p
        where p.account_id = new.account_id and p.id <> new.id and p.status in ('open', 'defaulted')
     ) then
    raise exception 'This account already has a live promise to pay. Record what became of it (kept, broken or cancelled) before making another.'
      using errcode = '23505';
  end if;
  return new;
end
$function$;
