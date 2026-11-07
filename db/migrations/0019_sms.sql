-- SMS to Indian parents, which is a regulated act rather than an API call.
--
-- TRAI's DLT regime decides the shape of all three of these tables, so they
-- are worth reading against it rather than against what a messaging feature
-- usually looks like.
--
-- Every commercial SMS to an Indian number must be sent by a *registered
-- entity*, from a *registered header* - the six characters a parent sees
-- instead of a number - against a *template registered in advance*. An
-- unregistered message is not slow or deprioritised; the operator drops it.
-- So none of these three is optional metadata: without all of them there is
-- no message.
--
-- Three decisions follow from that.
--
-- **The entity and the header are per school.** Each school registers itself
-- with a DLT operator and sends under its own name. One deployment serves many
-- schools, so these are rows and not configuration - a platform-wide sender id
-- would put one school's name on another school's reminders.
--
-- **The approved body lives on the template.** What is sent must match what
-- was approved, character for character, with only the variables filled in. A
-- string in TypeScript cannot be approved by anybody, and a school editing its
-- own wording is an ordinary Tuesday. The placeholders are DLT's own `{#var#}`
-- and are positional, because that is how the operator reads them.
--
-- **The message log snapshots the text it sent.** A template edited next term
-- must not rewrite what went out last term. The same reason `certificate`
-- snapshots its particulars and `audit_event` copies an actor's label: a record
-- of what happened has to survive the thing it describes changing.

-- ------------------------------------------------------- who the school is

CREATE TABLE sms_sender (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  /*
   * The principal entity id from the DLT portal.
   *
   * Nineteen digits in practice, but stored as text and not validated to a
   * length: it is an identifier issued by somebody else, and a CHECK that
   * guesses its format is a CHECK that breaks when an operator changes it.
   * What is enforced is that it is not blank.
   */
  dlt_entity_id text NOT NULL,

  /*
   * The header - the sender id a parent sees. Six characters, uppercase,
   * assigned by the operator: "GRNWDS", not a phone number.
   *
   * Constrained because this one genuinely is fixed by the regime, and a
   * header of the wrong shape is a message that will be rejected at send
   * time rather than at setup time - which is the wrong moment to find out.
   */
  header        text NOT NULL,

  -- Whether the operator has finished approving the registration. A school
  -- may be set up here days before it may actually send.
  approved      boolean NOT NULL DEFAULT false,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sms_sender_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT sms_sender_tenant_scoped_key UNIQUE (tenant_id, id),
  -- One sender per school. A second would make "which header did this go
  -- out under" a question with no answer.
  CONSTRAINT sms_sender_one_per_tenant UNIQUE (tenant_id),
  CONSTRAINT sms_sender_entity_present CHECK (btrim(dlt_entity_id) <> ''),
  CONSTRAINT sms_sender_header_shape CHECK (header ~ '^[A-Z0-9]{6}$')
);

CREATE TRIGGER sms_sender_touch BEFORE UPDATE ON sms_sender
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------- what it may say

