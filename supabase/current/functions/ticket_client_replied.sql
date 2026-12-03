-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- ticket_client_replied()
CREATE OR REPLACE FUNCTION public.ticket_client_replied()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.query_id is null or new.direction <> 'in' or new.correspondent <> 'client' then return new; end if;
  update public.account_queries set stage = 'liaison', updated_at = public.raptor_now()
   where id = new.query_id and status <> 'closed' and stage = 'client';
  return new;
end $function$;
