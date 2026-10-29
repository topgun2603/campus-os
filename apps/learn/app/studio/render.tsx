import { redirect } from 'next/navigation';
import { StudioApp } from '../../src/studio/app';
import { CourseBuilderApp, CoursesApp } from '../../src/studio/courses-app';
import { ReviewsApp } from '../../src/reviews/studio-reviews';
import { DoubtsApp } from '../../src/doubts/studio-doubts';
import { SalesApp } from '../../src/studio/sales-app';
import { QuizBuilderApp } from '../../src/studio/quiz-builder';
import { SubmissionApp, SubmissionsApp } from '../../src/studio/submissions';
import { TextEditorApp } from '../../src/studio/text-editor';
import { ShortDetailApp, ShortsApp } from '../../src/studio/shorts-app';
import { studioStrings } from '../../src/studio/strings';
import type { StudioPage } from '../../src/studio/views';
import { StudioShell, StudioState } from '../../src/studio/views';
import { currentWho } from '../session';
import { requestStrings } from '../strings';

const PATHS: Record<StudioPage, string> = {
  dashboard: '/studio',
  kyc: '/studio/kyc',
  profile: '/studio/profile',
  courses: '/studio/courses',
  course: '/studio/courses',
  shorts: '/studio/shorts',
  short: '/studio/shorts',
  sales: '/studio/sales',
  write: '/studio/courses',
  quiz: '/studio/courses',
  assignment: '/studio/courses',
  submissions: '/studio/submissions',
  submission: '/studio/submissions',
  reviews: '/studio/reviews',
  doubts: '/studio/doubts',
};

/**
 * Every studio page: signed out goes to the studio's sign-in and back; a
 * learner account is the no-permission state, with the way to the teacher
 * account on the same number; a teacher gets the shell, and the page loads
 * in the browser through /api/studio (the access token lives only there).
 */
export async function renderStudio(page: StudioPage, courseId?: string, shortId?: string) {
  const [{ locale }, who] = await Promise.all([requestStrings(), currentWho()]);
  const back = page === 'submission' && shortId ? `/studio/submissions/${shortId}` : page === 'assignment' && courseId && shortId ? `/studio/courses/${courseId}/assignments/${shortId}` : page === 'quiz' && courseId && shortId ? `/studio/courses/${courseId}/quizzes/${shortId}` : page === 'write' && courseId && shortId ? `/studio/courses/${courseId}/lessons/${shortId}` : page === 'course' && courseId ? `/studio/courses/${courseId}` : page === 'short' && shortId ? `/studio/shorts/${shortId}` : PATHS[page];
  if (!who) redirect(`/sign-in?as=teacher&next=${encodeURIComponent(back)}`);
  const s = studioStrings(locale);
  if (who.kind !== 'teacher') {
    // No studio to frame: the learner account gets the state alone, not someone's sidebar.
    return (
      <div className="page-wrap pt-8 sm:pt-14">
        <StudioState s={s} kind="learner" />
      </div>
    );
  }
  return (
    <StudioShell s={s} page={page} name={who.name}>
      {page === 'courses' ? (
        <CoursesApp locale={locale} />
      ) : page === 'submissions' ? (
        <SubmissionsApp />
      ) : page === 'submission' && shortId ? (
        <SubmissionApp id={shortId} />
      ) : page === 'assignment' && courseId && shortId ? (
        <TextEditorApp courseId={courseId} lessonId={shortId} mode="assignment" />
      ) : page === 'quiz' && courseId && shortId ? (
        <QuizBuilderApp courseId={courseId} lessonId={shortId} />
      ) : page === 'write' && courseId && shortId ? (
        <TextEditorApp courseId={courseId} lessonId={shortId} />
      ) : page === 'doubts' ? (
        <DoubtsApp />
      ) : page === 'reviews' ? (
        <ReviewsApp />
      ) : page === 'sales' ? (
        <SalesApp />
      ) : page === 'shorts' ? (
        <ShortsApp />
      ) : page === 'short' && shortId ? (
        <ShortDetailApp id={shortId} />
      ) : page === 'course' && courseId ? (
        <CourseBuilderApp locale={locale} id={courseId} />
      ) : (
        <StudioApp locale={locale} page={page} />
      )}
    </StudioShell>
  );
}
