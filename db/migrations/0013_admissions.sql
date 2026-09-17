-- Admission applications, and the stage machine they move through.
--
-- The handoff's sketch:
--
--   admission_application  [ADMISSIONS]
--     stage        enum
--     applicant    jsonb
--     documents[]  jsonb
--   "Stage machine: enquiry -> application -> assessment -> offer -> enrolled."
--
-- Four departures, and each is the difference between a pipeline a school can
-- run and a list of forms.
--
-- **The stage machine is enforced, not documented.** An enum column records
-- where an application is; it says nothing about how it got there, and
-- nothing stops a screen writing `enrolled` over `enquiry` because a handler
-- took the wrong branch. The allowed moves are rows in admission_transition
-- and a trigger refuses anything else, so the machine is a thing the database
-- knows rather than a comment above a TypeScript union.
--
-- **The transitions are data.** A school that interviews before offering and
-- a school that does not are the same product with a different row. As a
-- CASE statement in a trigger body it is a migration every time somebody
-- changes their process.
--
-- **An application cannot claim enrolment without a student.** `enrolled` is
-- the one stage that means something outside this table: a child on the roll.
-- A CHECK ties the two together, so the count of enrolled applications and
-- the count of students admitted cannot drift - which is the number the head
-- reports to a board.
--
-- **The applicant is columns, not jsonb.** The pipeline screen filters by
-- class sought and sorts by when the application arrived; a report counts
-- conversion by source. All of that is a WHERE clause on a column and a
-- full-table jsonb scan otherwise. `documents[]` genuinely is a bag of
-- varying shapes and stays jsonb, but it holds references rather than files -
-- S2-OPS-01 owns the uploads.

-- ------------------------------------------------------------ the stages

/*
 * Named rather than an enum type, because an enum type is a migration to
 * extend and a school adding "Deposit paid" between offer and accepted is
 * not a schema change anybody should have to ship.
 */
