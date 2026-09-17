import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The enquiry a family sends.
 *
 * The phone number is most of this file, because it is the field that
 * decides whether a school can call back and the one people write a
 * dozen ways. Refusing "98765 43210" because it lacks a country code
 * would be a form telling a parent their own number is wrong.
 */
const { toE164, problemsWith } = await import('../dist-test/enquiry.js');

const enquiry = (over = {}) => ({
  fullName: 'Aarav Sharma',
  guardianName: 'Meera Sharma',
  guardianPhone: '9876543210',
  ...over,
});

// ------------------------------------------------------------ the number

test('a ten-digit mobile is an Indian mobile', () => {
  assert.equal(toE164('9876543210'), '+919876543210');
});

test('however it is written', () => {
  // All one number. The API stores exactly one form of it, and asking a
  // parent at a bus stop to reformat their own number to match a regular
  // expression is a form that loses enrolments.
  for (const written of [
    '98765 43210',
    '98765-43210',
    '(98765) 43210',
    '098765 43210',
    '+91 98765 43210',
    '+91-98765-43210',
    '919876543210',
    '  9876543210  ',
  ]) {
    assert.equal(toE164(written), '+919876543210', written);
  }
});

test('a number from elsewhere keeps its own country', () => {
  // A family applying from abroad. The plus is theirs and is believed.
  assert.equal(toE164('+44 7700 900123'), '+447700900123');
});

test('what is not a number comes back as nothing', () => {
  // Nothing rather than a best guess: sending the API something it will
  // reject produces a message written for a developer.
  assert.equal(toE164(''), null);
  assert.equal(toE164('   '), null);
  assert.equal(toE164('abc'), null);
  assert.equal(toE164('12345'), null, 'too short to be a number anywhere');
  assert.equal(toE164('+0123456789'), null, 'a country code cannot start with zero');
  assert.equal(toE164('9'.repeat(20)), null, 'longer than E.164 allows');
});

test('the result is exactly what the API accepts', () => {
  // The same pattern the intake enforces, so a number that passes here
  // cannot be refused there for its shape.
  const api = /^\+[1-9][0-9]{7,14}$/;
  for (const written of ['9876543210', '+91 98765 43210', '+44 7700 900123']) {
    assert.match(toE164(written), api, written);
  }
});

// --------------------------------------------------------- what is missing

test('a child with no name and a parent with no name are both asked for', () => {
  const problems = problemsWith(enquiry({ fullName: '  ', guardianName: '' }));
  assert.match(problems.fullName, /child’s name/);
  assert.match(problems.guardianName, /your name/i);
});

test('a number to call back on is the one thing that is not optional', () => {
  assert.match(problemsWith(enquiry({ guardianPhone: '' })).guardianPhone, /number to call/);
  assert.match(problemsWith(enquiry({ guardianPhone: 'abc' })).guardianPhone, /phone number/);
});

test('an email is optional, and a wrong one is said kindly', () => {
  assert.equal(problemsWith(enquiry({ guardianEmail: '' })).guardianEmail, undefined);
  assert.equal(problemsWith(enquiry({ guardianEmail: 'meera@example.com' })).guardianEmail, undefined);
  assert.match(problemsWith(enquiry({ guardianEmail: 'meera' })).guardianEmail, /email address/);
});

test('an address with a plus or a subdomain is an address', () => {
  // The pattern is loose on purpose. A clever one rejects real addresses,
  // and the cost of a wrong one here is a school that telephones instead.
  for (const address of ['a+b@example.co.in', 'meera@mail.school.example', "o'brien@example.com"]) {
    assert.equal(problemsWith(enquiry({ guardianEmail: address })).guardianEmail, undefined, address);
  }
});

test('a date of birth in the future is a mistyped year', () => {
  /*
   * Not a validation flourish. A mistyped year is the commonest error in
   * a date field, and a child born in 2062 reaches the registrar as a
   * real application they have to telephone about.
   */
  const problems = problemsWith(enquiry({ dateOfBirth: '2062-04-12' }));
  assert.match(problems.dateOfBirth, /in the future/);
});

test('a date that is not a date is said as a format, not as a failure', () => {
  assert.match(problemsWith(enquiry({ dateOfBirth: 'last April' })).dateOfBirth, /year-month-day/);
});

test('a real enquiry has nothing wrong with it', () => {
  assert.deepEqual(
    problemsWith(
      enquiry({
        guardianPhone: '98765 43210',
        guardianEmail: 'meera@example.com',
        dateOfBirth: '2019-04-12',
      }),
    ),
    {},
  );
});

test('the three optional fields are genuinely optional', () => {
  // Every field a form asks for is a family that abandons it. The school
  // needs enough to call back and no more.
  assert.deepEqual(problemsWith(enquiry()), {});
});
