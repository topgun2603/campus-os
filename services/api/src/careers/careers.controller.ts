import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Patch,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { pipeline } from 'node:stream/promises';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { OtpRequestedDto } from '../auth/auth.dto';
import { Public } from '../auth/public.decorator';
import type { DeviceInfo } from '../auth/auth.service';
import { FirebaseVerifier } from '../auth/firebase';
import { PermissionService } from '../authz/permission.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import type { ObjectStream } from '../storage/storage.service';
import { CareersCandidateService, PHOTO_MAX_BYTES, RESUME_MAX_BYTES } from './careers-candidate.service';
import { CareersNetworkService } from './careers-network.service';
import { CareersOversightService } from './careers-oversight.service';
import { CareersSchoolService } from './careers-school.service';
import {
  ApplicantDto,
  ApplicantListDto,
  ApplicantQuery,
  ApplicationDto,
  ApplicationListDto,
  ApplyDto,
  BulkMoveDto,
  BulkMoveResultDto,
  CandidateDto,
  CareersCodeDto,
  CareersFirebaseSignInDto,
  CareersSignInDto,
  CareersSignInMethodsDto,
  CareersSignInResultDto,
  CareersStatsDto,
  CloseReportDto,
  IdParams,
  JobDto,
  JobPageDto,
  JobSearchQuery,
  MoveApplicationDto,
  PlatformPostingDto,
  PlatformPostingPageDto,
  PlatformPostingQuery,
  PlatformReportDto,
  PlatformReportPageDto,
  PlatformReportQuery,
  PostingDto,
  PostingListDto,
  PostingReportReceivedDto,
  PublishPostingDto,
  ReportPostingDto,
  SavePostingDto,
  SaveProfileDto,
  SaveSchoolProfileDto,
  SchoolDto,
  SchoolListDto,
  SchoolProfileDto,
  SlugParams,
  TakeDownPostingDto,
} from './careers.dto';

const device = (request: Request): DeviceInfo => ({
  userAgent: request.header('user-agent') ?? undefined,
  ip: request.ip ?? undefined,
});

function caller(): { tenantId: string; userId: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: context.userId };
}

/** The board: open to anybody, and read by the portal's own server on every page. */
@ApiTags('careers')
@Controller({ path: 'careers', version: '1' })
export class CareersBoardController {
  constructor(private readonly network: CareersNetworkService) {}

  @Get('jobs')
  @Public()
  @SkipThrottle()
  @ApiOperation({
    operationId: 'searchCareersJobs',
    summary: 'The job board: search, filters and facets',
    description: 'Only published, unexpired postings of schools holding the Careers product right now.',
  })
  @ApiOkResponse({ type: JobPageDto })
  jobs(@Query() query: JobSearchQuery): Promise<JobPageDto> {
    const { limit, ...filter } = query;
    return this.network.search(filter, limit ?? 20);
  }

  @Get('jobs/:slug')
  @Public()
  @SkipThrottle()
  @ApiOperation({ operationId: 'getCareersJob', summary: 'One open job' })
  @ApiOkResponse({ type: JobDto })
  @ApiNotFoundResponse({ description: 'No such job, or it is not on the board now.' })
  job(@Param() params: SlugParams): Promise<JobDto> {
    return this.network.job(params.slug);
  }

  @Get('schools')
  @Public()
  @SkipThrottle()
  @ApiOperation({ operationId: 'listCareersSchools', summary: 'The schools on the network, with how many jobs each has open' })
  @ApiOkResponse({ type: SchoolListDto })
  schools(): Promise<SchoolListDto> {
    return this.network.schools();
  }

  @Get('schools/:slug')
  @Public()
  @SkipThrottle()
  @ApiOperation({ operationId: 'getCareersSchool', summary: 'A school on the network and its open jobs' })
  @ApiOkResponse({ type: SchoolDto })
  @ApiNotFoundResponse({ description: 'No such school on the network.' })
  school(@Param() params: SlugParams): Promise<SchoolDto> {
    return this.network.school(params.slug);
  }

