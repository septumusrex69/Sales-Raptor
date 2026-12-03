-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- dispute_says_what_it_is_about()
CREATE OR REPLACE FUNCTION public.dispute_says_what_it_is_about()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- Only a dispute is classified. A request says what it wants through `request_for`, and nobody
  -- classifies an agent asking a team leader for a ruling.
  if new.kind is distinct from 'dispute' then return new; end if;
  if new.category is not null and length(btrim(new.category)) > 0 then return new; end if;

  -- A dispute that was ALREADY an unclassified dispute may carry on being worked. `old.kind` is
  -- part of the test on purpose: 'help' changed to 'dispute' arrives with a null category (the
  -- category_only_on_dispute constraint guarantees it), and that is a dispute being raised.
  if tg_op = 'UPDATE'
     and old.kind = 'dispute'
     and (old.category is null or length(btrim(old.category)) = 0) then
    return new;
  end if;

  raise exception 'Say what the dispute is about — pick a classification.' using errcode = '23502';
end $function$;
