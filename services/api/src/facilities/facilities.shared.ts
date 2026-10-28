import { ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';

export const NOT_AT_CAMPUS = 'Not permitted at this campus.';

export interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

/** The campus filter every read shares: $1 everyone, $2 campuses reached, $3 one campus asked for. */
export const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

/**
 * Which campuses a caller's grants reach, and whether they may act at one.
 * Shared by the hostel and the facilities services: both are a campus's, not
 * a section's, so the question is always "does a grant reach this campus".
 */
@Injectable()
export class CampusReach {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * `pupils`: the campuses whose pupils the grant reaches whole (hostel: a
   * grant narrowed to a section reaches no campus). `campus`: where the
   * grant's holder works, for jobs and spaces that name no child.
   */
  async of(tenantId: string, userId: string, mode: 'pupils' | 'campus' = 'pupils'): Promise<Reach> {
    if (mode === 'campus') {
      const reach = await this.scope.branchReach(tenantId, userId);
      return { everyone: reach.everyone, branchIds: reach.branchIds };
    }
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: scope.branchIds };
  }

  /** Whether a grant reaches this campus whole. Another school's or a made-up id is refused alike. */
  async mayWriteAt(
    tenantId: string,
    userId: string,
    branchId: string,
    mode: 'pupils' | 'campus' = 'pupils',
  ): Promise<void> {
    const exists = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      return (rowCount ?? 0) > 0;
    });
    if (!exists) throw new ForbiddenException(NOT_AT_CAMPUS);
    const reach = await this.of(tenantId, userId, mode);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
  }
}

export function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; constraint?: string } | undefined;
  return e?.code === '23505' && e.constraint === constraint;
}

/** An exclusion constraint refusing an overlap. */
export function isExclusionViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; constraint?: string } | undefined;
  return e?.code === '23P01' && e.constraint === constraint;
}

export function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}
