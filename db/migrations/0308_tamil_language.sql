-- Tamil beside English and Hindi. S4-API-115.
--
-- The owner, 2026-11-16: Tamil is a third language everywhere the product
-- offers English and Hindi, listed English, Tamil, Hindi. Two tables pinned the
-- language to the first two by a CHECK, and both now accept 'ta':
--
--   whatsapp_template  a school's WhatsApp and SMS wording per language (0099)
--   platform_quote     the language a quote is printed in (0239)
--
-- Nothing is backfilled: no row is in Tamil until somebody writes one.

ALTER TABLE whatsapp_template
  DROP CONSTRAINT whatsapp_template_language_known,
  ADD CONSTRAINT whatsapp_template_language_known CHECK (language IN ('en', 'ta', 'hi'));

ALTER TABLE platform_quote
  DROP CONSTRAINT platform_quote_language_known,
  ADD CONSTRAINT platform_quote_language_known CHECK (language IN ('en', 'ta', 'hi'));