  @Get('stats')
  @Public()
  @SkipThrottle()
  @ApiOperation({ operationId: 'getCareersStats', summary: 'How big the board is, for the home page' })
  @ApiOkResponse({ type: CareersStatsDto })
  stats(): Promise<CareersStatsDto> {
    return this.network.stats();
  }
}

/**
 * A candidate's way in. Rate limited by address at the enquiry form's limit, as
 * every public route that writes is; the code is limited per number as well.
 */
@ApiTags('careers')
@Controller({ path: 'careers/auth', version: '1' })
@UseGuards(ThrottlerGuard)
export class CareersAuthController {
  constructor(
    private readonly candidates: CareersCandidateService,
    private readonly firebase: FirebaseVerifier,
  ) {}

  @Get('methods')
  @Public()
  @SkipThrottle()
  @ApiOperation({ operationId: 'getCareersSignInMethods', summary: 'Which ways in this server offers' })
  @ApiOkResponse({ type: CareersSignInMethodsDto })
  methods(): CareersSignInMethodsDto {
    const on = this.firebase.enabled();
    return { phone: true, google: on, password: on };
  }

  @Post('otp')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'requestCareersCode',
    summary: 'Send a sign-in code to a phone',
    description: 'Accepted whether or not the number already has an account.',
  })
  @ApiAcceptedResponse({ type: OtpRequestedDto })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address or for this number.' })
  requestCode(@Body() body: CareersCodeDto): Promise<OtpRequestedDto> {
    return this.candidates.requestCode(body.phone);
  }

  @Post('signin')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signInToCareers',
    summary: 'A phone code signs in, or makes the account the first time',
    description: 'The same account as the LMS: a person with one already is signed in to it.',
  })
  @ApiOkResponse({ type: CareersSignInResultDto })
  @ApiUnauthorizedResponse({ description: 'A wrong, expired or used code.' })
  @ApiUnprocessableEntityResponse({ description: 'adultConfirmed is not true.' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts from this address.' })
  signIn(@Body() body: CareersSignInDto, @Req() request: Request): Promise<CareersSignInResultDto> {
    return this.candidates.signIn(body, device(request));
  }

  @Post('signin/firebase')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiOperation({
    operationId: 'signInToCareersWithFirebase',
    summary: 'A Google account or an email link signs in, or makes the account the first time',
    description: 'Refusals carry a reason: firebase_off (503), firebase_token (401), disabled (403).',
  })
  @ApiOkResponse({ type: CareersSignInResultDto })
  @ApiUnauthorizedResponse({ description: 'A token that proves no verified email.' })
  @ApiForbiddenResponse({ description: 'This account has been closed.' })
  @ApiUnprocessableEntityResponse({ description: 'adultConfirmed is not true.' })
  @ApiServiceUnavailableResponse({ description: 'Firebase is not set up on this server. Use a phone code.' })
  signInWithFirebase(@Body() body: CareersFirebaseSignInDto, @Req() request: Request): Promise<CareersSignInResultDto> {
    return this.candidates.signInWithFirebase(body, device(request));
  }
}

/**
 * A candidate's own profile and applications. A school's token is refused
 * whatever its roles (OpenLearningGuard): the open tenant is the only way here.
 */
@ApiTags('careers')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'careers', version: '1' })
@UseGuards(OpenLearningGuard)
export class CareersCandidateController {
  constructor(private readonly candidates: CareersCandidateService) {}

