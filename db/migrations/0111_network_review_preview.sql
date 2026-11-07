-- A reviewer's preview of a course under network review (S3-API-53, ADR-0014 C5).
--
-- Our team reviews every course before it is listed. Until now the only way a
-- reviewer could see the lessons was to open the seller's whole school as a
-- support session (0025): thirty minutes inside every module, writes included,
-- to answer "what do these lessons look like". This is the narrow door.
--
-- A preview is one row in the SELLER's tenant, written by the API in the same
-- transaction as the audit event the school reads - who looked, at which
-- course and revision, why, and until when. Playback then asks for a live row
-- naming that operator and that review, and reads only that course's lessons
-- and their media, read-only, under the seller's tenant id. No token is
-- minted, nobody joins the school, and nothing else of the school is reached.
--
-- It is not an impersonation_grant on purpose: a live grant is a door that
-- PermissionGuard waves through for every module, and an operator's live
-- grant is reused when they open the school. A preview is neither.
--
-- No policy reaches across tenants and no definer function is added: the
-- seller's tenant id comes from the review row we wrote in the open tenant
-- (0094), as approval's does.

CREATE TABLE network_review_preview (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  -- The course's campus, copied from the listing.
  branch_id        uuid NOT NULL,
  listing_id       uuid NOT NULL,
  course_id        uuid NOT NULL,

  /*
   * The open tenant's network_review row this preview is for. Not a foreign
   * key: it is another tenant's row. The API reads it before writing this.
   */
  review_id        uuid NOT NULL,
  -- The revision under review. A change to the lessons bumps the listing's,
  -- and a preview of a revision that is no longer the listing's plays nothing.
  revision         int NOT NULL,

  -- The operator, by id and by name, as on impersonation_grant: a user of
  -- another tenant, so no foreign key, and the name a school reads later.
  operator_user_id uuid NOT NULL,
  operator_label   text NOT NULL,
  -- Why. A sentence somebody typed; the school reads it.
  reason           text NOT NULL,

  started_at       timestamptz NOT NULL DEFAULT now(),
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT network_review_preview_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_review_preview_listing_same_tenant
    FOREIGN KEY (tenant_id, listing_id) REFERENCES course_listing (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_review_preview_course_same_tenant
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT network_review_preview_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT network_review_preview_reason_present CHECK (btrim(reason) <> ''),
  CONSTRAINT network_review_preview_label_present CHECK (btrim(operator_label) <> ''),
  CONSTRAINT network_review_preview_revision_sane CHECK (revision >= 1),
  -- Time-boxed by the database too: an hour is the most a preview runs.
  CONSTRAINT network_review_preview_time_boxed
    CHECK (expires_at > started_at AND expires_at <= started_at + interval '60 minutes')
);

-- "Does this operator have a live preview of this review", asked on every play.
CREATE INDEX network_review_preview_live_idx
  ON network_review_preview (tenant_id, review_id, operator_user_id, expires_at);

CREATE TRIGGER network_review_preview_in_school
  BEFORE INSERT OR UPDATE OF tenant_id ON network_review_preview
  FOR EACH ROW EXECUTE FUNCTION app_row_in_tenant_kind('school');

COMMENT ON TABLE network_review_preview IS
  'A platform reviewer previewing one course under network review: who, why, which revision, until when. Read-only, one course, visible to the school in its audit trail.';

ALTER TABLE network_review_preview ENABLE ROW LEVEL SECURITY;
ALTER TABLE network_review_preview FORCE  ROW LEVEL SECURITY;

CREATE POLICY network_review_preview_isolation ON network_review_preview
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No UPDATE, no DELETE: a preview that happened stays a fact, and one ends by
-- running out.
GRANT SELECT, INSERT ON network_review_preview TO campus_os_app;

-- ------------------------------------------- who may preview: a permission row
--
-- The platform's review endpoints so far ask PlatformGuard, which reads a role
-- name. The preview asks role_permission instead: R on network_review, held in
-- the platform tenant. network_review is a platform module, not a school's -
-- it is not in authz/default-matrix.json and no school's grant names it.
--
-- As 0081 did, this writes the cell for an existing deployment so its
-- operators keep the Preview button: only the platform tenant's operator role,
-- found by its key, ON CONFLICT DO NOTHING. A platform that does not want it
-- removes the row.

ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'network_review', 'R'
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'platform'
 WHERE r.key = 'platform_operator'
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
