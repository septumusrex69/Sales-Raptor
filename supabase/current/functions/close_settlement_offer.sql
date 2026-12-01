-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-01 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- close_settlement_offer(p_id uuid, p_as text, p_reason text)
CREATE OR REPLACE FUNCTION public.close_settlement_offer(p_id uuid, p_as text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_s public.account_settlements%rowtype;
        v_why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_as not in ('declined', 'withdrawn') then
    raise exception 'An offer is declined or withdrawn.' using errcode = '22023';
  end if;
  select * into v_s from public.account_settlements where id = p_id for update;
  if not found then raise exception 'That offer no longer exists.' using errcode = 'P0002'; end if;
  if v_s.status not in ('proposed', 'approved') then
    raise exception 'That offer is already %.', v_s.status using errcode = '22023';
  end if;
  if not (public.has_capability('settlement.approve')
          or (p_as = 'withdrawn' and v_s.status = 'proposed' and v_s.proposed_by = auth.uid())) then
    raise exception 'That is not yours to do.' using errcode = '42501';
  end if;
  if v_why is null then
    raise exception 'Say why.' using errcode = '22023';
  end if;
  update public.account_settlements
     set status = p_as, closed_by = auth.uid(), closed_at = public.raptor_now(), closed_reason = v_why
   where id = p_id;
end
$function$;
