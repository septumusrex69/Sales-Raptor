-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- approve_settlement_with_proof(p_id uuid, p_expires_on date, p_amount numeric, p_email uuid, p_document uuid, p_note text)
CREATE OR REPLACE FUNCTION public.approve_settlement_with_proof(p_id uuid, p_expires_on date, p_amount numeric, p_email uuid DEFAULT NULL::uuid, p_document uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_s public.account_settlements%rowtype;
        v_amount numeric := round(coalesce(p_amount, 0), 2);
        v_email uuid := p_email;
        v_doc uuid := p_document;
        v_what text;
begin
  if not public.has_capability('settlement.approve') then
    raise exception 'Recording a client''s approval is not yours to do.' using errcode = '42501';
  end if;
  select * into v_s from public.account_settlements where id = p_id for update;
  if not found then raise exception 'That offer no longer exists.' using errcode = 'P0002'; end if;
  if v_s.status not in ('proposed', 'approved') then
    raise exception 'That offer was % and cannot be approved now. Put a new one up.', v_s.status
      using errcode = '22023';
  end if;
  if p_expires_on is null or p_expires_on < public.settlement_today() then
    raise exception 'An approved settlement needs an expiry that has not passed.' using errcode = '22023';
  end if;

  v_email := coalesce(v_email, case when v_doc is null then v_s.evidence_email_id end);
  v_doc := coalesce(v_doc, case when p_email is null then v_s.evidence_document_id end);
  if v_email is null and v_doc is null then
    raise exception 'Attach the client''s acceptance: pin their email or upload the document. In writing, or it did not happen.'
      using errcode = '22023';
  end if;
  if v_email is not null and not exists (
       select 1 from public.account_emails e where e.id = v_email and e.account_id = v_s.account_id) then
    raise exception 'That email is not on this account.' using errcode = '22023';
  end if;
  if v_doc is not null and not exists (
       select 1 from public.account_documents d where d.id = v_doc and d.account_id = v_s.account_id) then
    raise exception 'That document is not on this account.' using errcode = '22023';
  end if;

  if v_amount = 0 then v_amount := v_s.amount; end if;
  if v_amount < 0 or v_amount >= v_s.balance_at_offer then
    raise exception 'A settlement is less than the balance and more than nothing.' using errcode = '22023';
  end if;

  select coalesce(
           (select 'Email: ' || coalesce(nullif(btrim(e.subject), ''), '(no subject)') || ', '
                   || to_char(e.occurred_at at time zone 'Africa/Johannesburg', 'FMDD Mon YYYY')
              from public.account_emails e where e.id = v_email),
           (select 'Document: ' || d.name from public.account_documents d where d.id = v_doc))
    into v_what;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    v_what := v_what || ' -- ' || btrim(p_note);
  end if;

  update public.account_settlements
     set status = 'approved', amount = v_amount, expires_on = p_expires_on,
         approved_by = auth.uid(), approved_at = public.raptor_now(), approval_evidence = v_what,
         evidence_email_id = v_email, evidence_document_id = v_doc
   where id = p_id;
end
$function$;
