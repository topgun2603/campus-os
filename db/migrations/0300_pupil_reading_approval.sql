-- A teacher approves an AI reading of a pupil before a family sees it (S4-WEB-96).
--
-- Owner, 2026-11-14: "teacher approves first", so AI text never reaches a
-- family unread - AI proposes, a human commits. A reading (0297) is an
-- ai_proposal of kind 'reading'; approving it is deciding that proposal
-- through the one path that commits AI output (S4-AI-02's confirm), and this
-- table is what the decision commits: the text a family will read.
--
-- **The approved text is its own row.** An ai_proposal's payload is immutable
-- (0055), and it should be: it is what the model wrote, kept for the trail. A
-- teacher who changes the wording before approving writes their own words
-- here; the AI draft stays exactly as the model wrote it. A reading approved
-- unchanged is copied here too, so a family's read (S4-MOB-30) asks one
-- table, and never the proposal's payload, which holds drafts and figures.
--
--   edited      false: the model's words, approved as written
--               true:  the teacher's words; the model's stay on the proposal
--   summary, strengths, concerns, next_steps
--               the text a family reads. strengths and concerns are
--               [{ point, figures[] }] - figures only from those the model was
--               given; next_steps [{ step }].
--
-- **Only an accepted reading has one.** A trigger, in the shape 0074 gave a
-- practice set: the row names an accepted 'reading' proposal about this same
-- pupil, confirmed by the same person who is named as approving it. Even from
-- the owner: nothing a model wrote reaches a family without a named person.
--
-- **One per reading, and never changed.** The API holds SELECT and INSERT and
-- nothing else; a decision is final, as the proposal's own is. Changing one's
-- mind is a new reading, read again and approved again.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Creates pupil_reading_approval and its trigger. No existing row moves.
--     Readings accepted before this file (there are none: nothing could
--     accept one until now) would have no approved text and read as none.

CREATE TABLE pupil_reading_approval (
  id                 uuid NOT NULL DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  proposal_id        uuid NOT NULL,
  student_id         uuid NOT NULL,

  edited             boolean NOT NULL,
  summary            text NOT NULL,
  strengths          jsonb NOT NULL,
  concerns           jsonb NOT NULL,
  next_steps         jsonb NOT NULL,
  -- When the figures the reading was written from were read (the payload's asOf).
  as_of              timestamptz NOT NULL,

  approved_by        uuid NOT NULL,
  approved_by_label  text NOT NULL,
  approved_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT pupil_reading_approval_pkey PRIMARY KEY (id),
  CONSTRAINT pupil_reading_approval_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT pupil_reading_approval_one_per_reading UNIQUE (tenant_id, proposal_id),

  CONSTRAINT pupil_reading_approval_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_reading_approval_proposal_same_tenant
    FOREIGN KEY (tenant_id, proposal_id) REFERENCES ai_proposal (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_reading_approval_student_same_tenant
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT pupil_reading_approval_approver_same_tenant
    FOREIGN KEY (tenant_id, approved_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT pupil_reading_approval_summary_shape
    CHECK (btrim(summary) <> '' AND char_length(summary) <= 2000),
  CONSTRAINT pupil_reading_approval_points_arrays CHECK (
    jsonb_typeof(strengths) = 'array' AND jsonb_array_length(strengths) <= 10
    AND jsonb_typeof(concerns) = 'array' AND jsonb_array_length(concerns) <= 10
    AND jsonb_typeof(next_steps) = 'array' AND jsonb_array_length(next_steps) <= 10
  ),
  CONSTRAINT pupil_reading_approval_approver_named CHECK (btrim(approved_by_label) <> '')
);

-- "This pupil's approved readings, newest first": the profile and the parent app.
CREATE INDEX pupil_reading_approval_by_pupil
  ON pupil_reading_approval (tenant_id, student_id, approved_at DESC);

COMMENT ON TABLE pupil_reading_approval IS
  'The text of an AI reading a teacher approved, as written or as they edited it (S4-WEB-96). What a family reads; the AI draft stays on ai_proposal.';

/*
 * Only an accepted reading about this pupil, decided by the person named.
 *
 * Plain, not SECURITY DEFINER, as 0074's is: whoever writes this table reads
 * their own school's proposals, and one they cannot read is refused.
 */
CREATE FUNCTION pupil_reading_approval_was_accepted() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ai_proposal p
     WHERE p.tenant_id = NEW.tenant_id
       AND p.id = NEW.proposal_id
       AND p.kind = 'reading'
       AND p.status = 'accepted'
       AND p.confirmed_by = NEW.approved_by
       AND p.entity_type = 'student'
       AND p.entity_id = NEW.student_id
  ) THEN
    RAISE EXCEPTION 'Proposal % is not a reading of this pupil accepted by this person', NEW.proposal_id
      USING ERRCODE = 'check_violation',
            HINT = 'A model''s reading reaches a family only after a teacher approves it.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER pupil_reading_approval_was_accepted
  BEFORE INSERT ON pupil_reading_approval
  FOR EACH ROW EXECUTE FUNCTION pupil_reading_approval_was_accepted();

ALTER TABLE pupil_reading_approval ENABLE ROW LEVEL SECURITY;
ALTER TABLE pupil_reading_approval FORCE  ROW LEVEL SECURITY;

CREATE POLICY pupil_reading_approval_isolation ON pupil_reading_approval
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON pupil_reading_approval TO campus_os_app;
