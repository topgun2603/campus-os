-- Pupils and parents read their own library loans and holds, and hear about them.
-- S4-API-129.
--
-- 0107 gave the library to staff alone: "borrowing from the app is not built, and
-- a child's own loans are not a thing to search". The owner reversed that on
-- 2026-12-22 (docs/design/README.md row 22): the pupil and the parent presets
-- hold library R, and the grant's row scope - {"own_record": true} for a pupil,
-- {"own_children": true} for a parent - is what keeps them to the one child.
-- The library's reads match a loan or a hold by its borrower for those two
-- reaches and by its campus for everybody else, so a family grant still sees no
-- catalogue, no stock and nobody else's books. Neither preset holds W: a family
-- does not issue, renew or place a hold; the desk does.
--
-- The cell is written for existing schools exactly as authz:sync would write it,
-- 0066's pattern: only the preset roles, found by key; never over a cell the
-- school already wrote; whether or not the plan lists the module, which
-- app_tenant_has_module checks on every request anyway.
--
-- And the notification kind `library`: a book due tomorrow, a book overdue, a
-- copy set aside for a hold. Ids only, like every other kind.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * One role_permission row per school for each of its 'pupil' and 'parent'
--     roles that has no library cell yet.
--   * Widens the two event-kind checks by one value. No row changes.

ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, 'library', 'R'
  FROM role r
 WHERE r.key IN ('pupil', 'parent')
ON CONFLICT (role_id, module) DO NOTHING;

ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;

ALTER TABLE notification_preference
  DROP CONSTRAINT notification_preference_kind_known,
  ADD CONSTRAINT notification_preference_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided', 'paper_due',
                          'library'));

ALTER TABLE notification
  DROP CONSTRAINT notification_kind_known,
  ADD CONSTRAINT notification_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided', 'paper_due',
                          'library'));
