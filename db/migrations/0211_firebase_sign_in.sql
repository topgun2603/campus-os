-- Sign-in through Firebase (ADR-0030, owner 2026-11-01).
--
-- Firebase proves who somebody is - a phone it sent a code to, an email it
-- sent a link to, a Google account - and the API turns that proof into a
-- session of its own exactly as an OTP or a password does. The session says
-- which way in it came, so "how many staff sign in with Google" and a policy
-- that treats the ways differently have something to read.

ALTER TABLE auth_session DROP CONSTRAINT auth_session_method_known;
ALTER TABLE auth_session ADD CONSTRAINT auth_session_method_known
  CHECK (method IN ('otp', 'password', 'firebase'));
