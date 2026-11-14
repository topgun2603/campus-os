import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsISO8601, IsString, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { rupees } from '../finance/finance.service';
import { TransportService } from './transport.service';

/**
 * Transport fares (S4-API-103, migration 0299): what a seat on a route costs,
 * per instalment, with stops that cost more or less than the route.
 *
 * Set as one grid per route and year, the way the fee structure's amounts are
 * set: the route's line for each instalment and any stop's own, sent whole and
 * replaced whole, so "I removed the Koradacheri price" is expressible. The
 * issue run (S3-API-59) reads fareFor(), the one statement that says which
 * line a child is charged.
 */

const YEAR = /^\d{4}-\d{2}$/;

export class FareLine {
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(12) instalmentNo!: number;
  @ApiProperty({ example: 600000, description: 'Paise; zero allowed, never negative.' }) @IsInt() @Min(0) amountPaise!: number;
  @ApiProperty({ example: '2026-06-10', description: 'A child holding a seat on this day is charged this instalment.' })
  @IsISO8601({ strict: true })
  dueOn!: string;
}

export class StopFares {
  @ApiProperty({ format: 'uuid' }) @IsUUID() stopId!: string;
  @ApiProperty({ type: [FareLine] })
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => FareLine)
  lines!: FareLine[];
}

export class SetRouteFares {
  @ApiProperty({ example: '2026-27' }) @IsString() @Matches(YEAR) academicYear!: string;
  @ApiProperty({ format: 'uuid', description: 'The fee head every line bills under, e.g. Transport Fee.' })
  @IsUUID()
  feeHeadId!: string;
  @ApiProperty({ type: [FareLine], description: 'The route’s own fare per instalment.' })
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => FareLine)
  route!: FareLine[];
  @ApiProperty({ type: [StopFares], description: 'Stops that cost differently. A stop left out pays the route’s fare.' })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => StopFares)
  stops!: StopFares[];
}

export class FareYearQuery {
  @ApiProperty({ example: '2026-27' }) @IsString() @Matches(YEAR) academicYear!: string;
}

export class FareLineView {
  @ApiProperty() instalmentNo!: number;
  @ApiProperty() amountPaise!: number;
  @ApiProperty({ example: '₹6,000' }) amount!: string;
  @ApiProperty() dueOn!: string;
}

export class StopFaresView {
  @ApiProperty({ format: 'uuid' }) stopId!: string;
  @ApiProperty({ example: 'Koradacheri bus stand' }) stopName!: string;
  @ApiProperty() seq!: number;
  @ApiProperty({ type: [FareLineView], description: 'Empty: this stop pays the route’s fare.' }) lines!: FareLineView[];
}

export class RouteFares {
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiPropertyOptional({ format: 'uuid', nullable: true, type: String }) feeHeadId!: string | null;
  @ApiProperty({ type: [FareLineView] }) route!: FareLineView[];
  @ApiProperty({ type: [StopFaresView], description: 'Every stop of the route, in boarding order.' }) stops!: StopFaresView[];
  @ApiProperty({ description: 'Riders holding a seat on this route today.' }) riders!: number;
}

/** One child's fare for one instalment, as the issue run bills it. */
export interface PupilFare {
  feeHeadId: string;
  amountPaise: number;
  dueOn: string;
  routeName: string;
  stopName: string;
}

/**
 * The fare each child is charged for an instalment (S4-API-103).
 *
 * Only a child whose seat (transport_assignment) covers that instalment's due
 * date; their stop's own line when it has one, else the route's. A child with
 * no seat that day is absent from the map - and so is not billed transport.
 */
