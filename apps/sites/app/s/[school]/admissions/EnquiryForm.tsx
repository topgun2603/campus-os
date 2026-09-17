'use client';

import { useState } from 'react';
import { problemsWith } from '../../../../src/enquiry';
import type { Enquiry } from '../../../../src/enquiry';

/**
 * The form a parent fills in.
 *
 * The one interactive thing on the public sites, and therefore the only
 * client component. Everything around it is static - the page is the top
 * of the admissions funnel and has to be indexable, and a form that only
 * exists after JavaScript runs is a form a crawler never sees and a
 * parent on a slow connection waits for.
 *
 * Five fields, three of them optional. Every field a form asks for is a
 * family that abandons it, and the school only needs enough to call
 * back: who the child is, who you are, and a number. The date of birth
 * is asked because it decides which year group they are applying for,
 * and the email because some families prefer to be written to.
 *
 * What is deliberately not asked is the class. The API wants a class
 * uuid, nothing public returns the list a school offers, and a parent
 * does not know one. A dropdown of made-up options would be worse than
 * the registrar asking on the telephone.
 */
export function EnquiryForm({ schoolName }: { schoolName: string }) {
  const [enquiry, setEnquiry] = useState<Enquiry>({
    fullName: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    dateOfBirth: '',
  });
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [state, setState] = useState<
    'idle' | 'sending' | 'sent' | 'busy' | 'notOpen' | 'failed'
  >('idle');
  const [reference, setReference] = useState('');

  const set = (key: keyof Enquiry, value: string) => {
    setEnquiry((current) => ({ ...current, [key]: value }));
    // The message goes as soon as they start fixing it. Leaving it under
    // a field somebody is actively correcting is the form arguing.
    setProblems((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  if (state === 'sent') {
    return (
      <div className="enquiry-done" role="status">
        <h2>Thank you — we have your enquiry</h2>
        {/*
          The reference is the point of this screen after the press. It is
          what the school's registrar searches for, and a family who
          closes the tab without it has to explain themselves from the
          beginning.
        */}
        <p>
          {schoolName} will call you. Your reference is <strong>{reference}</strong> — quote it
          if you telephone before we reach you.
        </p>
      </div>
    );
  }

  return (
    <form
      className="enquiry"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();

        const found = problemsWith(enquiry);
        if (Object.keys(found).length) {
          setProblems(found);
          return;
        }

        setState('sending');
        void fetch('/api/enquiry', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(enquiry),
        })
          .then(async (response) => {
            if (response.status === 201) {
              const body = (await response.json()) as { reference: string };
              setReference(body.reference);
              setState('sent');
              return;
            }
            if (response.status === 422) {
              const body = (await response.json()) as { problems?: Record<string, string> };
              setProblems(body.problems ?? {});
              setState('idle');
              return;
            }
            /*
             * Three answers, three sentences.
             *
             * A school running an open day puts a dozen families behind
             * one office wifi, so being told there have been too many is
             * ordinary. A school that is on the platform but has not
             * finished setting up is not the family's problem and not
             * ours either - retrying will not help and telephoning will.
             * Everything else is us.
             */
            setState(
              response.status === 429 ? 'busy' : response.status === 409 ? 'notOpen' : 'failed',
            );
          })
          .catch(() => setState('failed'));
      }}
    >
      <Field
        id="fullName"
        label="Your child’s name"
        value={enquiry.fullName}
        problem={problems['fullName']}
        onChange={(value) => set('fullName', value)}
        required
      />

      <Field
        id="dateOfBirth"
        label="Date of birth"
        hint="So we know which year group to talk about."
        type="date"
        value={enquiry.dateOfBirth ?? ''}
        problem={problems['dateOfBirth']}
        onChange={(value) => set('dateOfBirth', value)}
      />

      <Field
        id="guardianName"
        label="Your name"
        value={enquiry.guardianName}
        problem={problems['guardianName']}
        onChange={(value) => set('guardianName', value)}
        autoComplete="name"
        required
      />

      <Field
        id="guardianPhone"
        label="Your phone number"
        hint="Written however you like — 98765 43210 is fine."
        // tel rather than number: a number input strips the leading zero
        // people still write, and puts a spinner on a phone number.
        type="tel"
        value={enquiry.guardianPhone}
        problem={problems['guardianPhone']}
        onChange={(value) => set('guardianPhone', value)}
        autoComplete="tel"
        required
      />

      <Field
        id="guardianEmail"
        label="Your email"
        hint="We will call either way."
        type="email"
        value={enquiry.guardianEmail ?? ''}
        problem={problems['guardianEmail']}
        onChange={(value) => set('guardianEmail', value)}
        autoComplete="email"
      />

      {state === 'busy' ? (
        <p className="enquiry-trouble" role="status">
          We have had several enquiries from your connection in the last hour. Please try again
          shortly, or telephone the school.
        </p>
      ) : null}

      {state === 'notOpen' ? (
        <p className="enquiry-trouble" role="status">
          {schoolName} is not taking enquiries through this page yet. Please telephone the
          school — they will be able to help.
        </p>
      ) : null}

      {state === 'failed' ? (
        <p className="enquiry-trouble" role="status">
          We could not send that just now, and nothing has been recorded. Please try again.
        </p>
      ) : null}

      <button className="cta" type="submit" disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Send the enquiry'}
      </button>

      <p className="enquiry-note">
        {schoolName} will use this to contact you about a place. Nothing here is a commitment
        on either side.
      </p>
    </form>
  );
}

/**
 * One field, its hint and its problem.
 *
 * The problem is tied to the input with `aria-describedby` and announced
 * by `role="alert"`. A red border says nothing to somebody using a
 * screen reader, and a message that is only visual is a form that cannot
 * be completed without sight.
 */
function Field({
  id,
  label,
  hint,
  type = 'text',
  value,
  problem,
  onChange,
  autoComplete,
  required = false,
}: {
  id: string;
  label: string;
  hint?: string;
  type?: string;
  value: string;
  problem?: string | undefined;
  onChange: (value: string) => void;
  autoComplete?: string;
  required?: boolean;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const problemId = problem ? `${id}-problem` : undefined;
  const described = [hintId, problemId].filter(Boolean).join(' ');

  return (
    <div className="field" data-problem={problem ? 'true' : undefined}>
      <label htmlFor={id}>
        {label}
        {required ? null : <span className="field-optional"> (optional)</span>}
      </label>
      {hint ? (
        <span className="field-hint" id={hintId}>
          {hint}
        </span>
      ) : null}
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...(autoComplete ? { autoComplete } : {})}
        {...(described ? { 'aria-describedby': described } : {})}
        aria-invalid={problem ? true : undefined}
      />
      {problem ? (
        <span className="field-problem" id={problemId} role="alert">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
