import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';

/**
 * The CP-SAT solver, which runs as its own service (services/solver).
 *
 * Python because OR-Tools is, and separate because the blueprint puts every
 * Python technique beside the API rather than inside it. The solver is handed
 * ids and numbers and returns ids and slots. It holds no database credential
 * and writes nothing: the proposal row, the names in an explanation and the
 * commit are all this API's, so there is no path from the solver to the grid
 * that does not pass a person.
 */

export interface SolverLesson {
  id: string;
  sectionId: string;
  subjectId: string | null;
  teacherId: string | null;
  room: string | null;
  periodsPerWeek: number;
}

export interface SolverProblem {
  days: number[];
  periodIds: string[];
  lessons: SolverLesson[];
  teacherBlocks: { teacherId: string; day: number; periodId: string | null }[];
  roomBlocks: { room: string; day: number; periodId: string | null }[];
  maxPerDay: number;
  timeLimitSeconds: number;
}

export interface SolverRule {
  kind: 'section' | 'teacher' | 'room' | 'unavailable' | 'spacing' | 'demand';
  sectionId?: string;
  teacherId?: string;
  subjectId?: string;
  room?: string;
  maxPerDay?: number;
}

export interface SolverConflictRaw {
  kind: 'teacher_overloaded' | 'section_overloaded' | 'room_overloaded' | 'spacing' | 'combination';
  sectionId?: string;
  teacherId?: string;
  subjectId?: string;
  room?: string;
  needed?: number;
  available?: number;
  maxPerDay?: number;
  rules?: SolverRule[];
  lessonIds: string[];
}

export type SolverAnswer =
  | {
      status: 'optimal' | 'feasible';
      assignments: { lessonId: string; day: number; periodId: string }[];
      objective?: number;
      wallSeconds: number;
    }
  | { status: 'infeasible'; conflicts: SolverConflictRaw[]; wallSeconds: number }
  | { status: 'timeout'; message: string; wallSeconds: number };

/** How long past the solver's own limit to wait for its answer to arrive. */
const TRANSPORT_GRACE_MS = 10_000;

@Injectable()
export class SolverClient {
  private readonly logger = new Logger(SolverClient.name);

  /** Read per call, so a test can point the API at a solver it started. */
  private base(): string {
    return (process.env['SOLVER_URL'] ?? 'http://127.0.0.1:8090').replace(/\/+$/, '');
  }

  async solve(problem: SolverProblem): Promise<SolverAnswer> {
    let response: Response;
    try {
      response = await fetch(`${this.base()}/solve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(problem),
        // The solver bounds itself; this bounds the wait for a solver that
        // has stopped answering altogether.
        signal: AbortSignal.timeout(problem.timeLimitSeconds * 1000 + TRANSPORT_GRACE_MS),
      });
    } catch (error) {
      this.logger.error(`Solver unreachable at ${this.base()}: ${(error as Error).message}`);
      throw new ServiceUnavailableException(
        'The timetable solver is not answering. The current timetable is unchanged; try again shortly.',
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`Solver answered ${response.status}: ${detail.slice(0, 500)}`);
      throw new ServiceUnavailableException(
        'The timetable solver could not take this request. The current timetable is unchanged.',
      );
    }

    return (await response.json()) as SolverAnswer;
  }
}