CREATE TABLE sms_template (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- Ours, stable, and what the code asks for: 'fee_reminder'. The DLT id
  -- below is the operator's and changes if a template is re-registered.
  key           text NOT NULL,
  name          text NOT NULL,

  /*
   * The approved text, with DLT's own positional placeholders.
   *
   *   'Dear {#var#}, fees of Rs {#var#} for {#var#} are due on {#var#}.'
   *
   * Sent exactly as it stands with the variables filled in. Nothing may
   * add, trim or reword it on the way out - an operator matching this
   * against its copy is doing a string comparison.
   */
  body          text NOT NULL,

  /*
   * What each placeholder is, in order.
   *
   * For the screen that fills them in and for the renderer that checks it
   * was given the right number. The names are ours; DLT only counts them.
   */
  variables     text[] NOT NULL DEFAULT '{}',

  -- Issued by the operator once the template is approved. Null while a
  -- school is still waiting, which is a template that cannot yet be used.
  dlt_template_id text,

  /*
   * DLT's own categories. Transactional is an OTP; service_implicit is a
   * fee reminder to somebody who is already a customer; promotional needs
   * consent and a different header, and is deliberately allowed here so a
   * school cannot send one by mislabelling it as service.
   */
  category      text NOT NULL DEFAULT 'service_implicit',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sms_template_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT sms_template_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT sms_template_key_unique UNIQUE (tenant_id, key),
  CONSTRAINT sms_template_key_shape CHECK (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  CONSTRAINT sms_template_body_present CHECK (btrim(body) <> ''),
  CONSTRAINT sms_template_category_known
    CHECK (category IN ('transactional', 'service_implicit', 'service_explicit', 'promotional')),
  /*
   * The count of placeholders in the body matches the count of names.
   *
   * A mismatch is a message that renders with a hole in it or with a value
   * dropped, and the operator rejects the first and a parent misreads the
   * second. Checked here because both halves are on this row, so there is
   * no moment at which they can disagree.
   */
  CONSTRAINT sms_template_variables_match
    CHECK (
      (length(body) - length(replace(body, '{#var#}', ''))) / length('{#var#}')
        = coalesce(array_length(variables, 1), 0)
    )
);

CREATE TRIGGER sms_template_touch BEFORE UPDATE ON sms_template
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "Which of our messages are approved and usable", the setup screen's query.
CREATE INDEX sms_template_usable
  ON sms_template (tenant_id, key)
  WHERE dlt_template_id IS NOT NULL;

-- ---------------------------------------------------------- what was sent

CREATE TABLE sms_message (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid,

  /*
   * The template it came from, and the text as it actually went.
   *
   * Both, because they answer different questions. The id answers "which
   * message is this" for a report; the body answers "what did the parent
   * read", which is the question asked when somebody disputes it - and a
   * template edited since would give the wrong answer.
   */
  template_id   uuid,
  body          text NOT NULL,

  -- E.164, the same shape app_user.phone uses. One form is stored.
  to_phone      text NOT NULL,

  /*
   * Who it was about, named the way audit_event names things.
   *
   * A fee reminder is about a student, an OTP is about a user, a payroll
   * note is about a staff member. Not a foreign key per kind, for the same
   * reason approval_request is not: a new thing to send about should not
   * be a migration.
   */
  about_type    text,
  about_id      uuid,

  status        text NOT NULL DEFAULT 'queued',

  -- The provider's own id, for asking them about it later.
  provider      text,
  provider_ref  text,
  -- Why it failed, in the provider's words. Null while it has not.
  failure       text,

  /*
   * A retry is a replay, not a second message.
   *
   * An SMS sent twice costs money and annoys a parent, and the thing most
   * likely to send one twice is a job that ran again after a timeout. The
   * caller names the attempt and the unique constraint refuses the
   * duplicate - the same bargain attendance and payments already make.
   */
  idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  sent_at       timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sms_message_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT sms_message_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  /*
   * ON DELETE SET NULL, not CASCADE - and naming the column, which is
   * the part that is easy to get wrong.
   *
   * A school deleting a template must not delete the record of what it
   * sent. The body is on this row, so the message stays readable without
   * the template it came from.
   *
   * Written without `(template_id)` this is a composite foreign key that
   * nulls *every* referencing column, `tenant_id` included - which is
   * NOT NULL, so deleting a template failed outright rather than
   * orphaning the message. Found by the test for exactly this, not by
   * reading it back.
   */
  CONSTRAINT sms_message_template_fk
    FOREIGN KEY (tenant_id, template_id) REFERENCES sms_template (tenant_id, id)
    ON DELETE SET NULL (template_id),
  CONSTRAINT sms_message_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT sms_message_idempotency_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT sms_message_idempotency_present CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT sms_message_body_present CHECK (btrim(body) <> ''),
  CONSTRAINT sms_message_phone_shape CHECK (to_phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT sms_message_status_known
    CHECK (status IN ('queued', 'sent', 'delivered', 'failed')),
  -- A sent message has a time, and a time means it was sent.
  CONSTRAINT sms_message_sent_has_a_time
    CHECK ((status IN ('sent', 'delivered')) = (sent_at IS NOT NULL)),
  -- A failure says why. "Failed" with no reason is the row somebody will
  -- ask about and nobody can answer.
  CONSTRAINT sms_message_failure_explained
    CHECK (status <> 'failed' OR btrim(coalesce(failure, '')) <> ''),
  CONSTRAINT sms_message_about_is_whole
    CHECK ((about_type IS NULL) = (about_id IS NULL)),
  CONSTRAINT sms_message_about_type_shape
    CHECK (about_type IS NULL OR about_type ~ '^[a-z][a-z0-9_]{1,47}$')
);

CREATE TRIGGER sms_message_touch BEFORE UPDATE ON sms_message
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "Did the reminder go?", asked about one child.
CREATE INDEX sms_message_about_idx
  ON sms_message (tenant_id, about_type, about_id)
  WHERE about_id IS NOT NULL;

-- "What is stuck", which is the only query an operator runs in a hurry.
CREATE INDEX sms_message_queued_idx
  ON sms_message (tenant_id, created_at)
  WHERE status = 'queued';

-- -------------------------------------------------------------------- RLS

ALTER TABLE sms_sender ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_sender FORCE  ROW LEVEL SECURITY;
ALTER TABLE sms_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_template FORCE  ROW LEVEL SECURITY;
ALTER TABLE sms_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_message FORCE  ROW LEVEL SECURITY;

CREATE POLICY sms_sender_isolation ON sms_sender
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY sms_template_isolation ON sms_template
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY sms_message_isolation ON sms_message
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON sms_sender TO campus_os_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON sms_template TO campus_os_app;
/*
 * No DELETE on the log.
 *
 * What was sent to a parent is not ours to erase, and "we never sent
 * that" is exactly the claim this table exists to settle. A message that
 * should not have gone out is a fact about the school, not a row to
 * remove.
 */
GRANT SELECT, INSERT, UPDATE ON sms_message TO campus_os_app;
