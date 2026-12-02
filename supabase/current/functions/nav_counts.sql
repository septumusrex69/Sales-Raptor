-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- nav_counts()
CREATE OR REPLACE FUNCTION public.nav_counts()
 RETURNS TABLE(mail integer, tasks integer, disputes integer, diary integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select
    -- UNREAD mail, whether or not it has been matched. Junk excluded: it is not work. Sent
    -- excluded: we wrote it, and it is not waiting on anybody. DONE excluded (S16): somebody has
    -- said it is dealt with, and it has left the inbox this badge stands for.
    (select count(*)::integer from public.user_emails
      where user_id = auth.uid()
        and is_junk = false
        and is_sent = false
        and done_at is null
        -- NOT FILED IN ONE OF THE PERSON'S OWN FOLDERS (R-13, S19): the badge stands for the Inbox, and the Inbox
        -- leaves a foldered message to its folder, whose own chip carries its unread.
        and folder_id is null
        and read_at is null),
    (select count(*)::integer from public.tasks
      where owner_id = auth.uid()
        and status not in ('Completed', 'Cancelled')
        and due_date < date_trunc('day', public.raptor_now()) + interval '1 day'),
    (select count(*)::integer from public.account_queries
      where owner_id = auth.uid()
        and status <> 'closed'),
    (select count(*)::integer from public.diary_entries
      where owner_id = auth.uid()
        and state = 'open'
        and due_on <= public.raptor_today());
$function$;
