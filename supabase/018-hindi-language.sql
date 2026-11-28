-- 018-hindi-language.sql — English / Hindi language choice, PILOT (2026-11-28)
--
-- User decision 2026-11-28: mock-test questions get a Hindi option.
-- Pilot scope: Psychology Set 1 ONLY (150 questions, translated + verified:
-- fresh 100-sample, 0 errors). No other set or subject is touched.
-- STAGING ONLY: the client changes for this go to the staging branch; this
-- SQL runs on the ONE shared Supabase project, so everything here must be
-- strictly backward-compatible — the live production app never requests
-- Hindi, so production behaviour must not change.
--
-- WHAT THIS FILE DOES (run in the Supabase Dashboard SQL Editor, project
-- smwxlqawarlxtotyzcng, in order):
--   PART A — temporary merge function merge_hindi_fields (used ONCE to load
--     the verified Hindi fields into the psychology/1 row, then dropped in
--     PART C). It can ONLY add Hindi fields: it raises if any English field
--     differs from the stored row, if a Hindi field is missing, or if the
--     question count mismatches. Execute is granted to service_role ONLY.
--   PART B — permanent, backward-compatible overloads:
--     * get_question_set(text, integer, text) — p_lang 'hi' returns the
--       Hindi stem/options (q_hi/opts_hi) with per-question English
--       fallback wherever a Hindi field is missing; any other value
--       behaves exactly like the 2-arg version. The response shape is
--       UNCHANGED (paper/unit/q/opts/source) — no new keys.
--       The existing 2-arg function is NOT modified: it stays the
--       default-'en' path, so every existing caller is byte-identical.
--       NOTE: p_lang has NO default on purpose. PostgREST resolves an RPC
--       by the parameters supplied; a defaulted 3rd parameter would make
--       a 2-parameter call ambiguous between the two overloads. The
--       2-arg overload IS the default.
--     * submit_mock_attempt(text, integer, jsonb, integer, text, text) —
--       p_lang 'hi' localises ONLY the returned review (q/opts/why in
--       Hindi, English fallback per question). Grading is language-free
--       (it uses the stored 'ans' index) and is untouched. The existing
--       5-arg function is NOT modified; offline sync keeps calling it,
--       so offline-synced reviews stay English (offline Hindi is a later
--       step — offline packages are still English-only).
--   PART C — drop merge_hindi_fields AFTER the load succeeds. Do not skip
--     this: the function is a write path into the question bank.
--
-- HOW TO LOAD THE PILOT DATA (after PART A + PART B are run):
--   python3 ~/workspace/changeyourself-supabase/load-hindi-pilot.py
--   It calls merge_hindi_fields via REST with the service_role key, then
--   verifies sampled questions (hi fields present, English unchanged).
--   Then run PART C.
--
-- SIDE EFFECT TO KNOW: adding fields to the psychology/1 row changes
-- md5(questions), so any previously downloaded offline package for
-- Psychology Set 1 is retired — its next sync is rejected with
-- 'package outdated' and the user redownloads. That is the documented
-- behaviour of get_offline_package (any bank change retires packages).
--
-- VERIFY (SQL Editor, after PART B):
--   -- English unchanged (2-arg, as the live app calls it):
--   select public.get_question_set('psychology', 1);  -- 150 Qs, no ans/why
--   -- Hindi (3-arg), simulated signed-in (set_config request.jwt.claims
--   -- as in previous verifications):
--   select (public.get_question_set('psychology', 1, 'hi')->0->>'q') ...
--   -- expect the Hindi stem of Q1; and for a set with no Hindi fields:
--   select public.get_question_set('psychology', 2, 'hi'); -- English text
--   -- Anonymous REST call must still raise 'sign-in required'.
--
-- ROLLBACK: drop the two new overloads; data rollback is re-running the
--   merge with the English-only file (or re-importing set-01.json through
--   the same temp function with hi fields stripped — the bank files on disk
--   are the source of truth and are untouched by this migration).
--   drop function if exists public.get_question_set(text, integer, text);
--   drop function if exists public.submit_mock_attempt(text, integer, jsonb, integer, text, text);
--   drop function if exists public.merge_hindi_fields(text, integer, jsonb);

