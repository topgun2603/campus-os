-- A subject the school may leave out of an exam. S4-API-120.
--
-- The owner, 2026-11-17: "Physical Education mark is optional, most of the
-- times the PET exams will not be conducted in schools". Every subject a
-- class takes becomes a paper of each exam (exam_plan, 0300), and a date sheet
-- could not be published while any paper had no day - so a school that holds
-- no PE exam had to remove the paper by hand from every class, every exam.
--
-- exam_optional marks the subject: its paper is still on every date sheet, so
-- a school that does hold the exam gives it a day as usual. Left without a day
-- it is "not held": publishing the date sheet goes ahead without it, it stays a
-- draft, and nobody is asked for its marks. Giving it a day later and
-- publishing again holds it after all.
--
-- Physical education goes in optional: the subjects whose names say so are
-- marked here, once. A school changes any subject in Academic settings.

ALTER TABLE subject ADD COLUMN exam_optional boolean NOT NULL DEFAULT false;

UPDATE subject
   SET exam_optional = true
 WHERE lower(btrim(name)) ~ '^(physical education|physical training|physical edu\.?|p\.? ?e\.?|p\.? ?e\.? ?t\.?|p\.? ?t\.?|games|sports|yoga)$';
