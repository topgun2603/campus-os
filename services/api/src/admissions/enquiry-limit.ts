/**
 * How often one address may submit an admission enquiry.
 *
 * Its own file because both the module and the controller need it, and
 * importing one from the other is a cycle - the module lists the
 * controller, so the controller cannot reach back for a constant without
 * the two initialising in an order nobody chose.
 *
 * Five an hour, and a setting rather than a constant. A parent submits
 * once, occasionally twice if they mistype something; anything past five is
 * a script. But a school running an open day gets a dozen families on one
 * office wifi behind one address, and the answer to that is a number
 * somebody can change without a deploy - not a comment explaining why the
 * default was wrong that week.
 */
export const ENQUIRY_LIMIT = Number(process.env['ADMISSIONS_ENQUIRY_LIMIT'] ?? 5);

/** An hour, in milliseconds, which is what the throttler wants. */
export const ENQUIRY_WINDOW_MS = Number(process.env['ADMISSIONS_ENQUIRY_WINDOW_MS'] ?? 3_600_000);