-- =========================================================== PART A
-- Temporary one-shot loader: merges Hindi fields into a stored set.
-- Raises unless the incoming questions are the stored questions plus
-- q_hi/opts_hi/why_hi on every question. Nothing else can change.
create or replace function public.merge_hindi_fields(
  p_subject text,
  p_set_number integer,
  p_questions jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.question_sets%rowtype;
  v_merged jsonb := '[]'::jsonb;
  v_i integer;
  v_old jsonb;
  v_new jsonb;
begin
  if p_subject is null or p_set_number is null
     or p_set_number < 1 or p_set_number > 20 then
    raise exception 'invalid set';
  end if;
  select * into v_row
    from public.question_sets
   where subject = p_subject and set_number = p_set_number;
  if not found then
    raise exception 'set not found';
  end if;
  if p_questions is null
     or jsonb_array_length(p_questions) <> jsonb_array_length(v_row.questions) then
    raise exception 'question count mismatch';
  end if;
  for v_i in 0 .. jsonb_array_length(v_row.questions) - 1 loop
    v_old := v_row.questions -> v_i;
    v_new := p_questions -> v_i;
    -- The incoming question must be the stored question plus Hindi fields.
    if (v_old - 'q_hi' - 'opts_hi' - 'why_hi')
       <> (v_new - 'q_hi' - 'opts_hi' - 'why_hi') then
      raise exception 'English fields changed at question %', v_i + 1;
    end if;
    if not (v_new ? 'q_hi' and v_new ? 'opts_hi' and v_new ? 'why_hi') then
      raise exception 'missing Hindi fields at question %', v_i + 1;
    end if;
    if jsonb_array_length(v_new -> 'opts_hi') <> 4 then
      raise exception 'opts_hi must have 4 options at question %', v_i + 1;
    end if;
    v_merged := v_merged || jsonb_build_array(v_new);
  end loop;
  update public.question_sets
     set questions = v_merged
   where subject = p_subject and set_number = p_set_number;
end;
$$;

-- Service-role only: this is a write path into the question bank. It is
-- dropped in PART C after the one load; it must never be granted to
-- anon/authenticated.
grant execute on function public.merge_hindi_fields(text, integer, jsonb) to service_role;

-- =========================================================== PART B
-- Serve one set in the requested language. 'hi' returns the Hindi stem
-- and options where they exist, English otherwise (per question). Any
-- other value — including 'en' — is exactly the current 2-arg behaviour.
-- The 2-arg function (016) is NOT changed; it remains the default path.
create or replace function public.get_question_set(
  p_subject text,
  p_set_number integer,
  p_lang text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.question_sets%rowtype;
  v_out jsonb;
  v_hi boolean;
begin
  if auth.uid() is null then
    raise exception 'sign-in required';
  end if;
  if p_subject is null or p_set_number is null
     or p_set_number < 1 or p_set_number > 20 then
    raise exception 'invalid set';
  end if;
  if not public.can_take_set(p_subject, p_set_number) then
    raise exception 'not entitled';
  end if;
  select * into v_row
    from public.question_sets
   where subject = p_subject and set_number = p_set_number;
  if not found then
    raise exception 'set not found';
  end if;
  v_hi := (p_lang = 'hi');
  select jsonb_agg(
    jsonb_build_object(
      'paper', q->>'paper',
      'unit', q->>'unit',
      'q', case when v_hi and q ? 'q_hi' then q->>'q_hi' else q->>'q' end,
      'opts', case when v_hi and q ? 'opts_hi' then q->'opts_hi' else q->'opts' end,
      'source', q->>'source'
    )
  ) into v_out
  from jsonb_array_elements(v_row.questions) as q;
  return v_out;
end;
$$;

-- Grade a mock attempt, with an optional review language. Grading is
-- unchanged (it uses the stored 'ans' index). Only the returned review
-- is localised: 'hi' returns q_hi/opts_hi/why_hi where present, English
-- fallback per question. The 5-arg function (016) is NOT changed.
create or replace function public.submit_mock_attempt(
  p_subject text,
  p_set_number integer,
  p_answers jsonb,
  p_duration_seconds integer,
  p_client_key text,
  p_lang text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.question_sets%rowtype;
  v_total_q integer;
  v_p1_count integer := 50;   -- Paper 1 is always the first 50 questions
  v_correct integer := 0;
  v_wrong integer := 0;
  v_skipped integer := 0;
  v_p1 integer := 0;
  v_p2 integer := 0;
  v_score integer;
  v_pct numeric;
  v_review jsonb;
  v_attempt_id uuid;
  v_i integer;
  v_q jsonb;
  v_a integer;
  v_limit integer;
  v_existing jsonb;
  v_hi boolean;
begin
  if v_uid is null then
    raise exception 'sign-in required';
  end if;
  if p_subject is null or p_set_number is null
     or p_set_number < 1 or p_set_number > 20 then
    raise exception 'invalid set';
  end if;
  -- Idempotency: if this client key was already submitted, return the
  -- original result instead of inserting a duplicate attempt.
  if p_client_key is not null and v_uid is not null then
    select jsonb_build_object(
      'attempt_id', id, 'score', score, 'total', total,
      'pct', round((score::numeric / nullif(total, 0)) * 1000) / 10,
      'correct', correct, 'wrong', wrong, 'skipped', skipped,
      'duration_seconds', duration_seconds, 'duplicate', true
    ) into v_existing
    from public.test_attempts
    where user_id = v_uid and client_key = p_client_key;
    if v_existing is not null then
      return v_existing;
    end if;
  end if;
  if not public.can_take_set(p_subject, p_set_number) then
    raise exception 'not entitled';
  end if;
  select * into v_row
    from public.question_sets
   where subject = p_subject and set_number = p_set_number;
  if not found then
    raise exception 'set not found';
  end if;
  v_total_q := jsonb_array_length(v_row.questions);
  if p_answers is null or jsonb_array_length(p_answers) <> v_total_q then
    raise exception 'answer count mismatch';
  end if;
  -- Clamp the duration to the test limit (+60s grace). The timer is
  -- client-side and trusts the device clock; the server never accepts a
  -- duration longer than the test allows.
  v_limit := case when p_subject = 'most-probable' then 120 * 60 else 180 * 60 end;
  if p_duration_seconds is null or p_duration_seconds < 0 then
    p_duration_seconds := 0;
  elsif p_duration_seconds > v_limit + 60 then
    p_duration_seconds := v_limit;
  end if;
  -- Grade against the server-held keys.
  for v_i in 0 .. v_total_q - 1 loop
    v_q := v_row.questions -> v_i;
    v_a := (p_answers ->> v_i)::integer;
    if v_a is null or v_a < 0 then
      v_skipped := v_skipped + 1;
    elsif v_a = (v_q->>'ans')::integer then
      v_correct := v_correct + 1;
      if v_i < v_p1_count then v_p1 := v_p1 + 2; else v_p2 := v_p2 + 2; end if;
    else
      v_wrong := v_wrong + 1;
    end if;
  end loop;
  v_score := v_p1 + v_p2;
  v_pct := round((v_score::numeric / (v_total_q * 2)) * 1000) / 10;
  -- Record the attempt (server-side, trusted). The caller is signed in
  -- here (checked at the top), so v_uid is never null.
  if v_uid is not null then
    insert into public.test_attempts
      (user_id, kind, subject, set_number, score, total, correct, wrong, skipped, duration_seconds, client_key)
    values
      (v_uid, 'mock', p_subject, p_set_number, v_score, v_total_q * 2, v_correct, v_wrong, v_skipped, p_duration_seconds, p_client_key)
    returning id into v_attempt_id;
  end if;
  -- Build the review (questions WITH ans/why, plus the user's answer).
  -- This is the ONLY point at which answer keys leave the server, and only
  -- after the attempt has been graded. In Hindi, the review shows the
  -- Hindi stem/options/explanation where they exist (English fallback).
  v_hi := (p_lang = 'hi');
  select jsonb_agg(
    jsonb_build_object(
      'paper', q->>'paper', 'unit', q->>'unit',
      'q', case when v_hi and q ? 'q_hi' then q->>'q_hi' else q->>'q' end,
      'opts', case when v_hi and q ? 'opts_hi' then q->'opts_hi' else q->'opts' end,
      'ans', (q->>'ans')::integer,
      'why', case when v_hi and q ? 'why_hi' then q->>'why_hi' else q->>'why' end,
      'source', q->>'source',
      'user', (p_answers ->> (idx - 1)::integer)::integer
    )
  ) into v_review
  from jsonb_array_elements(v_row.questions) with ordinality as t(q, idx);
  return jsonb_build_object(
    'attempt_id', v_attempt_id,
    'score', v_score, 'total', v_total_q * 2, 'pct', v_pct,
    'p1', v_p1, 'p2', v_p2,
    'correct', v_correct, 'wrong', v_wrong, 'skipped', v_skipped,
    'duration_seconds', p_duration_seconds,
    'questions', v_review
  );
end;
$$;

grant execute on function public.get_question_set(text, integer, text) to anon, authenticated;
grant execute on function public.submit_mock_attempt(text, integer, jsonb, integer, text, text) to anon, authenticated;

-- =========================================================== PART C
-- Run AFTER the pilot load (load-hindi-pilot.py) succeeds. Drops the
-- one-shot write path; the bank is read-only again afterwards.
--   drop function if exists public.merge_hindi_fields(text, integer, jsonb);
