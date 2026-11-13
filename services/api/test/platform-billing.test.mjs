import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * The platform's invoices (S4-PLT-21): the money is the point, so the rules
 * that make it are tested on their own - the monthly charge for each way a
 * plan is priced, and GST split in-state or not, always adding up to the paisa.
 */
const { gst, monthlyCharge } = await import('../dist/platform/billing.js');

test('per student per year: enrolled students x the yearly price / 12, rounded to the paisa', () => {
  // 156 students on Standard, Rs 899 a year: Rs 11,687 a month.
  assert.equal(monthlyCharge({ priceBasis: 'per_student_year', perStudentYearPaise: 89_900, monthlyPaise: 0 }, 156), 1_168_700);
  assert.equal(monthlyCharge({ priceBasis: 'per_student_year', perStudentYearPaise: 49_900, monthlyPaise: 0 }, 7), 29_108);
  assert.equal(monthlyCharge({ priceBasis: 'per_student_year', perStudentYearPaise: 49_900, monthlyPaise: 0 }, 0), 0);
});

test('per school per month: the flat price, whatever the roll', () => {
  assert.equal(monthlyCharge({ priceBasis: 'per_school_month', perStudentYearPaise: 0, monthlyPaise: 1_500_000 }, 900), 1_500_000);
});

test('GST: CGST and SGST in the platform state, IGST outside it, 18% either way', () => {
  assert.deepEqual(gst(1_000_000, '33', '33'), { cgst: 90_000, sgst: 90_000, igst: 0 });
  assert.deepEqual(gst(1_000_000, '29', '33'), { cgst: 0, sgst: 0, igst: 180_000 });
  // No state on file: charged as out of state, which is never short.
  assert.deepEqual(gst(1_000_000, null, '33'), { cgst: 0, sgst: 0, igst: 180_000 });
});

test('GST: an odd paisa goes to SGST, so the halves always add up to the tax', () => {
  const t = gst(29_108, '33', '33');
  assert.equal(t.cgst + t.sgst, Math.round(29_108 * 0.18));
  assert.ok(t.sgst - t.cgst <= 1);
});

/*
 * Yearly, per term or monthly, in advance, on the school's own billing year
 * (S4-PLT-69). Months count by calendar month, so a year's parts add up to
 * twelve whatever days its terms start on.
 */
const { periodFor, periodCharge, equalTerms, termProblem, CALENDAR_MONTHLY } = await import('../dist/platform/billing-periods.js');
const yearly = (yearStart) => ({ cycle: 'yearly', yearStart, termStarts: equalTerms(yearStart) });

test('no profile: a calendar month, as before', () => {
  assert.deepEqual(periodFor(CALENDAR_MONTHLY, '2026-11', []), { start: '2026-11-01', end: '2026-11-30', months: 1 });
  assert.deepEqual(periodFor(CALENDAR_MONTHLY, '2027-02', []), { start: '2027-02-01', end: '2027-02-28', months: 1 });
  assert.equal(periodFor(CALENDAR_MONTHLY, '2026-11', [{ start: '2026-11-01', end: '2026-11-30' }]), null);
});

test('yearly: the whole billing year from its start, then nothing until the next', () => {
  const june = yearly('06-01');
  const year = periodFor(june, '2026-06', []);
  assert.deepEqual(year, { start: '2026-06-01', end: '2027-05-31', months: 12 });
  for (const m of ['2026-07', '2026-12', '2027-05']) assert.equal(periodFor(june, m, [year]), null);
  assert.deepEqual(periodFor(june, '2027-06', [year]), { start: '2027-06-01', end: '2028-05-31', months: 12 });
});

test('yearly, starting mid-year: what is left of the year, prorated', () => {
  assert.deepEqual(periodFor(yearly('06-01'), '2026-11', []), { start: '2026-11-01', end: '2027-05-31', months: 7 });
});

test('a year starting mid-month counts its first month whole, and the year is still twelve', () => {
  assert.deepEqual(periodFor(yearly('06-15'), '2026-06', []), { start: '2026-06-15', end: '2027-06-14', months: 12 });
});

