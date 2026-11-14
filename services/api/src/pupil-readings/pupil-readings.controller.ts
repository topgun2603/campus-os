import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { ApprovedPupilReadings, PupilReadingQuery, PupilReadingView, PupilReadings } from './pupil-readings.dto';
import { PupilReadingsService } from './pupil-readings.service';

/**
 * Whoever may read the pupil's marks (the item's recorded assumption): the
 * readings are about results and attendance, so they sit behind the marks'
 * own cell, reached as the marks are.
 */
const MARKS_OF_THE_PUPIL = {
  module: 'exams_grading',
  level: 'R',
  row: { kind: 'student', from: 'params', key: 'id' },
} as const;

const REFUSED =
  'No read access to marks, a pupil outside this person’s reach - which includes a pupil at another ' +
  'school and an id that names nobody - or a reach that is only as the pupil’s family: a draft is ' +
  'for staff until a teacher approves it. Also: the Claude add-on is off, or this month’s cap is ' +
  'spent (code addon_disabled, addon_cap_reached).';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * The AI reading of a pupil (S4-AI-11), on their student record.
 *
 * Read only: every reading is a proposal the AI service filed, marked as
 * written with AI, a draft until a teacher approves it (S4-WEB-96). Nothing
 * here changes a mark or a record.
 */
@ApiTags('students')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'students', version: '1' })
export class PupilReadingsController {
  constructor(private readonly readings: PupilReadingsService) {}

  @Get(':id/ai-readings')
  @RequirePermission(MARKS_OF_THE_PUPIL)
  @ApiOperation({
    operationId: 'listPupilAiReadings',
    summary: 'The AI readings of a pupil, newest first, drafts included - for staff',
    description:
      'Each reading: when its figures were read, a summary, strengths and concerns each with the ' +
      'figures it cites, next steps, and its status - draft until a teacher approves it. With the ' +
      'pupil’s ai_performance_analysis consent and the school’s add-on as they stand, so a screen ' +
      'can say why there is none.',
  })
  @ApiOkResponse({ type: PupilReadings })
  @ApiForbiddenResponse({ description: REFUSED })
  list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PupilReadingQuery,
    @Req() request: Request,
  ): Promise<PupilReadings> {
    const { tenantId, userId } = caller(request);
    return this.readings.list(tenantId, userId, id, query.limit ?? 5);
  }

  @Get(':id/ai-readings/approved')
  @RequirePermission(MARKS_OF_THE_PUPIL)
  @ApiOperation({
    operationId: 'listApprovedPupilAiReadings',
    summary: 'The approved AI readings of a pupil: the text a teacher approved, never a draft',
    description:
      'Newest approval first. Each is the model’s words as a teacher approved them, or the teacher’s own ' +
      'edit - nothing else. Whoever reads the pupil’s marks may read these, the pupil’s family included: ' +
      'approving is what makes a reading theirs (S4-WEB-96). The parent app’s route returns the same shape.',
  })
  @ApiOkResponse({ type: ApprovedPupilReadings })
  @ApiForbiddenResponse({ description: 'No read access to marks, or a pupil outside this person’s reach.' })
  async approved(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PupilReadingQuery,
    @Req() request: Request,
  ): Promise<ApprovedPupilReadings> {
    const { tenantId } = caller(request);
    return { studentId: id, items: await this.readings.approved(tenantId, id, query.limit ?? 5) };
  }

  @Post(':id/ai-readings')
  @HttpCode(201)
  @RequirePermission(MARKS_OF_THE_PUPIL)
  @ApiOperation({
    operationId: 'readPupilNow',
    summary: 'Read again: an AI reading of this pupil now',
    description:
      'The pupil’s figures as they stand, read by the school’s Claude tier at once (list price; the ' +
      'nightly run reads changed pupils at half the price). Filed as a draft for a teacher to ' +
      'approve, replacing the pupil’s undecided draft. Counted in the school’s Claude usage.',
  })
  @ApiCreatedResponse({ type: PupilReadingView })
  @ApiForbiddenResponse({ description: REFUSED })
  @ApiUnprocessableEntityResponse({
    description:
      'No ai_performance_analysis consent in force for this pupil, or nothing recorded about them yet. ' +
      'Nothing was sent.',
  })
  @ApiBadGatewayResponse({ description: 'The model gave no usable reading. Nothing was filed.' })
  readNow(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<PupilReadingView> {
    const { tenantId, userId } = caller(request);
    return this.readings.readNow(tenantId, userId, id);
  }
}
