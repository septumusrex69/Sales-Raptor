-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- touch_mail_pictures(p_hashes text[])
CREATE OR REPLACE FUNCTION public.touch_mail_pictures(p_hashes text[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update public.mail_pictures set last_used_on = current_date
   where hash = any(p_hashes) and last_used_on < current_date;
$function$;
