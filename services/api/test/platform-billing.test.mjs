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

/*
 * Top-ups (S4-PLT-70): students added during a paid period are billed for the
 * months left in it, from the month they joined, at the period's price. The
 * owner's example: 1,000 paid for, 200 join in August, a June-May year.
 */
const { topUpFor, previousMonth, indiaToday, lastDay } = await import('../dist/platform/billing-periods.js');

test('1,000 to 1,200 in August, yearly: 200 x price / 12 x 10, and paid goes to 1,200', () => {
  const year = { start: '2026-06-01', end: '2027-05-31', months: 12, paidStudents: 1000, unitPaise: 89_900 };
  const top = topUpFor(year, '2026-08', 1200);
  assert.deepEqual(top, {
    start: '2026-08-01',
    end: '2027-05-31',
    months: 10,
    students: 200,
    paidStudents: 1200,
    taxablePaise: Math.round((200 * 89_900 * 10) / 12),
  });
});

test('1,000 to 1,200 in August, per term: the two months left in the June-September term; the next term counts 1,200', () => {
  const term = { start: '2026-06-01', end: '2026-09-30', months: 4, paidStudents: 1000, unitPaise: 89_900 };
  const top = topUpFor(term, '2026-08', 1200);
  assert.equal(top.months, 2);
  assert.equal(top.taxablePaise, Math.round((200 * 89_900 * 2) / 12));
  assert.deepEqual([top.start, top.end], ['2026-08-01', '2026-09-30']);
});

test('1,000 to 1,200 in August, monthly: August alone; September is billed for 1,200 in advance', () => {
  const aug = { start: '2026-08-01', end: '2026-08-31', months: 1, paidStudents: 1000, unitPaise: 89_900 };
  const top = topUpFor(aug, '2026-08', 1200);
  assert.equal(top.months, 1);
  assert.equal(top.taxablePaise, Math.round((200 * 89_900) / 12));
});

test('every cycle charges the 200 the same for August to May', () => {
  const unit = 89_900;
  const yearly = topUpFor({ start: '2026-06-01', end: '2027-05-31', months: 12, paidStudents: 1000, unitPaise: unit }, '2026-08', 1200).taxablePaise;
  // Per term: August-September by top-up, then two four-month terms counting 1,200 in advance.
  const term = topUpFor({ start: '2026-06-01', end: '2026-09-30', months: 4, paidStudents: 1000, unitPaise: unit }, '2026-08', 1200).taxablePaise
    + Math.round((200 * unit * 8) / 12);
  // Monthly: August by top-up, then nine months counting 1,200.
  const monthly = topUpFor({ start: '2026-08-01', end: '2026-08-31', months: 1, paidStudents: 1000, unitPaise: unit }, '2026-08', 1200).taxablePaise
    + 9 * Math.round((200 * unit) / 12);
  assert.ok(Math.abs(yearly - term) <= 1 && Math.abs(yearly - monthly) <= 9, `${yearly} ${term} ${monthly}`);
});

test('a withdrawal never lowers what was paid, and a pupil who left and came back is not billed twice', () => {
  const year = { start: '2026-06-01', end: '2027-05-31', months: 12, paidStudents: 1000, unitPaise: 89_900 };
  assert.equal(topUpFor(year, '2026-09', 950), null);
  assert.equal(topUpFor(year, '2026-09', 1000), null);
  // Topped up to 1,200 in August; down to 1,150 and back to 1,200 in October owes nothing more.
  assert.equal(topUpFor({ ...year, paidStudents: 1200 }, '2026-10', 1200), null);
  assert.equal(topUpFor({ ...year, paidStudents: 1200 }, '2026-10', 1201).students, 1);
});

test('a month the period did not charge gets no top-up from it', () => {
  const term = { start: '2026-06-01', end: '2026-09-30', months: 4, paidStudents: 1000, unitPaise: 89_900 };
  assert.equal(topUpFor(term, '2026-10', 1200), null);
  assert.equal(topUpFor(term, '2026-05', 1200), null);
});

test('a year starting mid-month tops up from its own start in its first month', () => {
  const year = { start: '2026-06-15', end: '2027-06-14', months: 12, paidStudents: 10, unitPaise: 1_200 };
  assert.deepEqual(topUpFor(year, '2026-06', 11), { start: '2026-06-15', end: '2027-06-14', months: 12, students: 1, paidStudents: 11, taxablePaise: 1_200 });
});

test('the calendar helpers: month before, last day, and India’s date', () => {
  assert.equal(previousMonth('2027-01'), '2026-12');
  assert.equal(lastDay('2028-02'), '2028-02-29');
  assert.equal(indiaToday(new Date('2026-11-30T19:00:00Z')), '2026-12-01');
});
