-- The owner reads across schools only for the platform (S1-DAT-17).
--
-- 0220 to 0265 gave the platform's panels their counts: a definer runs as the
-- owner, and on RDS the owner sees only what a policy lets it. Each panel
-- added its policies as USING (true), so the owner could read every school's
-- students, staff, invoices, sign-ins and audit trail whoever it was acting
-- for, and only the check inside each definer stood between a school's session
-- and another school's rows. Every definer does make that check today, and an
-- API session is ai_school_app, which none of these policies name. So nothing
-- has leaked this way: this takes away the second lock that was missing. A
-- definer that forgets its check now finds nothing.
--
-- app_owner_acts_for_platform() is what those definers already ask, now asked
-- by the policy as well. It is not a definer: it runs as the owner, inside
-- the owner's own policies, and reads `tenant` through tenant_owner_lookup,
-- which stays open because sign-in and webhooks resolve a school from nothing.
-- Each policy calls it through a subquery so it runs once per statement rather
-- than once per row.
--
-- Stays USING (true), because it is asked before there is a school in hand or
-- holds nothing of a school's people:
--   * tenant_owner_lookup, payment_owner_lookup, store_checkout_owner_lookup
--     and content_video's lookup, which webhooks and sign-in depend on.
--   * sync_horizon and sync_tombstone, which sync:prune works across schools
--     with no tenant set.
--   * the platform's own tables, admission_transition (one shared list) and
--     careers_school_profile (published on the public board).
--
-- Removed, because they gave nothing:
--   * payment_owner_health and support_ticket_owner_times repeat a policy the
--     table already has (payment_owner_lookup, support_ticket_owner_reads_queue).
--   * teacher_subject_owner_reads and teacher_load_owner_reads: no definer has
--     ever read those tables.
--
-- Added, because two definers have been reading nothing on RDS, and running
-- them as a non-superuser owner is what showed it:
--   * app_my_feature_flags (0218) never saw school_feature_flag, so a school's
--     own setting was ignored and it got the flag's default.
--   * app_build_floor_for (0048, the forced update gate) never saw
--     app_build_floor, so no minimum build was ever enforced. It answers before
--     sign-in, for the platform's floor and a school's, and a floor is a number
--     and a store link, so this one is open.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function and changes,
-- adds, removes and renames owner policies. No row changes. Locally the owner
-- is a superuser and none of this has any effect. On RDS the platform's panels
-- read what they read before, only for a caller in the platform tenant, while
-- school flags and minimum builds that were already set start to take effect.
-- A floor in force will now send older app builds to the store. Scripts that
-- connect as the owner with no tenant set keep tenant lookup and sync:prune.

CREATE POLICY school_feature_flag_owner_reads ON school_feature_flag
  FOR SELECT TO CURRENT_USER
  USING (tenant_id = app_current_tenant_id());

CREATE POLICY app_build_floor_owner_reads ON app_build_floor
  FOR SELECT TO CURRENT_USER
  USING (true);

CREATE FUNCTION app_owner_acts_for_platform()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SET search_path = public, pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM tenant t
                  WHERE t.id = app_current_tenant_id() AND t.kind = 'platform')
$$;

COMMENT ON FUNCTION app_owner_acts_for_platform() IS
  'Whether this session is acting for the platform tenant. Used by the owner''s policies, so a '
  'definer reads across schools only for the platform. S1-DAT-17.';
REVOKE ALL ON FUNCTION app_owner_acts_for_platform() FROM PUBLIC;

ALTER POLICY ai_proposal_owner_health ON ai_proposal USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY app_user_owner_onboarding ON app_user USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY audit_event_owner_security ON audit_event USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY auth_session_owner_security ON auth_session USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY branch_owner_counts ON branch USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY class_owner_onboarding ON class USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY device_token_owner_builds ON device_token USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY fee_structure_owner_onboarding ON fee_structure USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY invoice_owner_rollover ON invoice USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY notification_owner_health ON notification USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY nps_response_owner_reads ON nps_response USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY role_owner_find ON role USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY role_grant_owner_find ON role_grant USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY section_owner_onboarding ON section USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY sms_message_owner_health ON sms_message USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY staff_owner_onboarding ON staff USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY student_owner_counts ON student USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY student_guardian_owner_onboarding ON student_guardian USING ((SELECT app_owner_acts_for_platform()));
ALTER POLICY support_message_owner_times ON support_message USING ((SELECT app_owner_acts_for_platform()));

-- Opening a school and setting its status are the platform's doors (0213).
ALTER POLICY tenant_owner_opens_school ON tenant
  WITH CHECK (kind = 'school' AND (SELECT app_owner_acts_for_platform()));
ALTER POLICY tenant_owner_sets_school_status ON tenant
  USING (kind = 'school' AND (SELECT app_owner_acts_for_platform()))
  WITH CHECK (kind = 'school' AND (SELECT app_owner_acts_for_platform()));

DROP POLICY payment_owner_health ON payment;
DROP POLICY support_ticket_owner_times ON support_ticket;
DROP POLICY teacher_subject_owner_reads ON teacher_subject;
DROP POLICY teacher_load_owner_reads ON teacher_load;

-- It was added for the health panel, and app_resolve_video's webhook has relied on it since.
ALTER POLICY content_video_owner_health ON content_video RENAME TO content_video_owner_lookup;

-- audit_event's partitions hold copies of its policies (0079), the one changed above included.
SELECT app_secure_partitions('audit_event');
