-- A failed pre-trip check reaches the desk's phones. S4-TRA-09.
--
-- A new event kind, so the two lists of known kinds gain it. The rows themselves
-- are the usual outbox rows: one per phone, or skipped with the reason.

ALTER TABLE notification_preference
  DROP CONSTRAINT notification_preference_kind_known,
  ADD CONSTRAINT notification_preference_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed'));

ALTER TABLE notification
  DROP CONSTRAINT notification_kind_known,
  ADD CONSTRAINT notification_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed'));
