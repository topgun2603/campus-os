-- Mark sheets record who submitted them by id. S4-API-09.
--
-- exam_mark_sheet kept only submitted_by_label, a name, "for the reason
-- audit_event gives: the record outlives the account". That is right for
-- showing who signed. It is wrong for attributing work: S4-API-08's
-- marks_on_time appraisal evidence matched a teacher to a sheet by comparing
-- the label to app_user.full_name, so two teachers with one name shared each
-- other's evidence, and a rename dropped a teacher's history. On an HR record
-- that is a wrong finding about a person.
--
-- The label stays, for display. This adds the id beside it, nullable: sheets
-- submitted before this file have none until the backfill below finds one.

ALTER TABLE exam_mark_sheet ADD COLUMN submitted_by_user_id uuid;

ALTER TABLE exam_mark_sheet
  ADD CONSTRAINT exam_mark_sheet_submitter_same_tenant
  FOREIGN KEY (tenant_id, submitted_by_user_id) REFERENCES app_user (tenant_id, id)
  ON DELETE RESTRICT;

-- Backfill by unique name match only. A label that names exactly one user in
-- the tenant is that user. A label that names two, or none, stays NULL: the
-- appraisal evidence leaves those sheets out and counts them as unattributed
-- rather than guessing at whose they were.
UPDATE exam_mark_sheet ms
   SET submitted_by_user_id = u.id
  FROM (
    SELECT tenant_id, full_name, min(id::text)::uuid AS id
      FROM app_user
     GROUP BY tenant_id, full_name
    HAVING count(*) = 1
  ) u
 WHERE ms.submitted_by_label IS NOT NULL
   AND ms.submitted_by_user_id IS NULL
   AND u.tenant_id = ms.tenant_id
   AND u.full_name = ms.submitted_by_label;

CREATE INDEX exam_mark_sheet_submitter
  ON exam_mark_sheet (tenant_id, submitted_by_user_id)
  WHERE submitted_by_user_id IS NOT NULL;
