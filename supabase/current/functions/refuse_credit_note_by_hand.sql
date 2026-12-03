-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- refuse_credit_note_by_hand()
CREATE OR REPLACE FUNCTION public.refuse_credit_note_by_hand()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (new.credits_fee_id is not null or new.source = 'credit_note')
     and auth.uid() is not null
     and public.current_user_role() is distinct from 'Administrator' then
    raise exception 'Only an Administrator can credit a fee.' using errcode = '42501';
  end if;
  return new;
end $function$;
