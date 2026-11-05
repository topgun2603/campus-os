import { LmsScreen } from '../../lms/LmsScreen.js';
import { DoubtsScreen } from '../../lms/DoubtsScreen.js';
import { apiLmsSource } from '../../lms/lms.source.js';
import { CoursesScreen } from '../../lms/CoursesScreen.js';
import { apiCoursesSource } from '../../lms/courses.source.js';
import { CourseAuthoringScreen } from '../../lms/CourseAuthoringScreen.js';
import { apiAuthoringSource } from '../../lms/authoring.source.js';
import { apiNetworkSource } from '../../lms/network.source.js';
import { apiSalesSource } from '../../lms/sales.source.js';
import { PlayerScreen } from '../../lms/PlayerScreen.js';
import { apiPlayerSource } from '../../lms/player.source.js';
import { useGo } from '../../lib/go.js';
import { api, baseUrl } from '../../auth/session.js';

/** The Learning plug-in module (ADR-0029). */
const lms = apiLmsSource(api);
const courses = apiCoursesSource(api);
const authoring = apiAuthoringSource(api);
const network = apiNetworkSource(api);
const sales = apiSalesSource(api);
const player = apiPlayerSource(api);

export const LmsPage = () => <LmsScreen source={lms} />;
export const DoubtsPage = () => <DoubtsScreen source={lms} />;
export const CoursesPage = () => <CoursesScreen source={courses} />;

export const AuthoringPage = ({ course }: { course: string | undefined }) => (
  <CourseAuthoringScreen source={authoring} network={network} sales={sales} initialCourseId={course} />
);

export function LessonPlayerPage({ courseId, lesson }: { courseId: string; lesson: string | undefined }) {
  const go = useGo();
  return (
    <PlayerScreen
      source={player}
      courseId={courseId}
      initialLessonId={lesson}
      // The API hands back a path on its own host; the console may be served from another.
      resolveUrl={(path) => (path.startsWith('/') ? `${baseUrl()}${path}` : path)}
      onBack={() => go('/lms/courses')}
    />
  );
}
