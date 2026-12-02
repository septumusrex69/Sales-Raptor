-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- change_request_review_notify()
CREATE OR REPLACE FUNCTION public.change_request_review_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.notifications (user_id, type, message, link)
  select p.id, 'change_request.review',
         'Last night''s review of the change requests is ready: ' || jsonb_array_length(new.groups) || ' group'
           || case when jsonb_array_length(new.groups) = 1 then '' else 's' end || '.',
         '/requests'
    from public.profiles p
   where p.role = 'Administrator' and p.status = 'Active';
  return new;
end
$function$;