export async function fareFor(
  client: PoolClient,
  studentIds: readonly string[],
  academicYear: string,
  instalmentNo: number,
): Promise<Map<string, PupilFare>> {
  const { rows } = await client.query<{
    student_id: string;
    fee_head_id: string;
    amount_paise: string;
    due_on: string;
    route_name: string;
    stop_name: string;
  }>(
    `SELECT DISTINCT ON (a.student_id)
            a.student_id, f.fee_head_id, f.amount_paise::text, f.due_on::text,
            r.name AS route_name, st.name AS stop_name
       FROM transport_assignment a
       JOIN transport_fare f
         ON f.route_id = a.route_id AND f.academic_year = $2 AND f.instalment_no = $3
        AND (f.stop_id = a.stop_id OR f.stop_id IS NULL)
       JOIN transport_route r ON r.id = a.route_id
       JOIN transport_stop st ON st.id = a.stop_id
      WHERE a.student_id = ANY($1::uuid[])
        AND a.starts_on <= f.due_on AND (a.ends_on IS NULL OR a.ends_on >= f.due_on)
      ORDER BY a.student_id, (f.stop_id IS NOT NULL) DESC, a.starts_on DESC`,
    [studentIds, academicYear, instalmentNo],
  );
  return new Map(
    rows.map((r) => [
      r.student_id,
      { feeHeadId: r.fee_head_id, amountPaise: Number(r.amount_paise), dueOn: r.due_on, routeName: r.route_name, stopName: r.stop_name },
    ]),
  );
}

const view = (l: { instalment_no: number; amount_paise: string; due_on: string }): FareLineView => ({
  instalmentNo: l.instalment_no,
  amountPaise: Number(l.amount_paise),
  amount: rupees(Number(l.amount_paise)),
  dueOn: l.due_on,
});

@Injectable()
export class FaresService {
  constructor(
    private readonly db: DatabaseService,
    private readonly transport: TransportService,
  ) {}

