-- Shorts may be up to two minutes. S4-API-28.
--
-- ADR-0024 set 60 seconds; the owner raised it to two minutes on 2026-10-28,
-- because a teacher explaining a worked example needs more than a minute.
-- The API checks the provider's measured duration against the same number
-- (SHORT_MAX_SECONDS); this keeps the public copy honest whatever the API does.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Widens market_short_short from 1-60 to 1-120 seconds. Every existing row
--     already satisfies the wider check.

ALTER TABLE market_short DROP CONSTRAINT market_short_short;
ALTER TABLE market_short ADD CONSTRAINT market_short_short CHECK (duration_seconds BETWEEN 1 AND 120);