  @RequireOpenCell({ module: 'open_careers', level: 'R' })
  @Get('me')
  @ApiOperation({ operationId: 'getCareersMe', summary: 'This candidate’s profile' })
  @ApiOkResponse({ type: CandidateDto })
  me(): Promise<CandidateDto> {
    return this.candidates.me(caller().userId);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Put('me/profile')
  @ApiOperation({ operationId: 'saveCareersProfile', summary: 'Save this candidate’s profile' })
  @ApiOkResponse({ type: CandidateDto })
  saveProfile(@Body() body: SaveProfileDto): Promise<CandidateDto> {
    return this.candidates.saveProfile(caller().userId, body);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Post('me/resume')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: RESUME_MAX_BYTES, files: 1, fields: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ operationId: 'uploadCareersResume', summary: 'A resume, PDF or Word, up to 5 MB' })
  @ApiOkResponse({ type: CandidateDto })
  @ApiUnsupportedMediaTypeResponse({ description: 'The bytes are not a PDF or Word document.' })
  @ApiUnprocessableEntityResponse({ description: 'No file, or a document with a macro or script in it.' })
  uploadResume(@UploadedFile() file: Express.Multer.File | undefined): Promise<CandidateDto> {
    return this.candidates.uploadResume(caller().userId, file);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Post('me/photo')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    operationId: 'uploadCareersPhoto',
    summary: 'A photo, JPEG, PNG or WebP, up to 8 MB',
    description: 'Stored as a 600 px square JPEG with no metadata. Every application this candidate has sent shows it.',
  })
  @ApiOkResponse({ type: CandidateDto })
  @ApiUnsupportedMediaTypeResponse({ description: 'The bytes are not a picture.' })
  @ApiUnprocessableEntityResponse({ description: 'No file.' })
  uploadPhoto(@UploadedFile() file: Express.Multer.File | undefined): Promise<CandidateDto> {
    return this.candidates.uploadPhoto(caller().userId, file);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Delete('me/photo')
  @ApiOperation({ operationId: 'removeCareersPhoto', summary: 'The photo goes, from the profile and from every application sent' })
  @ApiOkResponse({ type: CandidateDto })
  removePhoto(): Promise<CandidateDto> {
    return this.candidates.removePhoto(caller().userId);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'R' })
  @Get('me/photo')
  @ApiProduces('image/jpeg')
  @ApiOperation({ operationId: 'getCareersPhoto', summary: 'This candidate’s own photo' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No photo.' })
  async myPhoto(@Req() request: Request, @Res() response: Response): Promise<void> {
    await sendPhoto(request, response, await this.candidates.photo(caller().userId));
  }

  @RequireOpenCell({ module: 'open_careers', level: 'R' })
  @Get('me/applications')
  @ApiOperation({ operationId: 'listCareersApplications', summary: 'This candidate’s applications, newest first' })
  @ApiOkResponse({ type: ApplicationListDto })
  applications(): Promise<ApplicationListDto> {
    return this.candidates.applications(caller().userId);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Post('jobs/:slug/applications')
  @ApiOperation({
    operationId: 'applyToCareersJob',
    summary: 'Apply to an open job',
    description: 'The same idempotencyKey twice is one application. What is sent is copied onto the application; the school reads that, and never the profile.',
  })
  @ApiCreatedResponse({ type: ApplicationDto })
  @ApiNotFoundResponse({ description: 'That job is not open.' })
  @ApiConflictResponse({ description: 'Already applied (applicationId names it), or the job closed under the form.' })
  @ApiUnprocessableEntityResponse({ description: 'reason profile_incomplete: finish the profile first. Or an answer is missing or not one of its choices.' })
  apply(@Param() params: SlugParams, @Body() body: ApplyDto): Promise<ApplicationDto> {
    return this.candidates.apply(caller().userId, params.slug, body);
  }

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Post('me/applications/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ operationId: 'withdrawCareersApplication', summary: 'Withdraw an application still in progress' })
  @ApiOkResponse({ type: ApplicationDto })
  @ApiNotFoundResponse({ description: 'No such application of this candidate’s.' })
  @ApiConflictResponse({ description: 'Past the point of withdrawing.' })
  withdraw(@Param() params: IdParams): Promise<ApplicationDto> {
    return this.candidates.withdraw(caller().userId, params.id);
  }
}

/** Reports per address per window, the numbers a report of a course has. */
const REPORT_LIMIT = Number(process.env['CAREERS_REPORT_LIMIT'] ?? 10);
const REPORT_WINDOW_MS = Number(process.env['CAREERS_REPORT_WINDOW_MS'] ?? 3_600_000);

/**
 * A candidate reports a posting (S4-PLT-04). Limited per address like the reports
 * of a course and a short: one open report per posting does not stop one account
 * walking the board.
 */
@ApiTags('careers')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'careers', version: '1' })
@UseGuards(ThrottlerGuard, OpenLearningGuard)
export class CareersReportController {
  constructor(private readonly candidates: CareersCandidateService) {}

  @RequireOpenCell({ module: 'open_careers', level: 'W' })
  @Post('jobs/:slug/reports')
  @Throttle({ default: { limit: REPORT_LIMIT, ttl: REPORT_WINDOW_MS } })
  @ApiOperation({
    operationId: 'reportCareersJob',
    summary: 'Report a job to Realtime Schools',
    description: 'A job on the board or one this candidate applied to. One open report per person per job. The school is never told who, or that anybody did.',
  })
  @ApiCreatedResponse({ type: PostingReportReceivedDto })
  @ApiNotFoundResponse({ description: 'Not on the board, and this candidate did not apply to it.' })
  @ApiConflictResponse({ description: 'This person has an open report on that job already.' })
  @ApiTooManyRequestsResponse({ description: 'Too many reports from this address.' })
  report(@Param() params: SlugParams, @Body() body: ReportPostingDto): Promise<PostingReportReceivedDto> {
    return this.candidates.report(caller().userId, params.slug, body);
  }
}

const POSTING_ROW = { kind: 'careers_posting', from: 'params', key: 'id' } as const;
const APPLICATION_ROW = { kind: 'careers_application', from: 'params', key: 'id' } as const;

/**
 * A school's postings and applicants. The module is closed to a school that does
 * not hold the Careers product, and each row is walked back to its campus.
 */
@ApiTags('careers')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'careers', version: '1' })
export class CareersSchoolController {
  constructor(
    private readonly school: CareersSchoolService,
    private readonly permissions: PermissionService,
  ) {}

