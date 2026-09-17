/**
 * What a family sends, and what comes back.
 *
 * The API's `EnquiryIntake` is the contract; this is the subset a public
 * form can honestly fill. `seekingClassId` is deliberately not here: it
 * wants a class uuid, and nothing public returns the list of classes a
 * school offers, so a form asking for one would be asking a parent for
 * an identifier they cannot know. What they want to say - "reception",
 * "class 6" - has nowhere to go until there is an endpoint for it.
 */
export interface Enquiry {
  fullName: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail?: string | undefined;
  dateOfBirth?: string | undefined;
}

export interface Accepted {
  /** What the family quotes on the telephone. */
  reference: string;
  stage: string;
}

/**
 * Indian mobile numbers arrive written a dozen ways.
 *
 * "98765 43210", "098765 43210", "+91 98765-43210" and "919876543210"
 * are one number, and the API stores exactly one form of it - E.164,
 * `^\+[1-9][0-9]{7,14}$`. Normalising here rather than refusing means a
 * parent on a phone at a bus stop is not made to reformat their own
 * number to satisfy a regular expression.
 *
 * Returns null when it cannot be made into a number rather than sending
 * something the API will reject with a message written for a developer.
 */
export function toE164(raw: string, defaultCountry = '91'): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Anything that is not a digit, except a leading plus, is punctuation
  // somebody typed for readability.
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (plus) return check(digits);

  // A ten-digit Indian mobile, with or without the trunk zero people
  // still write out of habit.
  if (digits.length === 10) return check(`${defaultCountry}${digits}`);
  if (digits.length === 11 && digits.startsWith('0')) {
    return check(`${defaultCountry}${digits.slice(1)}`);
  }
  // Already carries a country code, written without the plus.
  return check(digits);
}

function check(digits: string): string | null {
  const e164 = `+${digits}`;
  // The API's own pattern, so a number that passes here passes there.
  return /^\+[1-9][0-9]{7,14}$/.test(e164) ? e164 : null;
}

/**
 * What is wrong with the form, in words a parent can act on.
 *
 * Checked here as well as at the API because the API's messages are
 * written for a developer reading a 400, and because a round trip to be
 * told a phone number is malformed is a round trip.
 *
 * The API remains the authority: everything here is also enforced there,
 * and a submission that gets past this still has to get past that.
 */
export function problemsWith(enquiry: Enquiry): Record<string, string> {
  const problems: Record<string, string> = {};

  if (!enquiry.fullName.trim()) {
    problems['fullName'] = 'Please tell us the child’s name.';
  } else if (enquiry.fullName.trim().length > 120) {
    problems['fullName'] = 'That name is longer than we can store.';
  }

  if (!enquiry.guardianName.trim()) {
    problems['guardianName'] = 'Please tell us your name.';
  }

  if (!enquiry.guardianPhone.trim()) {
    problems['guardianPhone'] = 'We need a number to call you back on.';
  } else if (!toE164(enquiry.guardianPhone)) {
    problems['guardianPhone'] = 'That does not look like a phone number.';
  }

  const email = enquiry.guardianEmail?.trim();
  // Deliberately loose. An address either reaches somebody or it does
  // not, and a clever pattern rejects real addresses - the cost of a
  // wrong one here is a school that calls instead of writing.
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    problems['guardianEmail'] = 'That does not look like an email address.';
  }

  const born = enquiry.dateOfBirth?.trim();
  if (born) {
    const date = new Date(`${born}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) {
      problems['dateOfBirth'] = 'Please give the date as year-month-day.';
    } else if (date.getTime() > Date.now()) {
      // Not a validation flourish: a mistyped year is the commonest
      // error in a date field, and a child born in 2062 reaches the
      // registrar as a real application.
      problems['dateOfBirth'] = 'That date is in the future.';
    }
  }

  return problems;
}
