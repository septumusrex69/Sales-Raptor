-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- account_whatsapp(p_account uuid)
CREATE OR REPLACE FUNCTION public.account_whatsapp(p_account uuid)
 RETURNS SETOF whatsapp_messages
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select m.* from public.whatsapp_messages m
   where m.account_id = p_account
      or right(m.msisdn, 9) in (
        select public.wa_number_key(c.value) from public.account_contacts c
         where c.account_id = p_account and c.kind in ('mobile', 'phone', 'work', 'other') and c.retired_at is null)
   order by m.occurred_at desc
$function$;
