-- LIVE on staging (kvkajxpremantdkhmjvb), taken 2026-12-02 with pg_get_functiondef. GENERATED: do not edit.
-- To change it, write a migration, apply it, mirror it into supabase/schema.sql, and run
-- scripts/db-snapshot/snapshot.sh again.

-- signing_sign(p_token text, p_signature text, p_initials text, p_name text, p_agent text)
CREATE OR REPLACE FUNCTION public.signing_sign(p_token text, p_signature text, p_initials text, p_name text, p_agent text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_done integer;
begin
  if coalesce(trim(p_signature), '') = '' then
    raise exception 'Sign in the box before submitting.' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Type your full name before submitting.' using errcode = '22023';
  end if;

  update public.signing_requests
     set state = 'signed',
         signed_at = now(),
         signature_png = p_signature,
         initials_png = nullif(trim(p_initials), ''),
         signed_name = trim(p_name),
         signed_agent = left(coalesce(p_agent, ''), 400)
   where token = p_token
     and state = 'sent'
     and (expires_at is null or expires_at > now());
  get diagnostics v_done = row_count;

  /* NOT AN EXCEPTION. A link already signed, cancelled or expired is an ordinary thing for a
     debtor to meet -- they pressed the button twice, or somebody else in the business signed it
     first -- and the page says so in a sentence. An error here would read as a fault. */
  return v_done > 0;
end $function$;

-- signing_sign(p_token text, p_signature text, p_initials text, p_name text, p_agent text, p_filled jsonb)
CREATE OR REPLACE FUNCTION public.signing_sign(p_token text, p_signature text, p_initials text, p_name text, p_agent text, p_filled jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_done integer;
  v_blanks jsonb;
  v_blank jsonb;
begin
  if coalesce(trim(p_signature), '') = '' then
    raise exception 'Sign in the box before submitting.' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Type your full name before submitting.' using errcode = '22023';
  end if;

  /* EVERY REQUIRED BLANK, CHECKED HERE AND NOT ONLY ON THE PAGE. The signer's page is reachable by
     anybody holding the link and its checks are the browser's; this is an instrument the firm
     would sue on, and "the terms were left empty" is not something to find out later. */
  select blanks into v_blanks from public.signing_requests where token = p_token;
  for v_blank in select * from jsonb_array_elements(coalesce(v_blanks, '[]'::jsonb)) loop
    if coalesce((v_blank ->> 'required')::boolean, false)
       and coalesce(trim(coalesce(p_filled, '{}'::jsonb) ->> (v_blank ->> 'key')), '') = '' then
      raise exception 'Fill in: %', coalesce(v_blank ->> 'label', v_blank ->> 'key')
        using errcode = '22023';
    end if;
  end loop;

  update public.signing_requests
     set state = 'signed',
         signed_at = now(),
         signature_png = p_signature,
         initials_png = nullif(trim(p_initials), ''),
         signed_name = trim(p_name),
         signed_agent = left(coalesce(p_agent, ''), 400),
         filled = coalesce(p_filled, '{}'::jsonb)
   where token = p_token
     and state = 'sent'
     and (expires_at is null or expires_at > now());
  get diagnostics v_done = row_count;

  return v_done > 0;
end $function$;
