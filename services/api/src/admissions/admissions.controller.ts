import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { Public } from '../auth/public.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AdmissionsService } from './admissions.service';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from './enquiry-limit';
import {
  Applicant,
  ApplicantDetail,
  EnquiryAccepted,
  CreateApplication,
  EnquiryIntake,
  EnrolApplicant,
  Pipeline,
  NextAdmissionNumber,
  PipelinePage,
  PipelineQuery,
  StageMove,
} from './admissions.dto';

/**
 * Admissions, for staff.
 *
 * Gated on student_records, which is the module a school grants to whoever
 * runs its front office. The pipeline and the list are additionally narrowed
 * to the campuses the caller reaches, so a branch registrar sees their own
 * intake rather than every campus's.
 */
@ApiTags('admissions')
@Controller({ path: 'admissions', version: '1' })
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Get('pipeline')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getAdmissionsPipeline',
    summary: 'How many applications sit in each stage',
    description:
      'Every stage is returned, including the empty ones. An empty Waitlisted tells a ' +
      'registrar something, and a board that silently loses its empty columns changes ' +
      'shape as people move through it.',
  })
  @ApiOkResponse({ type: Pipeline })
  pipeline(@Query() query: PipelineQuery, @Req() request: Request): Promise<Pipeline> {
    const { tenantId, userId } = who(request);
    return this.admissions.pipeline(tenantId, userId, query.branchId);
  }

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listAdmissions',
    summary: 'The applications themselves, filtered and paged',
    description:
      'One search box over name, reference and guardian phone, because a registrar at a ' +
      'counter has one of the three and does not know which field it belongs to.',
  })
  @ApiOkResponse({ type: PipelinePage })
  list(@Query() query: PipelineQuery, @Req() request: Request): Promise<PipelinePage> {
    const { tenantId, userId } = who(request);
    return this.admissions.list(tenantId, userId, query);
  }

  @Get('next-admission-number')
  /*
   * Declared before :id, which would otherwise take this path as an id.
   *
   * The enrol permission, because it is only ever asked on the way to
   * enrolling. School-wide rather than by campus: admission numbers are
   * unique across the school, so the next free one is the school's.
   */
  @RequirePermission({ module: 'student_records', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'nextAdmissionNumber',
    summary: 'The admission number the next enrolment would take',
    description:
      'The school’s own pattern, continued: one past its highest number with the prefix ' +
      'of the latest, at the same width; ADM-<year>-0001 for a school with nobody on the ' +
      'roll yet. A suggestion, not a reservation.',
  })
  @ApiOkResponse({ type: NextAdmissionNumber })
  nextAdmissionNumber(@Req() request: Request): Promise<NextAdmissionNumber> {
    const { tenantId } = who(request);
    return this.admissions.nextAdmissionNumber(tenantId);
  }

  @Get(':id')
  /*
   * Reached by its campus, the rule the list applies: a registrar opens the
   * applications they could find there, and no others. Another campus's,
   * another school's and an id that names nothing get one 403.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'R',
    row: { kind: 'application', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getAdmission',
    summary: 'One application, its timeline and where it may go next',
    description:
      'allowedNext is read from the same transition table the trigger reads, so the ' +
      'screen greys the moves the database would refuse rather than offering a button ' +
      'that always errors.',
  })
  @ApiOkResponse({ type: ApplicantDetail })
  @ApiForbiddenResponse({
    description:
      'No read access to student records, or an application at a campus the caller does not ' +
      'work at. The same answer for another school’s and for an id that names nothing.',
  })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
  ): Promise<ApplicantDetail> {
    const { tenantId } = who(request);
    return this.admissions.get(tenantId, id);
  }

  @Post(':id/enrol')
  /*
   * The same write permission as a stage move, and for a stronger reason:
   * this is the press that puts a child on the roll.
   *
   * And the same placement check as admitting a child directly
   * (POST /v1/students): a section in the body has to be one the caller may
   * place a student in. With no section the place is the application's own
   * campus, which only the service can read, so it asks the same question
   * there - and first asks whether the application is at a campus the caller
   * works at, the rule the pipeline and the list already apply.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    placement: { from: 'body', sectionKey: 'sectionId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'enrolApplicant',
    summary: 'Turn an accepted application into a student',
    description:
      'The last step of admissions, and the one that was missing: 0013 requires an ' +
      'enrolled application to name the student it created, so no stage move on its own ' +
      'could ever reach `enrolled`. This creates the student and moves the application ' +
      'in one transaction - a student created without the application moving, or the ' +
      'reverse, is a state somebody has to reconcile by hand. The admission number is the ' +
      'school’s own; omitted, it is the next in the school’s own pattern, assigned inside ' +
      'this transaction.',
  })
  @ApiOkResponse({ type: ApplicantDetail })
  @ApiConflictResponse({
    description: 'Already enrolled, the admission number is taken, or the pipeline forbids it.',
  })
  @ApiUnprocessableEntityResponse({ description: 'That section is not at this campus.' })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or not a place the caller may put a student: a ' +
      'section outside their reach, an application at a campus they do not work at, or - ' +
      'with no section - a campus they do not reach as a whole. The same answer for an ' +
      'application or a section that names nothing, or another school’s. Nothing is written.',
  })
  enrol(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: EnrolApplicant,
    @Req() request: Request,
  ): Promise<ApplicantDetail> {
    const { tenantId, userId, name } = who(request);
    return this.admissions.enrol(tenantId, userId, id, name, body);
  }

  @Post(':id/stage')
  /*
   * Writing, not reading. Moving somebody from Offered to Enrolled is the
   * moment a child joins the school, and a school that lets its whole front
   * office read the pipeline may still want only a registrar to move it.
   *
   * And only an application at a campus the caller works at, as for reading
   * one: a move is refused before the database is asked whether it is legal,
   * so a 409 cannot describe an application out of reach.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'application', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'advanceAdmission',
    summary: 'Move an application to another stage',
    description:
      'The database decides whether the move is allowed - the pipeline is rows in a ' +
      'transition table, not a list in this service. A move the pipeline does not allow ' +
      'is a 409 and a move that needs a reason without one is a 422, because those are ' +
      'different things for a screen to do about.',
  })
  @ApiOkResponse({ type: ApplicantDetail })
  @ApiConflictResponse({ description: 'The pipeline does not allow that move.' })
  @ApiUnprocessableEntityResponse({ description: 'That move needs a reason.' })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or an application at a campus the caller does not ' +
      'work at. The same answer for another school’s and for an id that names nothing. ' +
      'Nothing is written.',
  })
  advance(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() move: StageMove,
    @Req() request: Request,
  ): Promise<ApplicantDetail> {
    const { tenantId, name } = who(request);
    return this.admissions.advance(tenantId, id, name, move);
  }

  @Post()
  /*
   * Writing, like the stage move above: entering an application is creating a
   * record of a child, and a school may well let its whole front office read
   * the pipeline while only a registrar adds to it.
   *
   * Filed where the caller works, the way a placement is checked before the
   * student exists: the campus in the body, and the class sought, each has to
   * be at a campus the caller works at. A campus or class out of reach, at
   * another school, or naming nothing is one 403 in one sentence.
   */
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: [
      { kind: 'branch', from: 'body', key: 'branchId' },
      { kind: 'class', from: 'body', key: 'seekingClassId' },
    ],
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createApplication',
    summary: 'An application entered by the office',
    description:
      'The counter’s door into the same table the public enquiry form writes to, and the same ' +
      'reference series. That form cannot serve a registrar: it is rate limited to five an ' +
      'hour by address, which is right against the open internet and stops the office on its ' +
      'fifth entry of the morning, and it is unauthenticated so nothing it writes can name ' +
      'who wrote it. This one is signed in, permission-gated and audited. The stage is limited ' +
      'to the first two — everything past that is a decision, and decisions are made through ' +
      'the stage endpoint where they are recorded.',
  })
  @ApiCreatedResponse({ type: ApplicantDetail })
  @ApiUnprocessableEntityResponse({
    description:
      'No such campus or class at this school - reached only by a support session, which ' +
      'the guard does not narrow.',
  })
  @ApiForbiddenResponse({
    description:
      'No write access to student records, or a campus or class the caller does not work at. ' +
      'The same answer for another school’s and for an id that names nothing. Nothing is ' +
      'written.',
  })
  create(@Body() body: CreateApplication, @Req() request: Request): Promise<ApplicantDetail> {
    const { tenantId, userId, name } = who(request);
    return this.admissions.create(tenantId, userId, name, body);
  }
}

