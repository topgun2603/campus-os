import { ExamStudioScreen } from '../../exams/ExamStudioScreen.js';
import { apiExamsSource } from '../../exams/exams.source.js';
import { AnswerSheetScreen } from '../../answer-sheets/AnswerSheetScreen.js';
import { apiSheetsSource } from '../../answer-sheets/sheets.source.js';
import { api } from '../../auth/session.js';

/** The Examinations plug-in module (ADR-0029). */
const exams = apiExamsSource(api);
const sheets = apiSheetsSource(api);

export const ExamStudioPage = ({ paper }: { paper: string | undefined }) => <ExamStudioScreen source={exams} initialPaperId={paper} />;
export const AnswerSheetsPage = ({ paper }: { paper: string | undefined }) => <AnswerSheetScreen source={sheets} initialPaperId={paper} />;
