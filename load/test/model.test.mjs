import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arrivalScenario,
  arrivalStages,
  BASELINE_PER_SECOND,
  BOTTOM_UP,
  durationOf,
  JOURNEYS,
  peakPerSecond,
  PROFILES,
  SCHOOL,
  SPIKE,
  totalVUs,
  withSpike,
} from '../lib/model.js';

/**
 * The load model's arithmetic (S3-OPS-02).
 *
 * The README quotes these numbers. If one changes here, a test fails and the
 * README gets read again - the alternative is a document describing a model
 * nobody runs.
 */

const close = (actual, expected, tolerance = 0.005) =>
  assert.ok(Math.abs(actual - expected) / expected < tolerance, `${actual} is not ~${expected}`);

test('the school is the one the load seed builds', () => {
  assert.equal(SCHOOL.students, 12 * 4 * 25);
  assert.equal(SCHOOL.families, (SCHOOL.students / 5) * 4, 'five admissions are four families');
});

test('the baseline rates the README quotes, per school', () => {
  close(BASELINE_PER_SECOND.parentAppOpen, 0.0381);
  close(BASELINE_PER_SECOND.staffFinanceView, 0.000952, 0.01);
  close(BASELINE_PER_SECOND.paymentStart, 0.000317, 0.01);
});

test('50x is the blueprint’s figure, and a bottom-up estimate lands within a factor of two of it', () => {
  assert.equal(SPIKE, 50);
  const modelResults = BASELINE_PER_SECOND.parentAppOpen * SPIKE;
  const modelPayments = BASELINE_PER_SECOND.paymentStart * SPIKE;
  close(modelResults, 1.905);

  // Close enough that 50x is not a number pulled from the air. Results day
  // comes out at 1.5x the estimate and payments at 1.0x, so where they
  // differ the model is the more demanding.
  close(modelResults / BOTTOM_UP.resultsPeakPerSecond, 1.5, 0.01);
  close(modelPayments / BOTTOM_UP.feePeakPaymentsPerSecond, 0.99, 0.01);
  for (const [model, estimate] of [
    [modelResults, BOTTOM_UP.resultsPeakPerSecond],
    [modelPayments, BOTTOM_UP.feePeakPaymentsPerSecond],
  ]) {
    assert.ok(model / estimate > 0.5 && model / estimate < 2, `model ${model} vs estimate ${estimate}`);
  }
});

test('every spike profile peaks at SPIKE and starts and ends at the baseline', () => {
  for (const name of ['resultsDay', 'feeDeadline']) {
    for (const variant of ['full', 'smoke']) {
      const stages = PROFILES[name][variant];
      assert.equal(Math.max(...stages.map((s) => s.to)), SPIKE, `${name}.${variant}`);
      assert.equal(stages[0].from, 1);
      assert.equal(stages.at(-1).to, 1);
      // Continuous: each stage starts where the last one ended.
      stages.slice(1).forEach((s, i) => assert.equal(s.from, stages[i].to, `${name}.${variant} stage ${i + 1}`));
    }
  }
  assert.ok(durationOf(PROFILES.resultsDay.smoke) <= 120, 'a smoke run is short enough for a shared laptop');
  assert.equal(durationOf(PROFILES.resultsDay.full), 42 * 60);
  assert.equal(durationOf(PROFILES.feeDeadline.full), 55 * 60);
});

test('results day is 1x of ordinary opens plus 49x of results checks', () => {
  const stages = PROFILES.resultsDay.full;
  const ordinary = arrivalStages(BASELINE_PER_SECOND.parentAppOpen, stages.map((s) => ({ ...s, from: 1, to: 1 })));
  const results = arrivalStages(BASELINE_PER_SECOND.parentAppOpen, stages, { minus: 1 });

  assert.equal(results.startRate, 0, 'no results to check before they are published');
  const peak = Math.max(...results.stages.map((s) => s.target)) + ordinary.stages[0].target;
  close(peak, BASELINE_PER_SECOND.parentAppOpen * 3600 * SPIKE, 0.01);
});

test('rates are per hour, so a single school does not round to nothing', () => {
  const { timeUnit, stages } = arrivalStages(BASELINE_PER_SECOND.parentAppOpen, PROFILES.baseline.full);
  assert.equal(timeUnit, '1h');
  assert.equal(stages[0].target, 137);
  // And schools multiply.
  assert.equal(arrivalStages(BASELINE_PER_SECOND.parentAppOpen, PROFILES.baseline.full, { schools: 20 }).stages[0].target, 2743);
});

test('a smaller spike scales the peak and the decay, and leaves the baseline alone', () => {
  const stepped = withSpike(PROFILES.resultsDay.full, 10);
  assert.equal(Math.max(...stepped.map((s) => s.to)), 10);
  assert.equal(stepped[0].from, 1);
  assert.equal(stepped.at(-1).to, 1);
  assert.equal(stepped[3].to, 2, 'the 10x shoulder of a 50x spike is 2x of a 10x one');
});

test('the VU pool covers the longest journey at the peak', () => {
  const scenario = arrivalScenario('x', JOURNEYS.parentResults, BASELINE_PER_SECOND.parentAppOpen, PROFILES.resultsDay.full, {
    minus: 1,
  });
  const peak = peakPerSecond(BASELINE_PER_SECOND.parentAppOpen, PROFILES.resultsDay.full, { minus: 1 });
  assert.ok(scenario.maxVUs >= peak * JOURNEYS.parentResults.maxSeconds);
  assert.ok(scenario.preAllocatedVUs <= scenario.maxVUs);
  assert.equal(scenario.executor, 'ramping-arrival-rate');
  assert.equal(scenario.gracefulStop, `${JOURNEYS.parentResults.maxSeconds}s`);
});

test('the VU total is the sum of every scenario’s ceiling', () => {
  // What setup() checks the sessions file against: every VU id needs a
  // session of its own in whichever pool it draws from.
  assert.equal(totalVUs({ a: { maxVUs: 6 }, b: { maxVUs: 267 }, c: {} }), 273);
});