CREATE TABLE admission_stage (
  key        text PRIMARY KEY,
  label      text NOT NULL,

  -- Where it sits in a pipeline drawn left to right.
  ordinal    int  NOT NULL,

  -- Nothing moves out of a terminal stage. Three of them, and they mean
  -- different things to a school: enrolled is a win, rejected is the
  -- school's decision, withdrawn is the family's.
  terminal   boolean NOT NULL DEFAULT false,

  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO admission_stage (key, label, ordinal, terminal) VALUES
  ('enquiry',    'Enquiry',    10, false),
  ('applied',    'Applied',    20, false),
  ('assessment', 'Assessment', 30, false),
  ('waitlisted', 'Waitlisted', 40, false),
  ('offered',    'Offered',    50, false),
  ('accepted',   'Accepted',   60, false),
  ('enrolled',   'Enrolled',   70, true),
  ('rejected',   'Rejected',   80, true),
  ('withdrawn',  'Withdrawn',  90, true);

/*
 * Every move the machine allows, as rows.
 *
 * Read it as a graph: an application may go from `from_stage` to `to_stage`
 * and nowhere else. Anything absent here is refused by the trigger below,
 * which is what makes this a state machine rather than a text column.
 *
 * Not tenant-scoped. This is the product's model of how admissions work, the
 * same for every school on the platform; a school that wants a different
 * pipeline is a conversation, not a row somebody adds at two in the morning.
 * If per-tenant pipelines are ever wanted, the tenant_id goes here and the
 * trigger gains one clause.
 */
CREATE TABLE admission_transition (
  from_stage text NOT NULL REFERENCES admission_stage (key) ON DELETE CASCADE,
  to_stage   text NOT NULL REFERENCES admission_stage (key) ON DELETE CASCADE,

  -- Whether the move needs somebody to say why. Refusing a child and putting
  -- a family on a waitlist are decisions a parent may ask about later.
  needs_reason boolean NOT NULL DEFAULT false,

  PRIMARY KEY (from_stage, to_stage),
  CONSTRAINT admission_transition_not_self CHECK (from_stage <> to_stage)
);

INSERT INTO admission_transition (from_stage, to_stage, needs_reason) VALUES
  -- An enquiry is a phone call. It becomes an application when a form arrives.
  ('enquiry',    'applied',    false),
  ('enquiry',    'withdrawn',  false),

  ('applied',    'assessment', false),
  -- Straight to an offer: primary classes often have no assessment at all.
  ('applied',    'offered',    false),
  ('applied',    'waitlisted', true),
  ('applied',    'rejected',   true),
  ('applied',    'withdrawn',  false),

  ('assessment', 'offered',    false),
  ('assessment', 'waitlisted', true),
  ('assessment', 'rejected',   true),
  ('assessment', 'withdrawn',  false),

  -- A seat came free.
  ('waitlisted', 'offered',    false),
  ('waitlisted', 'rejected',   true),
  ('waitlisted', 'withdrawn',  false),

  ('offered',    'accepted',   false),
  -- The family said no. Distinct from the school rejecting them, and the
  -- difference matters to every conversion number the school reports.
  ('offered',    'withdrawn',  true),
  ('offered',    'waitlisted', true),

  ('accepted',   'enrolled',   false),
  ('accepted',   'withdrawn',  true);

-- ------------------------------------------------------- the application

CREATE TABLE admission_application (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  /*
   * What the family quotes on the phone.
   *
   * Generated by the application rather than here: a per-branch series with
   * no gaps is its own problem and S2-DAT-05 solves it properly for
   * certificates, where a missing number is a legal question. An admission
   * reference only has to be unique and sayable.
   */
  reference     text NOT NULL,

  -- The child. Columns rather than jsonb, because the pipeline screen filters
  -- and sorts on every one of them.
  full_name     text NOT NULL,
  date_of_birth date,
  gender        text,

  -- Which class the family is applying for. The section is not chosen until
  -- enrolment, so it is not here.
  seeking_class_id uuid,

  -- Whoever the school actually talks to.
  guardian_name  text NOT NULL,
  guardian_phone text NOT NULL,
  guardian_email text,

  /*
   * Where the family came from: 'walk_in', 'website', 'referral', 'campaign'.
   *
   * Free text rather than a lookup, because it is a marketing question that
   * changes every intake, and a school inventing a new source should not be
   * a deployment. Conversion by source is a GROUP BY on it.
   */
  source        text,

  stage         text NOT NULL DEFAULT 'enquiry' REFERENCES admission_stage (key),

  /*
   * Set when, and only when, the application reaches `enrolled`.
   *
   * This is the column that stops the pipeline being a story about itself.
   * `enrolled` means a child is on the roll, and the CHECK below makes the
   * database agree: an application cannot report an enrolment that produced
   * no student, and a student cannot be silently detached from the
   * application that admitted them.
   */
  student_id    uuid,

  -- References rather than files. S2-OPS-01 owns the uploads; this is the
  -- one genuinely variable-shaped thing here, so it stays jsonb.
  documents     jsonb NOT NULL DEFAULT '[]'::jsonb,

  notes         text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT admission_application_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT admission_application_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT admission_application_class_fk
    FOREIGN KEY (tenant_id, seeking_class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT admission_application_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT admission_application_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT admission_application_reference_key UNIQUE (tenant_id, reference),

  /*
   * Enrolled means a student exists, and a student here means enrolled.
   *
   * Both directions, deliberately. Without the second half an application
   * could be pointed at a student while sitting in `offered`, which reads as
   * a child who is both admitted and not.
   */
  CONSTRAINT admission_application_enrolled_has_student
    CHECK ((stage = 'enrolled') = (student_id IS NOT NULL)),

  CONSTRAINT admission_application_phone_present CHECK (length(trim(guardian_phone)) > 0)
);

CREATE TRIGGER admission_application_touch
  BEFORE UPDATE ON admission_application
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The pipeline screen: one branch, grouped by stage, newest first.
CREATE INDEX admission_application_pipeline
  ON admission_application (tenant_id, branch_id, stage, created_at DESC);

-- "Has this family already applied?" asked at the counter, by phone number.
CREATE INDEX admission_application_guardian_phone
  ON admission_application (tenant_id, guardian_phone);

-- ------------------------------------------------------- the stage history

/*
 * Every move an application made, and who made it.
 *
 * Not a duplicate of audit_event, which records that a mutation happened for
 * the benefit of somebody investigating. This is the application's own
 * timeline: the school reads it on the record, and reports off it - days to
 * offer, conversion by stage, how long the waitlist actually holds people.
 * Those are product questions, asked constantly, against a partitioned audit
 * table that is closed to that kind of query by design.
 *
 * Written by the trigger below rather than by application code, so a stage
 * that changed always has a row saying so. History that the caller has to
 * remember to append is history with gaps in it.
 */
CREATE TABLE admission_stage_event (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  application_id uuid NOT NULL,

  -- Null on the first row, which is the application being created.
  from_stage     text REFERENCES admission_stage (key),
  to_stage       text NOT NULL REFERENCES admission_stage (key),

  /*
   * Who moved it, in words, and why.
   *
   * A label rather than a foreign key to app_user, for the same reason
   * audit_event carries one: the record has to stay readable after the
   * account is deleted.
   */
  actor_label    text,
  reason         text,

  occurred_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT admission_stage_event_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT admission_stage_event_application_fk
    FOREIGN KEY (tenant_id, application_id)
    REFERENCES admission_application (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX admission_stage_event_timeline
  ON admission_stage_event (tenant_id, application_id, occurred_at);

-- ------------------------------------------------------------ the machine

/*
 * Refuses a move the graph does not allow, and records the ones it does.
 *
 * The reason comes through a transaction-local setting rather than a column
 * on the application: it belongs to the move, not to the applicant, and a
 * `reason` column would hold only the most recent one while the history
 * needs all of them. The API sets it the same way it sets app.tenant_id.
 */
CREATE OR REPLACE FUNCTION admission_stage_guard() RETURNS trigger AS $$
DECLARE
  allowed       admission_transition%ROWTYPE;
  supplied      text := nullif(current_setting('app.stage_reason', true), '');
  who           text := nullif(current_setting('app.actor_label', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- An application may start anywhere the school likes - a walk-in that is
    -- already an offer is ordinary at the start of an intake - so the only
    -- rule here is that the history begins.
    INSERT INTO admission_stage_event (tenant_id, application_id, from_stage, to_stage, actor_label, reason)
    VALUES (NEW.tenant_id, NEW.id, NULL, NEW.stage, who, supplied);
    RETURN NEW;
  END IF;

  IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN
    RETURN NEW;
  END IF;

  SELECT * INTO allowed
    FROM admission_transition
   WHERE from_stage = OLD.stage AND to_stage = NEW.stage;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'An admission application cannot go from % to %', OLD.stage, NEW.stage
      USING ERRCODE = 'check_violation',
            HINT = 'The moves this pipeline allows are rows in admission_transition.';
  END IF;

  IF allowed.needs_reason AND supplied IS NULL THEN
    RAISE EXCEPTION
      'Moving an application from % to % needs a reason', OLD.stage, NEW.stage
      USING ERRCODE = 'check_violation',
            HINT = 'Set app.stage_reason for this transaction. A family asks why, later.';
  END IF;

  INSERT INTO admission_stage_event (tenant_id, application_id, from_stage, to_stage, actor_label, reason)
  VALUES (NEW.tenant_id, NEW.id, OLD.stage, NEW.stage, who, supplied);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql
/*
 * SECURITY DEFINER, so the trigger can write a table the application cannot.
 *
 * A trigger function runs as the caller unless told otherwise, and
 * ai_school_app is granted only SELECT on admission_stage_event - which is
 * the point: the history is append-only and nothing but this trigger appends
 * to it. Without this the first stage change fails with "permission denied
 * for table admission_stage_event".
 *
 * search_path is pinned because a SECURITY DEFINER function that resolves
 * names against the caller's path is the classic way to hand somebody the
 * owner's privileges: create a table called admission_stage_event in a
 * schema earlier on the path, and the trigger writes there instead.
 */
SECURITY DEFINER
SET search_path = public, pg_temp;

/*
 * AFTER, not BEFORE.
 *
 * The history row has a foreign key to the application, and on INSERT the
 * application does not exist yet in a BEFORE trigger. AFTER also means the
 * row's own constraints - including enrolled-implies-student - have already
 * passed, so no history is written for a move that was about to be rejected
 * anyway.
 */
CREATE TRIGGER admission_application_stage_guard
  AFTER INSERT OR UPDATE OF stage ON admission_application
  FOR EACH ROW EXECUTE FUNCTION admission_stage_guard();

-- -------------------------------------------------------------------- RLS

/*
 * FORCE as well as ENABLE, which rls.test.mjs checks for every table in the
 * schema - including the ones nobody has written yet, which is how this
 * migration got caught having only ENABLE.
 *
 * ENABLE exempts the table owner; FORCE does not. It changes nothing today,
 * because the owner is a superuser in both environments and superusers
 * bypass RLS regardless, and it is what makes the schema correct the day the
 * owner is an ordinary role.
 */
ALTER TABLE admission_application ENABLE ROW LEVEL SECURITY;
ALTER TABLE admission_application FORCE  ROW LEVEL SECURITY;
ALTER TABLE admission_stage_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE admission_stage_event FORCE  ROW LEVEL SECURITY;

/*
 * The two reference tables get it too, and a policy that says what they are.
 *
 * They hold no tenant's data - they are the product's model of how admissions
 * work - so there is no tenant_id to key a policy on, and the honest policy
 * is "every tenant may read this". Written out rather than exempting them
 * from the check, because a table sitting outside that guard is how the next
 * one with real data in it slips out too.
 *
 * SELECT only. With no policy permitting a write, FORCE means nothing can
 * write them whatever the grants say - which is the intent twice over.
 */
ALTER TABLE admission_stage      ENABLE ROW LEVEL SECURITY;
ALTER TABLE admission_stage      FORCE  ROW LEVEL SECURITY;
ALTER TABLE admission_transition ENABLE ROW LEVEL SECURITY;
ALTER TABLE admission_transition FORCE  ROW LEVEL SECURITY;

CREATE POLICY admission_stage_readable ON admission_stage
  FOR SELECT TO ai_school_app USING (true);

CREATE POLICY admission_transition_readable ON admission_transition
  FOR SELECT TO ai_school_app USING (true);

CREATE POLICY admission_application_isolation ON admission_application
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY admission_stage_event_isolation ON admission_stage_event
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON admission_application TO ai_school_app;

/*
 * The stage machine is the product's, not a tenant's.
 *
 * Readable by the application - the pipeline screen draws its columns from
 * admission_stage and greys the moves admission_transition does not allow -
 * and writable by nobody. No RLS, because there is no tenant_id to key it on
 * and nothing in it is anybody's data.
 */
GRANT SELECT ON admission_stage, admission_transition TO ai_school_app;

/*
 * No DELETE and no UPDATE on the history.
 *
 * An application's timeline is the thing a parent disputes and a board asks
 * about. Append-only, the same rule audit_event follows, and the trigger is
 * the only thing that writes it - so INSERT is granted to nobody either.
 */
GRANT SELECT ON admission_stage_event TO ai_school_app;