  /** The route's campus, in the caller's reach: the same rule as every route endpoint. */
  private async routeIn(tenantId: string, userId: string, routeId: string): Promise<{ branch_id: string; name: string }> {
    const route = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; name: string }>(
        'SELECT branch_id, name FROM transport_route WHERE id = $1',
        [routeId],
      );
      return rows[0];
    });
    if (!route) throw new NotFoundException('No such route at this school.');
    const reach = await this.transport.campuses(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(route.branch_id))) {
      throw new ForbiddenException('Not permitted at this campus.');
    }
    return route;
  }

  async get(tenantId: string, userId: string, routeId: string, academicYear: string): Promise<RouteFares> {
    await this.routeIn(tenantId, userId, routeId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: fares } = await client.query<{
        stop_id: string | null;
        instalment_no: number;
        amount_paise: string;
        due_on: string;
        fee_head_id: string;
      }>(
        `SELECT stop_id, instalment_no, amount_paise::text, due_on::text, fee_head_id
           FROM transport_fare WHERE route_id = $1 AND academic_year = $2
          ORDER BY instalment_no`,
        [routeId, academicYear],
      );
      const { rows: stops } = await client.query<{ id: string; name: string; seq: number }>(
        'SELECT id, name, seq FROM transport_stop WHERE route_id = $1 ORDER BY seq, name',
        [routeId],
      );
      const { rows: riders } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM transport_assignment
          WHERE route_id = $1 AND starts_on <= current_date AND (ends_on IS NULL OR ends_on >= current_date)`,
        [routeId],
      );
      return {
        routeId,
        academicYear,
        feeHeadId: fares[0]?.fee_head_id ?? null,
        route: fares.filter((f) => f.stop_id === null).map(view),
        stops: stops.map((s) => ({ stopId: s.id, stopName: s.name, seq: s.seq, lines: fares.filter((f) => f.stop_id === s.id).map(view) })),
        riders: riders[0]?.n ?? 0,
      };
    });
  }

  async set(tenantId: string, userId: string, routeId: string, body: SetRouteFares): Promise<RouteFares> {
    const route = await this.routeIn(tenantId, userId, routeId);
    const twice = (lines: FareLine[]) => new Set(lines.map((l) => l.instalmentNo)).size !== lines.length;
    if (twice(body.route) || body.stops.some((s) => twice(s.lines))) {
      throw new UnprocessableEntityException('An instalment appears twice for the same route or stop. Each has one fare.');
    }
    if (new Set(body.stops.map((s) => s.stopId)).size !== body.stops.length) {
      throw new UnprocessableEntityException('A stop appears twice. Send each stop once, with all its instalments.');
    }

    await this.db.mutate(async (client, audit) => {
      const { rows: before } = await client.query<{ n: number; total: string }>(
        'SELECT count(*)::int AS n, coalesce(sum(amount_paise), 0)::text AS total FROM transport_fare WHERE route_id = $1 AND academic_year = $2',
        [routeId, body.academicYear],
      );
      await client.query('DELETE FROM transport_fare WHERE route_id = $1 AND academic_year = $2', [routeId, body.academicYear]);
      const rows = [
        ...body.route.map((l) => ({ stopId: null as string | null, ...l })),
        ...body.stops.flatMap((s) => s.lines.map((l) => ({ stopId: s.stopId, ...l }))),
      ];
      try {
        for (const r of rows) {
          await client.query(
            `INSERT INTO transport_fare
               (tenant_id, branch_id, route_id, stop_id, academic_year, instalment_no, fee_head_id, amount_paise, due_on)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)`,
            [route.branch_id, routeId, r.stopId, body.academicYear, r.instalmentNo, body.feeHeadId, r.amountPaise, r.dueOn],
          );
        }
      } catch (error) {
        const e = error as { message?: string; constraint?: string };
        if (e.constraint === 'transport_fare_stop_on_route') {
          throw new UnprocessableEntityException('Every stop must be a stop of this route.');
        }
        if (e.constraint === 'transport_fare_head_same_tenant') {
          throw new UnprocessableEntityException('No such fee head at this school.');
        }
        throw error;
      }
      const total = rows.reduce((sum, r) => sum + r.amountPaise, 0);
      audit({
        action: 'transport.fares_set',
        entityType: 'transport_route',
        entityId: routeId,
        branchId: route.branch_id,
        summary: `${route.name} ${body.academicYear}: ${rows.length} fare lines`,
        before: { lines: before[0]?.n ?? 0, totalPaise: Number(before[0]?.total ?? 0) },
        after: { lines: rows.length, totalPaise: total, feeHeadId: body.feeHeadId, stops: body.stops.length },
      });
    });
    return this.get(tenantId, userId, routeId, body.academicYear);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

@ApiTags('transport')
@Controller({ path: 'transport', version: '1' })
export class FaresController {
  constructor(private readonly fares: FaresService) {}

  @Get('routes/:routeId/fares')
  @RequirePermission({ module: 'transport', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'routeFares',
    summary: 'What a seat on a route costs in a year, by instalment, with stops that differ',
  })
  @ApiOkResponse({ type: RouteFares })
  @ApiNotFoundResponse({ description: 'No such route at this school.' })
  @ApiForbiddenResponse({ description: 'A campus the caller does not reach.' })
  get(@Param('routeId', ParseUUIDPipe) routeId: string, @Query() query: FareYearQuery, @Req() request: Request): Promise<RouteFares> {
    const { tenantId, userId } = caller(request);
    return this.fares.get(tenantId, userId, routeId, query.academicYear);
  }

  @Put('routes/:routeId/fares')
  @RequirePermission({ module: 'transport', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setRouteFares',
    summary: 'Set a route’s fares for a year as one grid',
    description:
      'Replaces every fare on the route for that year. A child is billed their stop’s line for an ' +
      'instalment when it has one, else the route’s, and only if they hold a seat on its due date ' +
      '(S4-API-103). Audited with the totals before and after.',
  })
  @ApiOkResponse({ type: RouteFares })
  @ApiUnprocessableEntityResponse({ description: 'A stop of another route, an instalment twice, or a fee head of another school.' })
  @ApiNotFoundResponse({ description: 'No such route at this school.' })
  @ApiForbiddenResponse({ description: 'No transport write, or a campus the caller does not reach.' })
  set(@Param('routeId', ParseUUIDPipe) routeId: string, @Body() body: SetRouteFares, @Req() request: Request): Promise<RouteFares> {
    const { tenantId, userId } = caller(request);
    return this.fares.set(tenantId, userId, routeId, body);
  }
}