/**
 * The one door open to anybody.
 *
 * Separate controller because it is a different thing: no token, no
 * session, reachable from the open internet, and the only endpoint in this
 * service where every field is hostile input. Keeping it beside the staff
 * routes would eventually get it a @RequirePermission by copy-paste, or
 * worse, get one of them a @Public.
 */
@ApiTags('admissions')
@Controller({ path: 'public/admissions', version: '1' })
@UseGuards(ThrottlerGuard)
export class PublicAdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Post('enquiry')
  @Public()
  /*
   * Rate limited by address, at the module's configured limit.
   *
   * The cost of being wrong in the strict direction is a family telephoning
   * the school, which they were going to do anyway. The cost of being wrong
   * in the other is a database full of invented children and a registrar
   * who cannot find the real ones.
   */
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'submitAdmissionEnquiry',
    summary: 'An admission enquiry from a school’s public website',
    description:
      'Unauthenticated and rate limited by address. It can only ever create an ' +
      'application at the first stage: there is no field here that chooses one, because ' +
      'a public form that could write "offered" would be a public form that admits ' +
      'children. An unknown school gets the same answer as a known one, so this cannot ' +
      'be used to enumerate which schools are on the platform.',
  })
  @ApiOkResponse({ type: EnquiryAccepted })
  @ApiTooManyRequestsResponse({ description: 'More than five enquiries in an hour.' })
  enquiry(@Body() intake: EnquiryIntake, @Req() request: Request): Promise<EnquiryAccepted> {
    return this.admissions.enquiry(intake, request.ip);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}

export type { Applicant };
