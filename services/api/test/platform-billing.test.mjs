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
