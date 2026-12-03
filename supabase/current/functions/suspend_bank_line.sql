-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- suspend_bank_line(p_line uuid, p_note text)
CREATE OR REPLACE FUNCTION public.suspend_bank_line(p_line uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_line public.bank_statement_lines%rowtype;
begin
  if not public.may_approve_payment() then
    raise exception 'You are not allowed to move a receipt to suspense.' using errcode = '42501';
  end if;
  if v_note is null then
    raise exception 'Say what you looked for before it goes to suspense.' using errcode = '22023';
  end if;
  select * into v_line from public.bank_statement_lines where id = p_line;
  if not found then
    raise exception 'That bank line no longer exists.' using errcode = 'P0002';
  end if;
  if v_line.direction <> 'credit' or v_line.status <> 'unallocated' then
    raise exception 'Only a receipt nobody has placed can go to suspense.' using errcode = '22023';
  end if;
  if v_line.suspended_at is not null then return; end if;
  update public.bank_statement_lines
     set suspended_at = public.raptor_now(), suspended_by = auth.uid(),
         suspended_by_name = (select name from public.profiles where id = auth.uid()),
         suspense_note = v_note
   where id = p_line;
end $function$;
