import test from 'node:test';
import assert from 'node:assert/strict';
import { classNumber, readDate } from '../dist/students/import-reading.js';

/** The pure half of S4-API-88: how an import reads a class and a date. */

test('a class name stands for its number however a school writes it', () => {
  for (const name of ['9', 'Grade 9', 'grade 9', 'Class IX', 'IX', 'Std. 9', 'Std 9', 'Standard 9', '9th', 'Year 9']) {
    assert.equal(classNumber(name), 9, name);
  }
  assert.equal(classNumber('Class XII'), 12);
  assert.equal(classNumber('1st'), 1);
});

test('a class name with anything else in it stands for no number', () => {
  for (const name of ['LKG', 'Nursery', 'Grade 9 Science', '', null, undefined, '123', 'XIII']) {
    assert.equal(classNumber(name), null, String(name));
  }
});

test('dates are ISO or day first, and a day that does not exist is not read', () => {
  assert.equal(readDate('2014-06-12'), '2014-06-12');
  assert.equal(readDate('12-06-2014'), '2014-06-12');
  assert.equal(readDate('12/06/2014'), '2014-06-12');
  assert.equal(readDate('12.06.2014'), '2014-06-12');
  assert.equal(readDate('1-6-2014'), '2014-06-01');
  assert.equal(readDate(' 03-11-2014 '), '2014-11-03');
  assert.equal(readDate('29-02-2016'), '2016-02-29');
  for (const bad of ['31-02-2014', '29-02-2015', '12-13-2014', '2014/06/12', '12-06-14', 'June 12 2014', '', null]) {
    assert.equal(readDate(bad), null, String(bad));
  }
});
