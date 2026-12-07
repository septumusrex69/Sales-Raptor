-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- address_on_the_book(p_addresses text[])
CREATE OR REPLACE FUNCTION public.address_on_the_book(p_addresses text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with a as (
    select distinct lower(btrim(coalesce(x, ''))) as addr from unnest(coalesce(p_addresses, '{}')) x
  )
  select
    not exists (select 1 from a)
    or exists (select 1 from a where addr !~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$')
    or exists (select 1 from a join account_contacts c on c.kind = 'email' and lower(btrim(c.value)) = a.addr)
    or exists (select 1 from a join companies k on lower(btrim(k.email)) = a.addr)
    or exists (select 1 from a join contacts p on lower(btrim(p.email)) = a.addr)
    or exists (select 1 from a join client_portal_users u on lower(btrim(u.email)) = a.addr)
    or exists (select 1 from a join leads l on lower(btrim(l.email)) = a.addr)
    or exists (select 1 from a join debtor_accounts d on lower(btrim(d.practitioner_email)) = a.addr)
    or exists (select 1 from a join signing_requests s on lower(btrim(s.signer_email)) = a.addr)
    or exists (select 1 from a join marketing_sends m on lower(btrim(m.email)) = a.addr)
$function$;
