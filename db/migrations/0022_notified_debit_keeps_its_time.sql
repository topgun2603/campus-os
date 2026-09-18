-- A debit that was notified keeps saying so after it fails.
--
-- 0020 wrote the rule as an equivalence:
--
--   CHECK ((status IN ('notified', 'charged')) = (notified_at IS NOT NULL))
--
-- which reads correctly and forbids the two states the notice period
-- exists to record.
--
-- A debit that was notified and then refused by the bank becomes
-- 'failed', and it still has its notice time - so the update is rejected.
-- A debit notified and then cancelled because the family revoked does the
-- same. What the constraint leaves as the way out is clearing
-- `notified_at`, which throws away the evidence that the payer was told,
-- and that is the one fact an AutoPay dispute turns on: the question is
-- never "was this charged" but "were they told before it was".
--
-- So it becomes two implications instead. Notified or charged requires a
-- time. Scheduled requires none - a debit nobody has told anyone about
-- must not claim it was. Everything that ended keeps whatever it had,
-- because both are true of an ended debit: some were notified and some
-- were cancelled before anyone got round to it.
--
-- The lesson worth writing down is about the test rather than the CHECK.
-- S2-DAT-08's tests passed because they tested the states a debit is
-- *written* in, and a state machine is wrong in the transitions.

ALTER TABLE mandate_debit DROP CONSTRAINT mandate_debit_notified_has_a_time;

ALTER TABLE mandate_debit ADD CONSTRAINT mandate_debit_notified_has_a_time
  CHECK (
    (status NOT IN ('notified', 'charged') OR notified_at IS NOT NULL)
    AND (status <> 'scheduled' OR notified_at IS NULL)
  );

COMMENT ON COLUMN mandate_debit.notified_at IS
  'When the payer was told this was coming. Set before the debit may be charged, and kept afterwards whatever became of it - a failed debit that was notified is a different thing from one that never was.';
