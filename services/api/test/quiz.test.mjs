import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * A course quiz's rules (S4-API-32), on their own: what a quiz may be, that
 * a learner's view carries no key, and how each kind of question is marked.
 */
const { validateQuestions, learnerView, markAttempt, reveal, cleanAnswers, normaliseAnswer, toInput, QuizProblem } = await import(
  '../dist/learning/quiz.js'
);

const QUIZ = [
  { id: 'q1', kind: 'single', prompt: 'The discriminant of x² - 5x + 6?', options: ['1', '25', '-1'], correctOptions: [0], explanation: '25 - 24 = 1' },
  { id: 'q2', kind: 'multiple', prompt: 'Which are roots of x² - 5x + 6?', options: ['2', '3', '6'], correctOptions: [0, 1], points: 2 },
  { id: 'q3', kind: 'true_false', prompt: 'A quadratic can have three roots.', correctAnswer: false },
  { id: 'q4', kind: 'short', prompt: 'Name the formula.', acceptedAnswers: ['Quadratic formula', 'the quadratic formula', 'QUADRATIC  formula.'] },
];

test('a quiz is checked whole, and the question at fault is named', () => {
  const ok = validateQuestions(QUIZ);
  assert.equal(ok.length, 4);
  assert.deepEqual(ok[0].options, [{ id: 'a', text: '1' }, { id: 'b', text: '25' }, { id: 'c', text: '-1' }]);
  assert.deepEqual(ok[0].correct, ['a']);
  assert.deepEqual(ok[1].correct, ['a', 'b']);
  assert.equal(ok[2].correct, false);
  assert.deepEqual(ok[3].correct, ['Quadratic formula', 'the quadratic formula'], 'answers kept as typed, repeats by meaning dropped');

  const bad = [
    [[], /at least one question/],
    [[{ kind: 'single', prompt: 'x', options: ['a', 'b'], correctOptions: [] }], /Question 1: mark the right answer/],
    [[{ kind: 'single', prompt: 'x', options: ['a', 'b'], correctOptions: [0, 1] }], /exactly one right answer/],
    [[{ kind: 'multiple', prompt: 'x', options: ['a'], correctOptions: [0] }], /between 2 and 10 options/],
    [[{ kind: 'single', prompt: 'x', options: ['a', 'b'], correctOptions: [5] }], /mark the right answer/],
    [[{ kind: 'true_false', prompt: 'x' }], /true or false/],
    [[{ kind: 'short', prompt: 'x', acceptedAnswers: [] }], /accepted answers/],
    [[{ kind: 'essay', prompt: 'x' }], /question type/],
    [[{ kind: 'true_false', prompt: '  ', correctAnswer: true }], /write the question/],
    [[...QUIZ, { kind: 'true_false', prompt: 'y', correctAnswer: true, points: 11 }], /Question 5: points/],
  ];
  for (const [input, message] of bad) {
    assert.throws(() => validateQuestions(input), (e) => e instanceof QuizProblem && message.test(e.message), String(message));
  }
});

test('the learner\'s view carries no key and no explanation, shuffled or not', () => {
  const q = validateQuestions(QUIZ);
  for (const shuffle of [false, true]) {
    const view = learnerView(q, shuffle);
    const json = JSON.stringify(view);
    assert.doesNotMatch(json, /correct|explanation|accepted|Quadratic formula|25 - 24/);
    assert.equal(view.length, 4);
    assert.deepEqual(new Set(view.map((v) => v.id)), new Set(['q1', 'q2', 'q3', 'q4']));
  }
  // Shuffled with a fixed hand: a different order, the same options.
  const seq = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4];
  let i = 0;
  const view = learnerView(q, true, () => seq[i++ % seq.length]);
  const q1 = view.find((v) => v.id === 'q1');
  assert.deepEqual(new Set(q1.options.map((o) => o.text)), new Set(['1', '25', '-1']));
});

test('each kind is marked as it should be; points weigh; the pass mark decides', () => {
  const q = validateQuestions(QUIZ);
  const all = markAttempt(q, { q1: 'a', q2: ['b', 'a'], q3: false, q4: '  the QUADRATIC   formula. ' }, 6000);
  assert.deepEqual(all.marks, { q1: true, q2: true, q3: true, q4: true });
  assert.deepEqual([all.earned, all.total, all.scoreBp, all.passed], [5, 5, 10000, true]);

  const some = markAttempt(q, { q1: 'b', q2: ['a'], q3: true, q4: 'quadratic' }, 6000);
  assert.deepEqual(some.marks, { q1: false, q2: false, q3: false, q4: false }, 'a subset of the right options is wrong');

  const partly = markAttempt(q, { q1: 'a', q2: ['a', 'b'] }, 6000);
  assert.deepEqual([partly.earned, partly.scoreBp, partly.passed], [3, 6000, true], 'exactly the pass mark passes');
  const under = markAttempt(q, { q2: ['a', 'b'] }, 6000);
  assert.deepEqual([under.scoreBp, under.passed], [4000, false]);
});

test('garbage answers are dropped, never trusted; unanswered is wrong', () => {
  const q = validateQuestions(QUIZ);
  const cleaned = cleanAnswers(q, { q1: ['a'], q2: 'a', q3: 'false', q4: 42, extra: 'x', __proto__: { q1: 'a' } });
  assert.deepEqual(cleaned, {});
  assert.deepEqual(cleanAnswers(q, 'not an object'), {});
  assert.deepEqual(cleanAnswers(q, { q2: ['a', 'a', 'b'] }), { q2: ['a', 'b'] });
});

test('after an attempt the key and the explanations are revealed for it', () => {
  const q = validateQuestions(QUIZ);
  const answers = { q1: 'b', q3: false };
  const { marks } = markAttempt(q, answers, 6000);
  const shown = reveal(q, answers, marks);
  assert.deepEqual(shown[0], {
    id: 'q1',
    right: false,
    yourAnswer: 'b',
    correctOptions: ['a'],
    correctAnswer: null,
    acceptedAnswers: [],
    explanation: '25 - 24 = 1',
  });
  assert.equal(shown[2].right, true);
  assert.equal(shown[1].yourAnswer, null);
});

test('a question goes back to its author in the shape they wrote it', () => {
  const [q1, q2, q3, q4] = validateQuestions(QUIZ).map(toInput);
  assert.deepEqual([q1.options, q1.correctOptions], [['1', '25', '-1'], [0]]);
  assert.deepEqual(q2.correctOptions, [0, 1]);
  assert.equal(q3.correctAnswer, false);
  assert.deepEqual(q4.acceptedAnswers, ['Quadratic formula', 'the quadratic formula']);
  assert.equal(normaliseAnswer('ＡＢＣ.'), 'abc', 'full-width letters and a final full stop do not count');
});
