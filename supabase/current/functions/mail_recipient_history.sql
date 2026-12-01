-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- mail_recipient_history(p_limit integer)
CREATE OR REPLACE FUNCTION public.mail_recipient_history(p_limit integer DEFAULT 200)
 RETURNS TABLE(address text, name text, uses integer, last_used timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with sent as (
    -- The mailbox: the To line, and everyone on the To and Cc lists of a message this person sent.
    -- to_recipients carries the full list where there was more than one, and to_address carries
    -- the first; taking only one of the two loses either the extra recipients or the older
    -- messages written before the list column existed.
    select lower(btrim(u.to_address)) as address, nullif(btrim(u.to_name), '') as name, u.occurred_at
      from public.user_emails u
     where u.user_id = auth.uid() and u.is_sent and u.to_address is not null
    union all
    select lower(btrim(r->>'address')), nullif(btrim(r->>'name'), ''), u.occurred_at
      from public.user_emails u
      cross join lateral jsonb_array_elements(coalesce(u.to_recipients, '[]'::jsonb) || coalesce(u.cc_recipients, '[]'::jsonb)) r
     where u.user_id = auth.uid() and u.is_sent and r->>'address' is not null
    union all
    -- Mail sent to a debtor from an account screen, which never passes through the mailbox table.
    select lower(btrim(a.debtor_address)), null, a.occurred_at
      from public.account_emails a
     where a.sent_by = auth.uid() and a.direction = 'out' and a.debtor_address is not null
  ),
  clean as (
    select s.address,
           -- The most recent name seen for the address wins. A person who marries, or a shared
           -- mailbox that is renamed, should not be suggested under the name they had in 2019.
           (array_agg(s.name order by s.occurred_at desc) filter (where s.name is not null))[1] as name,
           count(*)::integer as uses,
           max(s.occurred_at) as last_used
      from sent s
     where s.address <> ''
       -- An address has to look like one. A malformed To line in an old message would otherwise be
       -- offered for ever as something nobody can ever successfully send to.
       and s.address ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       -- Never suggest the person back to themselves.
       and s.address is distinct from (select lower(p.email) from public.profiles p where p.id = auth.uid())
       and not exists (
         select 1 from public.mail_recipient_hidden h
          where h.user_id = auth.uid() and h.address = s.address
       )
     group by s.address
  )
  -- Most used first, then most recent. Frequency beats recency on purpose: the person you write
  -- to every week should be the first suggestion even on a day you happened to write to somebody
  -- else, and an address used once six months ago should not outrank them for having been typed
  -- more recently.
  select address, name, uses, last_used from clean
   order by uses desc, last_used desc
   limit greatest(1, least(p_limit, 500));
$function$;
