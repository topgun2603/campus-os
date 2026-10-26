-- A guardian pays their own child's invoice. S2-PAY-08.
--
-- Opening a payment against a bill (POST /v1/payments/orders) needs W on
-- invoicing_payments, which is the office's cell: it also opens an order for
-- any amount on any bill in the school, takes a family's AutoPay mandate and
-- sends the school's pre-debit notices. The parent preset holds R there, so a
-- parent could see what their child owed and could not pay it.
--
-- Permissions are rows, so the rule is a cell: fee_payments, split out of
-- invoicing_payments in authz/default-matrix.json. W on it opens a payment for
-- what is owed on one invoice of a child in reach, through its own route
-- (POST /v1/finance/invoices/{invoiceId}/payments). Only the parent preset
-- holds it. The office's route is untouched and stays on invoicing_payments W,
-- so no staff role - preset or school-authored - lost anything. See the
-- matrix's $fee_payments_note and docs/design/README.md.
--
-- This file does one thing: fee_payments follows invoicing_payments wherever a
-- school's plan lists it, exactly as 0057 did for course_purchases. A school
-- whose modules_enabled is NULL has every module and needs nothing. A school
-- with an explicit list that includes invoicing_payments bought fee collection;
-- without this, its parents' pay button would fail closed for no reason the
-- school chose. A list without invoicing_payments collects no fees and is left
-- alone, as is the open learning tenant (0042), whose '[]' reaches no module.
--
-- The cells themselves are not written here. role_permission is the school's
-- own, and the presets reach it through authz:sync and the seed, from the
-- matrix file, as every other cell does. A guardian role a school authored
-- itself holds no fee_payments until the school grants it: that fails closed -
-- its holders cannot open a payment - rather than this file guessing which of
-- a school's roles are a family's.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Appends "fee_payments" to modules_enabled where it lists
--     invoicing_payments. No such school exists in a seeded database, where
--     modules_enabled is NULL.

UPDATE tenant
   SET modules_enabled = modules_enabled || '["fee_payments"]'::jsonb
 WHERE modules_enabled ? 'invoicing_payments'
   AND NOT modules_enabled ? 'fee_payments';