  @Get('postings')
  @RequirePermission({ module: 'careers', level: 'R' })
  @ApiOperation({ operationId: 'listCareersPostings', summary: 'This school’s postings, for the campuses the caller reaches' })
  @ApiOkResponse({ type: PostingListDto })
  listPostings(): Promise<PostingListDto> {
    const { tenantId, userId } = caller();
    return this.school.listPostings(tenantId, userId);
  }

  @Post('postings')
  @RequirePermission({ module: 'careers', level: 'W', row: { kind: 'branch', from: 'body', key: 'branchId' } })
  @ApiOperation({ operationId: 'draftCareersPosting', summary: 'Draft a posting at a campus' })
  @ApiCreatedResponse({ type: PostingDto })
  createPosting(@Body() body: SavePostingDto): Promise<PostingDto> {
    const { tenantId, userId } = caller();
    return this.school.createPosting(tenantId, userId, body);
  }

  @Get('postings/:id')
  @RequirePermission({ module: 'careers', level: 'R', row: POSTING_ROW })
  @ApiOperation({ operationId: 'getCareersPosting', summary: 'One posting of this school’s' })
  @ApiOkResponse({ type: PostingDto })
  getPosting(@Param() params: IdParams): Promise<PostingDto> {
    return this.school.getPosting(params.id);
  }

