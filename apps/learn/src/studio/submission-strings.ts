/** What the studio's Submissions inbox and review say (S4-PUB-16). English, as the studio is. */
const dateOf = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};

const en = {
  title: 'Submissions',
  body: 'Work learners have handed in for your assignments. Network learners are shown by their order reference only.',
  waiting: 'Waiting',
  reviewed: 'Reviewed',
  emptyWaiting: 'Nothing waiting. When a learner hands in an assignment, it shows here.',
  emptyReviewed: 'Nothing reviewed yet.',
  round: (n: number) => `Round ${n}`,
  files: (n: number) => (n === 0 ? 'No files' : `${n} ${n === 1 ? 'file' : 'files'}`),
  handedIn: (iso: string) => `Handed in ${dateOf(iso)}`,
  reviewedAt: (iso: string) => `Reviewed ${dateOf(iso)}`,
  network: 'Network',
  school: 'Your school',
  state: { submitted: 'Waiting', needs_work: 'Needs work', passed: 'Passed' } as Record<string, string>,
  open: 'Review',
  view: 'View',
  search: 'Search assignments or learners',
  colAssignment: 'Assignment',
  colLearner: 'Learner',
  colSource: 'From',
  colState: 'State',
  colHandedIn: 'Handed in',
  colReviewed: 'Reviewed',
  emptyTitle: 'Nothing handed in yet',
  // One submission
  back: 'Back to submissions',
  brief: 'The brief',
  work: 'What they handed in',
  noWords: 'No words - files only.',
  download: 'Download',
  review: 'Your review',
  passed: 'Passed',
  passedHint: 'Done - finishes the lesson for them.',
  needsWork: 'Needs work',
  needsWorkHint: 'They hand in again.',
  feedback: 'Feedback',
  feedbackPlaceholder: 'What was good, and what to change.',
  feedbackRequired: 'Say what needs work.',
  score: 'Score (optional)',
  send: 'Send review',
  sending: 'Sending',
  sent: 'Review sent',
  already: 'This round was reviewed already.',
  failed: 'The review did not send. Try again.',
  yourFeedback: 'Feedback',
  scored: (n: number) => `Score: ${n}%`,
  by: (who: string) => `by ${who}`,
  notFound: 'No such submission.',
};

export type SubmissionStrings = typeof en;

export function submissionStrings(): SubmissionStrings {
  return en;
}