test('terms: three equal terms by default, four months each', () => {
  assert.deepEqual(equalTerms('06-01'), ['06-01', '10-01', '02-01']);
  const p = { cycle: 'term', yearStart: '06-01', termStarts: equalTerms('06-01') };
  const t1 = periodFor(p, '2026-06', []);
  assert.deepEqual(t1, { start: '2026-06-01', end: '2026-09-30', months: 4 });
  assert.equal(periodFor(p, '2026-08', [t1]), null);
  const t2 = periodFor(p, '2026-10', [t1]);
  assert.deepEqual(t2, { start: '2026-10-01', end: '2027-01-31', months: 4 });
  assert.deepEqual(periodFor(p, '2027-02', [t1, t2]), { start: '2027-02-01', end: '2027-05-31', months: 4 });
});

test('terms on custom dates: each from its own start, and the year adds up to twelve', () => {
  const p = { cycle: 'term', yearStart: '06-10', termStarts: ['06-10', '09-15', '01-05'] };
  const t1 = periodFor(p, '2026-06', []);
  assert.deepEqual(t1, { start: '2026-06-10', end: '2026-09-14', months: 3 });
  const t2 = periodFor(p, '2026-09', [t1]);
  assert.deepEqual(t2, { start: '2026-09-15', end: '2027-01-04', months: 4 });
  const t3 = periodFor(p, '2027-01', [t1, t2]);
  assert.deepEqual(t3, { start: '2027-01-05', end: '2027-06-09', months: 5 });
  assert.equal(t1.months + t2.months + t3.months, 12);
});

test('monthly on the billing year day: the 15th to the 14th', () => {
  const p = { cycle: 'monthly', yearStart: '06-15', termStarts: equalTerms('06-15') };
  const nov = periodFor(p, '2026-11', []);
  assert.deepEqual(nov, { start: '2026-11-15', end: '2026-12-14', months: 1 });
  assert.deepEqual(periodFor(p, '2026-12', [nov]), { start: '2026-12-15', end: '2027-01-14', months: 1 });
});

test('moving from monthly to yearly: the rest of the year from the first month not paid', () => {
  const paidJune = [{ start: '2026-06-01', end: '2026-06-30' }];
  assert.equal(periodFor(yearly('06-15'), '2026-06', paidJune), null);
  assert.deepEqual(periodFor(yearly('06-15'), '2026-07', paidJune), { start: '2026-07-01', end: '2027-06-14', months: 11 });
});

test('a month left unbilled is filled without overlapping what was billed after it', () => {
  const later = [{ start: '2026-11-01', end: '2027-05-31' }];
  assert.deepEqual(periodFor(yearly('06-01'), '2026-10', later), { start: '2026-10-01', end: '2026-10-31', months: 1 });
});

test('a period charge: students x the yearly price x months / 12, or the monthly price x months', () => {
  const standard = { priceBasis: 'per_student_year', perStudentYearPaise: 89_900, monthlyPaise: 0 };
  // The owner's example: 200 students, ten months of a June-May year.
  assert.equal(periodCharge(standard, 200, 10), Math.round((200 * 89_900 * 10) / 12));
  assert.equal(periodCharge(standard, 156, 12), 156 * 89_900);
  assert.equal(periodCharge({ priceBasis: 'per_school_month', perStudentYearPaise: 0, monthlyPaise: 1_500_000 }, 900, 4), 6_000_000);
});

test('term starts are refused unless they begin on the year start and move forward a month at a time', () => {
  assert.equal(termProblem('06-01', ['06-01', '10-01', '02-01']), null);
  assert.equal(termProblem('06-01', ['06-01', '06-20']), 'Each term starts in a later month of the billing year than the one before.');
  assert.equal(termProblem('06-01', ['06-01', '02-01', '10-01']), 'Each term starts in a later month of the billing year than the one before.');
  assert.equal(termProblem('06-01', ['07-01', '10-01']), 'The first term starts on the year start.');
  assert.match(termProblem('06-01', ['06-01', '10-30']), /not a month-day/);
  assert.equal(termProblem('06-01', ['06-01']), 'A year has from two to six terms.');
});