  @Put('postings/:id')
  @RequirePermission({ module: 'careers', level: 'W', row: POSTING_ROW })
  @ApiOperation({ operationId: 'updateCareersPosting', summary: 'Change a posting that is not closed' })
  @ApiOkResponse({ type: PostingDto })
  @ApiConflictResponse({ description: 'It is closed, the campus would change, or Realtime Schools took it down (reason taken_down).' })
  updatePosting(@Param() params: IdParams, @Body() body: SavePostingDto): Promise<PostingDto> {
    return this.school.updatePosting(params.id, body);
  }

  @Post('postings/:id/publish')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'careers', level: 'W', row: POSTING_ROW })
  @ApiOperation({
    operationId: 'publishCareersPosting',
    summary: 'Publish a draft, or reopen a closed posting',
    description:
      'It reaches the board while the school holds the Careers product. A posting whose closing date has passed is reopened with a new one in closesAt.',
  })
  @ApiOkResponse({ type: PostingDto })
  @ApiUnprocessableEntityResponse({ description: 'The new closing date is not in the future.' })
  @ApiConflictResponse({ description: 'Its closing date has passed and no new one was given (reason closing_date_passed), or Realtime Schools took it down (reason taken_down).' })
  publishPosting(@Param() params: IdParams, @Body() body: PublishPostingDto): Promise<PostingDto> {
    return this.school.publishPosting(params.id, body.closesAt);
  }

  @Post('postings/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'careers', level: 'W', row: POSTING_ROW })
  @ApiOperation({ operationId: 'closeCareersPosting', summary: 'Close a posting: it leaves the board and takes no more applications' })
  @ApiOkResponse({ type: PostingDto })
  @ApiConflictResponse({ description: 'Realtime Schools took it down (reason taken_down).' })
  closePosting(@Param() params: IdParams): Promise<PostingDto> {
    return this.school.closePosting(params.id);
  }

  @Get('postings/:id/applications')
  @RequirePermission({ module: 'careers', level: 'R', row: POSTING_ROW })
  @ApiOperation({
    operationId: 'listCareersApplicants',
    summary: 'Who applied to a posting, narrowed and ranked',
    description: 'Each applicant carries how well they fit the posting. Every facet is counted with all the other filters applied but its own. There is no filter on gender or age.',
  })
  @ApiOkResponse({ type: ApplicantListDto })
  listApplicants(@Param() params: IdParams, @Query() query: ApplicantQuery): Promise<ApplicantListDto> {
    return this.school.listApplicants(params.id, query);
  }

  @Post('postings/:id/applications/move')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'careers', level: 'W', row: POSTING_ROW })
  @ApiOperation({
    operationId: 'moveCareersApplicants',
    summary: 'Move several applicants of a posting to the same place',
    description: 'All or none of the ids must be this posting’s. One the database refuses (hired, withdrawn) is skipped with its reason; the others move.',
  })
  @ApiOkResponse({ type: BulkMoveResultDto })
  @ApiNotFoundResponse({ description: 'Not every id is an application to this posting. Nothing moved.' })
  @ApiUnprocessableEntityResponse({ description: 'An interview needs a date and time.' })
  moveApplicants(@Param() params: IdParams, @Body() body: BulkMoveDto): Promise<BulkMoveResultDto> {
    return this.school.moveApplicants(params.id, body);
  }

  @Get('postings/:id/applications.csv')
  @RequirePermission({ module: 'careers', level: 'W', row: POSTING_ROW })
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'exportCareersApplicants',
    summary: 'The applicants of a posting as a spreadsheet, with the same filters',
    description: 'Personal data leaves the system, so it needs W and is recorded. Gender and date of birth are not in it.',
  })
  @ApiOkResponse({ description: 'The file.' })
  async exportApplicants(@Param() params: IdParams, @Query() query: ApplicantQuery, @Res() response: Response): Promise<void> {
    const { slug, csv } = await this.school.exportApplicants(params.id, query);
    response.setHeader('content-type', 'text/csv; charset=utf-8');
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('content-disposition', `attachment; filename="applicants-${slug.replace(/[^a-z0-9-]/g, '_')}.csv"`);
    response.send(csv);
  }

  @Get('applications/:id')
  @RequirePermission({ module: 'careers', level: 'R', row: APPLICATION_ROW })
  @ApiOperation({
    operationId: 'getCareersApplicant',
    summary: 'One applicant',
    description: 'Opened by somebody who can act on it, a submitted application becomes viewed, and the candidate sees that.',
  })
  @ApiOkResponse({ type: ApplicantDto })
  async getApplicant(@Param() params: IdParams): Promise<ApplicantDto> {
    const { tenantId, userId } = caller();
    const canWrite = await this.permissions.isAllowed({ tenantId, userId, module: 'careers', level: 'W' });
    return this.school.getApplicant(params.id, { canWrite });
  }

  @Patch('applications/:id')
  @RequirePermission({ module: 'careers', level: 'W', row: APPLICATION_ROW })
  @ApiOperation({
    operationId: 'moveCareersApplicant',
    summary: 'Move an applicant: shortlisted, interview, offered, hired or not selected',
    description: 'The note goes on the candidate’s timeline. Only the candidate withdraws.',
  })
  @ApiOkResponse({ type: ApplicantDto })
  @ApiConflictResponse({ description: 'Hired or withdrawn: it does not move.' })
  moveApplicant(@Param() params: IdParams, @Body() body: MoveApplicationDto): Promise<ApplicantDto> {
    return this.school.moveApplicant(params.id, body);
  }

  @Get('applications/:id/resume')
  @RequirePermission({ module: 'careers', level: 'R', row: APPLICATION_ROW })
  @ApiProduces('application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  @ApiOperation({ operationId: 'getCareersApplicantResume', summary: 'The resume that went with an application. Each download is recorded.' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No resume came with it, or no such application.' })
  async resume(@Param() params: IdParams, @Res() response: Response): Promise<void> {
    const { fileName, contentType, object } = await this.school.openResume(params.id);
    response.setHeader('content-type', contentType);
    response.setHeader('content-length', String(object.size));
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('content-security-policy', "default-src 'none'; sandbox");
    response.setHeader(
      'content-disposition',
      `attachment; filename="${fileName.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    object.body.on('error', () => response.destroy());
    object.body.pipe(response);
  }

  @Get('applications/:id/photo')
  @RequirePermission({ module: 'careers', level: 'R', row: APPLICATION_ROW })
  @ApiProduces('image/jpeg')
  @ApiOperation({ operationId: 'getCareersApplicantPhoto', summary: 'The photo that went with an application' })
  @ApiOkResponse({ description: 'The bytes.' })
  @ApiNotFoundResponse({ description: 'No photo came with it, or no such application.' })
  async photo(@Param() params: IdParams, @Req() request: Request, @Res() response: Response): Promise<void> {
    await sendPhoto(request, response, await this.school.openPhoto(params.id));
  }

  @Get('school-profile')
  @RequirePermission({ module: 'careers', level: 'R' })
  @ApiOperation({ operationId: 'getCareersSchoolProfile', summary: 'What this school says about itself on the network' })
  @ApiOkResponse({ type: SchoolProfileDto })
  getProfile(): Promise<SchoolProfileDto> {
    return this.school.getProfile(caller().tenantId);
  }

  @Put('school-profile')
  @RequirePermission({ module: 'careers', level: 'W' })
  @ApiOperation({ operationId: 'saveCareersSchoolProfile', summary: 'Change what this school says about itself. It is public.' })
  @ApiOkResponse({ type: SchoolProfileDto })
  saveProfile(@Body() body: SaveSchoolProfileDto): Promise<SchoolProfileDto> {
    return this.school.saveProfile(caller().tenantId, body);
  }
}

/**
 * Our side of the network (S4-PLT-04), on the careers_moderation cell (S4-API-54): every live
 * posting across schools, taking one down, and candidates' reports. A school's
 * token and a candidate's are refused by the guard, and the definers underneath
 * answer only a platform session.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/careers', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class CareersOversightController {
  constructor(private readonly oversight: CareersOversightService) {}

  @Get('postings')
  @RequirePlatformPermission({ module: 'careers_moderation', level: 'R' })
  @ApiOperation({ operationId: 'listPlatformCareersPostings', summary: 'Postings across schools, with school and applicant count, newest first' })
  @ApiOkResponse({ type: PlatformPostingPageDto })
  @ApiForbiddenResponse({ description: 'No R on careers_moderation in the platform tenant.' })
  postings(@Query() query: PlatformPostingQuery): Promise<PlatformPostingPageDto> {
    return this.oversight.postings(query);
  }

  @Post('postings/:id/take-down')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'careers_moderation', level: 'A' })
  @ApiOperation({
    operationId: 'takeDownCareersPosting',
    summary: 'Take a posting down, for good',
    description:
      'It leaves the board and takes no more applications; the school cannot edit or republish it, and keeps its applicants. ' +
      'Recorded in the school’s audit trail and ours, the school is told on a banner, and open reports on it close as actioned. There is no reinstating.',
  })
  @ApiOkResponse({ type: PlatformPostingDto })
  @ApiForbiddenResponse({ description: 'No A on careers_moderation in the platform tenant.' })
  @ApiNotFoundResponse({ description: 'No such posting, or a draft, which is the school’s until it publishes.' })
  @ApiConflictResponse({ description: 'Taken down already.' })
  takeDown(@Param() params: IdParams, @Body() body: TakeDownPostingDto): Promise<PlatformPostingDto> {
    return this.oversight.takeDown(params.id, body.reason);
  }

  @Get('reports')
  @RequirePlatformPermission({ module: 'careers_moderation', level: 'R' })
  @ApiOperation({
    operationId: 'listPlatformCareersReports',
    summary: 'Candidates’ reports with the posting and reasons: open ones oldest first',
    description: 'Who filed a report is not returned to anybody.',
  })
  @ApiOkResponse({ type: PlatformReportPageDto })
  @ApiForbiddenResponse({ description: 'No R on careers_moderation in the platform tenant.' })
  reports(@Query() query: PlatformReportQuery): Promise<PlatformReportPageDto> {
    return this.oversight.reports(query);
  }

  @Post('reports/:id/close')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: 'careers_moderation', level: 'A' })
  @ApiOperation({
    operationId: 'closePlatformCareersReport',
    summary: 'Close a report: dismissed, or actioned when its posting has been taken down',
    description: 'Taking a posting down closes its open reports by itself; this is for one dismissed, or filed after the take-down.',
  })
  @ApiOkResponse({ type: PlatformReportDto })
  @ApiForbiddenResponse({ description: 'No A on careers_moderation in the platform tenant.' })
  @ApiNotFoundResponse({ description: 'No such report.' })
  @ApiConflictResponse({ description: 'Closed already, or actioned while the posting is still up.' })
  closeReport(@Param() params: IdParams, @Body() body: CloseReportDto): Promise<PlatformReportDto> {
    return this.oversight.closeReport(params.id, body.outcome, body.note);
  }
}

/**
 * A photo to a browser. Private, as a student's: a face is personal data and a
 * shared cache must not hold it. A photo is never rewritten in place, a new one
 * is a new key, so the store's etag changes exactly when the face does.
 */
async function sendPhoto(request: Request, response: Response, photo: ObjectStream): Promise<void> {
  response.setHeader('content-type', photo.contentType);
  response.setHeader('content-length', String(photo.size));
  response.setHeader('cache-control', 'private, max-age=300');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('etag', photo.etag);
  if (request.fresh) {
    photo.body.destroy();
    response.status(304).end();
    return;
  }
  try {
    await pipeline(photo.body, response);
  } catch {
    // The client went away mid-photo; there is nobody left to answer.
  }
}
