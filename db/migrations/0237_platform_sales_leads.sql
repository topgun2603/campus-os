-- Sales pipeline (owner, 2026-11-02, S4-PLT-37).
--
-- A lead is a school the platform is trying to sign: its name, city, board
-- and roughly how many students, who to talk to there, and where we heard of
-- it. It moves enquiry -> demo booked -> demo done -> trial -> won, or to lost
-- with a reason, and carries the next step, its date and the operator who
-- owns it.
--
-- 1. platform_lead: the lead itself, in the platform tenant. Edited in place
--    (the next step changes every week); every edit is audited by the API.
--    A lead on trial names the school opened for it (S4-PLT-10), so the
--    trial is a real school and not a note saying there is one.
--
-- 2. platform_lead_stage: every move between stages, appended and never
--    edited. Conversion and time-in-stage are read from it, so a lead moved
--    back and forward is counted as what happened rather than where it sits.
--
-- Both are the platform's and only the platform's: forced RLS on the
-- platform tenant, and no function lets a school read them. The contact is
-- the school's decision-maker (principal, trustee), never a parent or child.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds two empty tables.

CREATE TABLE platform_lead (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,
  school_name     text NOT NULL,
  city            text NOT NULL DEFAULT '',
  board           text,
  students        integer,
  contact_name    text NOT NULL DEFAULT '',
  contact_phone   text NOT NULL DEFAULT '',
  contact_email   text NOT NULL DEFAULT '',
  source          text NOT NULL,
  stage           text NOT NULL DEFAULT 'enquiry',
  stage_since     timestamptz NOT NULL DEFAULT now(),
  lost_reason     text,
  lost_note       text NOT NULL DEFAULT '',
  next_step       text NOT NULL DEFAULT '',
  next_step_on    date,
  owner_user_id   uuid,
  owner_name      text,
  school_id       uuid REFERENCES tenant (id) ON DELETE RESTRICT,
  created_by      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_lead_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_lead_name_present CHECK (length(btrim(school_name)) BETWEEN 2 AND 160),
  CONSTRAINT platform_lead_board_known CHECK (board IS NULL OR board IN ('cbse', 'icse', 'state', 'ib', 'igcse', 'other')),
  CONSTRAINT platform_lead_students_sane CHECK (students IS NULL OR students BETWEEN 0 AND 100000),
  CONSTRAINT platform_lead_source_known
    CHECK (source IN ('website', 'referral', 'event', 'call', 'partner', 'other')),
  CONSTRAINT platform_lead_stage_known
    CHECK (stage IN ('enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost')),
  CONSTRAINT platform_lead_lost_says_why
    CHECK ((stage = 'lost') = (lost_reason IS NOT NULL)),
  CONSTRAINT platform_lead_lost_reason_known
    CHECK (lost_reason IS NULL OR lost_reason IN ('price', 'timing', 'competitor', 'no_response', 'not_a_fit', 'other')),
  CONSTRAINT platform_lead_trial_is_a_school CHECK (stage <> 'trial' OR school_id IS NOT NULL),
  CONSTRAINT platform_lead_owner_named CHECK ((owner_user_id IS NULL) = (owner_name IS NULL)),
  CONSTRAINT platform_lead_text_lengths
    CHECK (length(city) <= 80 AND length(contact_name) <= 120 AND length(contact_phone) <= 20
       AND length(contact_email) <= 200 AND length(next_step) <= 300 AND length(lost_note) <= 500)
);

CREATE INDEX platform_lead_by_stage ON platform_lead (tenant_id, stage, next_step_on);

CREATE TRIGGER platform_lead_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_lead
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_lead ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_lead FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_lead_isolation ON platform_lead
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON platform_lead TO campus_os_app;
CREATE POLICY platform_lead_owner_reads ON platform_lead
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE TABLE platform_lead_stage (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id   uuid NOT NULL,
  branch_id   uuid NOT NULL,
  lead_id     uuid NOT NULL REFERENCES platform_lead (id) ON DELETE RESTRICT,
  from_stage  text,
  to_stage    text NOT NULL,
  note        text NOT NULL DEFAULT '',
  by_label    text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_lead_stage_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT platform_lead_stage_known
    CHECK (to_stage IN ('enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost')
       AND (from_stage IS NULL OR from_stage IN ('enquiry', 'demo_booked', 'demo_done', 'trial', 'won', 'lost'))),
  CONSTRAINT platform_lead_stage_moves CHECK (from_stage IS DISTINCT FROM to_stage),
  CONSTRAINT platform_lead_stage_note_length CHECK (length(note) <= 500)
);

CREATE INDEX platform_lead_stage_by_lead ON platform_lead_stage (tenant_id, lead_id, at);

CREATE TRIGGER platform_lead_stage_in_platform_tenant
  BEFORE INSERT OR UPDATE OF tenant_id ON platform_lead_stage
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('platform');

ALTER TABLE platform_lead_stage ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_lead_stage FORCE  ROW LEVEL SECURITY;
CREATE POLICY platform_lead_stage_isolation ON platform_lead_stage
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
GRANT SELECT, INSERT ON platform_lead_stage TO campus_os_app;
CREATE POLICY platform_lead_stage_owner_reads ON platform_lead_stage
  FOR SELECT TO CURRENT_USER
  USING (true);
