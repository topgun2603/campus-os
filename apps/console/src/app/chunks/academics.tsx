import { AttendanceScreen } from '../../attendance/AttendanceScreen.js';
import { CalendarScreen } from '../../calendar/CalendarScreen.js';
import { apiCalendarSource } from '../../calendar/calendar.source.js';
import { TimetableScreen } from '../../timetable/TimetableScreen.js';
import { apiTimetableSource } from '../../timetable/timetable.source.js';
import { CreatorScreen } from '../../timetable/CreatorScreen.js';
import { apiCreatorSource } from '../../timetable/creator.source.js';
import { AppraisalScreen } from '../../appraisal/AppraisalScreen.js';
import { apiAppraisalSource } from '../../appraisal/appraisal.source.js';
import { api } from '../../auth/session.js';

/** The Academics plug-in module (ADR-0029). */
const calendar = apiCalendarSource(api);
const timetable = apiTimetableSource(api);
const creator = apiCreatorSource(api);
const appraisal = apiAppraisalSource(api);

export const AttendancePage = () => <AttendanceScreen />;
export const CalendarPage = () => <CalendarScreen source={calendar} />;
export const AppraisalPage = () => <AppraisalScreen source={appraisal} />;

export const TimetablePage = (props: { campus: string | undefined; onCreate: (branchId: string) => void }) => (
  <TimetableScreen source={timetable} {...props} />
);

export const TimetableCreatePage = (props: {
  campus: string | undefined;
  onBack: (branchId: string) => void;
  onPublished: (branchId: string) => void;
}) => <CreatorScreen source={creator} {...props} />;
