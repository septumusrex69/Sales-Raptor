-- LIVE on staging (kvkajxpremantdkhmjvb), as pg_get_functiondef gives it. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- set_swordfish_openings(p_rows jsonb, p_as_at date)
CREATE OR REPLACE FUNCTION public.set_swordfish_openings(p_rows jsonb, p_as_at date DEFAULT NULL::date)
 RETURNS TABLE(reference text, outcome text, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row jsonb;
  v_ref text;
  v_ids uuid[];
  v_day date := coalesce(p_as_at, public.raptor_today());
  v_paid numeric;
  v_received numeric;
begin
  if public.current_user_role() is distinct from 'Administrator' or not public.has_capability('finance.view') then
    raise exception 'Only an Administrator with the trust account sets opening positions.' using errcode = '42501';
  end if;
  for v_row in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_ref := upper(btrim(coalesce(v_row->>'reference', '')));
    reference := v_ref; outcome := 'held'; detail := null;
    begin
      if v_ref = '' then
        detail := 'No reference.';
      else
        select array_agg(d.id) into v_ids from public.debtor_accounts d
         where upper(d.case_number) = v_ref or upper(d.swordfish_reference) = v_ref;
        if v_ids is null then
          detail := 'Raptor has no account with this reference.';
        elsif array_length(v_ids, 1) > 1 then
          detail := 'More than one account in Raptor answers to this reference.';
        else
          select coalesce(sum(x.amount), 0) into v_paid
            from public.account_payments x
           where x.account_id = v_ids[1] and x.paid_over_in_swordfish
             and x.reversed_at is null and x.rejected_at is null and not x.is_demo
             and (x.received_at at time zone 'Africa/Johannesburg')::date <= v_day;
          v_received := round(coalesce((v_row->>'received')::numeric, 0), 2);
          if abs(v_paid - v_received) > 0.005 then
            detail := 'The report has R ' || to_char(v_received, 'FM999999990.00') || ' received and Raptor holds R '
              || to_char(v_paid, 'FM999999990.00') || ' from Swordfish.';
          else
            perform public.set_swordfish_opening_taken(
              v_ids[1], (v_row->>'interest_taken')::numeric, (v_row->>'fees_taken')::numeric,
              (v_row->>'capital_paid')::numeric, v_day);
            outcome := 'opened';
          end if;
        end if;
      end if;
    exception when others then
      /* ONE ACCOUNT'S REFUSAL IS THAT ACCOUNT'S: the block is its own savepoint, so nothing it wrote stands and the
         rest of the batch goes on. The reason is the function's own sentence. */
      outcome := 'held'; detail := sqlerrm;
    end;
    return next;
  end loop;
end $function$;
