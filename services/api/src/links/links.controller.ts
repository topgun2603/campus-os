import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import type { DeviceInfo } from '../auth/auth.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { OpenLearningGuard, RequireOpenCell } from '../open/open.guard';
import { LinksService } from './links.service';
import {
  FamilyLinkDto,
  IssueLinkCodeDto,
  LinkCodeIssuedDto,
  LinkToSchoolDto,
  SchoolLinkDto,
  StudentLinkParams,
  UnlinkDto,
} from './links.dto';

const device = (request: Request): DeviceInfo => ({
  userAgent: request.header('user-agent') ?? undefined,
  ip: request.ip ?? undefined,
});

function userId(): string {
  const id = currentContext()?.userId;
  if (!id) throw new UnauthorizedException('Sign-in required.');
  return id;
}

/**
 * The school's side: issue a code for a student, see who is linked, end a link.
 *
 * Write on student_records for all three, and the student in reach. Listing
 * is write as well as the others: it names the adults who can see a child,
 * which is the guardians screen's business and not every reader's.
 */
@ApiTags('family links')
@Controller({ path: 'students', version: '1' })
export class SchoolLinksController {
  constructor(private readonly links: LinksService) {}

  @Post(':id/link-codes')
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'issueFamilyLinkCode',
    summary: 'Issue a one-time code a parent uses to link to this student',
    description:
      'The code is returned once and stored only as a hash. It works for this student, ' +
      'once, until it expires (72 hours by default, a week at most), and - when forPhone ' +
      'is given - only for a family signed up with that number.',
  })
  @ApiCreatedResponse({ type: LinkCodeIssuedDto })
  @ApiForbiddenResponse({ description: 'No write on student records, or the student is out of reach.' })
  issue(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IssueLinkCodeDto,
  ): Promise<LinkCodeIssuedDto> {
    return this.links.issueCode(userId(), id, body);
  }

  @Get(':id/family-links')
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listStudentFamilyLinks', summary: 'Families linked to this student' })
  @ApiOkResponse({ type: [FamilyLinkDto] })
  list(@Param('id', ParseUUIDPipe) id: string): Promise<FamilyLinkDto[]> {
    return this.links.studentLinks(id);
  }

  @Post(':id/family-links/:linkId/unlink')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission({
    module: 'student_records',
    level: 'W',
    row: { kind: 'student', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'unlinkStudentFamily',
    summary: 'End a family’s link to this student',
    description:
      'Removes what the link added - the guardianship and the parent grant - and takes ' +
      'effect on the parent’s next request. Guardians the school registered itself stay.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No live link with that id for this student.' })
  unlink(@Param() params: StudentLinkParams, @Body() body: UnlinkDto): Promise<void> {
    return this.links.unlinkBySchool(params.id, params.linkId, body.reason);
  }
}

/**
 * The family's side, signed into open learning.
 *
 * Linking is throttled by address as well as by the family's own count of
 * wrong codes, so neither a botnet of accounts nor one account on many
 * addresses gets far. Listing and ending links are not throttled: a family
 * that cannot see or end its own links is worse than any flood of them.
 */
@ApiTags('family links')
@Controller({ path: 'open/links', version: '1' })
@UseGuards(OpenLearningGuard, ThrottlerGuard)
export class FamilyLinksController {
  constructor(private readonly links: LinksService) {}

  @RequireOpenCell({ module: 'open_family', level: 'R' })
  @Get()
  @SkipThrottle()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'listOpenSchoolLinks', summary: 'Schools this family is linked to' })
  @ApiOkResponse({ type: [SchoolLinkDto] })
  list(): Promise<SchoolLinkDto[]> {
    return this.links.familyLinks(userId());
  }

  @RequireOpenCell({ module: 'open_family', level: 'W' })
  @Post()
  @Throttle({ default: { limit: ENQUIRY_LIMIT, ttl: ENQUIRY_WINDOW_MS } })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'linkOpenFamilyToSchool',
    summary: 'Link to a child’s school with the code it issued',
    description:
      'Consent to the current school_link text is required. On success the parent is a ' +
      'guardian of the child at the school, and signs in there with the same phone to see ' +
      'them. Every way a code can be wrong - unknown, used, expired, another school’s, for ' +
      'another number - is the same 400, and five in a quarter hour is a 429.',
  })
  @ApiCreatedResponse({ type: SchoolLinkDto })
  @ApiBadRequestResponse({ description: 'That code is not valid.' })
  @ApiConflictResponse({ description: 'Consent was to a text version that is not current.' })
  @ApiTooManyRequestsResponse({ description: 'Too many wrong codes, or too many attempts from this address.' })
  link(@Body() body: LinkToSchoolDto, @Req() request: Request): Promise<SchoolLinkDto> {
    return this.links.link(userId(), body, device(request));
  }

  @RequireOpenCell({ module: 'open_family', level: 'W' })
  @Post(':id/unlink')
  @SkipThrottle()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'unlinkOpenSchool',
    summary: 'End this family’s link to a school',
    description: 'The school’s data stops being reachable on the next request.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such link in this family.' })
  unlink(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UnlinkDto,
    @Req() request: Request,
  ): Promise<void> {
    return this.links.unlinkByFamily(userId(), id, body.reason, device(request));
  }
}
