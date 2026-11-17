import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiUnprocessableEntityResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { AcademicService } from './academic.service';
import {
  AcademicQuery,
  AcademicYearView,
  AmendClass,
  AmendSection,
  ClassTeacherOptions,
  AmendSubject,
  AmendTerm,
  BulkSections,
  BulkSectionsResult,
  CreateClass,
  CopyYear,
  CreateSection,
  CreateSubject,
  CreateTerm,
  ReorderClasses,
  ReorderTerms,
  SetSubjectClasses,
} from './academic.dto';

/**
 * The academic structure: classes, sections, subjects and terms.
 *
 * Reading needs student_records:R, which is everybody who works here - a form
 * that cannot name the classes is a form nobody can fill in, and the shape of
 * the school is not a secret from the people running it.
 *
 * Writing needs roles_audit:W, which is the principal. The same grant the
 * lookup lists use, and for the same reason: renaming a class or retiring a
 * section changes what the whole school may choose from, which is
 * administration rather than data entry. Deliberately a level somebody in the
 * default matrix actually holds - a write behind a grant nobody has is an
 * endpoint that cannot be called, which this codebase has already shipped once.
 *
 * Every write returns the whole year's view rather than the row it changed. The
 * screen draws classes, sections and subjects together, and a response holding
 * one new section would leave it to merge state by hand - which is where the
 * counts and the year go quietly wrong.
 */
@ApiTags('academic')
@Controller({ path: 'academic', version: '1' })
export class AcademicController {
  constructor(private readonly academic: AcademicService) {}

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getAcademicYear',
    summary: 'Classes, sections and subjects for one academic year',
    description:
      'Not the same listing as GET /classes, which answers "which classes hold a child I may ' +
      'see" and is what a filter chip is made of. This is the structure itself: a class with ' +
      'nobody in it is returned, because a class created a moment ago is empty by definition.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiForbiddenResponse({ description: 'No read access to student records.' })
  view(@Query() query: AcademicQuery, @Req() request: Request): Promise<AcademicYearView> {
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    return this.academic.view(this.tenant(), query, claims?.sub);
  }

  // ------------------------------------------------------------------ years

  @Post('years/copy')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'copyAcademicYear',
    summary: 'Start a year from another year’s setup',
    description:
      'Copies the classes, their sections (room and seats), the subjects with each class’s ' +
      'periods a week and each section’s own subjects, and the terms by name, into a year ' +
      'earlier or later. Not copied: term dates, class teachers and children. All or nothing.',
  })
  @ApiCreatedResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The year already has classes at a campus being copied.' })
  @ApiUnprocessableEntityResponse({ description: 'Not a year, the same year, or nothing to copy.' })
  copyYear(@Body() body: CopyYear): Promise<AcademicYearView> {
    return this.academic.copyYear(this.tenant(), body);
  }

  // ---------------------------------------------------------------- classes

  @Post('classes')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createClass',
    summary: 'Add a class to a year',
    description:
      'A class is a class in a year: the same grade next July is a different set of children, ' +
      'so this never edits last year’s row.',
  })
  @ApiCreatedResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'That campus already has a class of that name in that year.' })
  createClass(@Body() body: CreateClass): Promise<AcademicYearView> {
    return this.academic.createClass(this.tenant(), body);
  }

  @Patch('classes/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'amendClass',
    summary: 'Rename, reorder or retire a class',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiNotFoundResponse({ description: 'No such class.' })
  amendClass(@Param('id') id: string, @Body() body: AmendClass): Promise<AcademicYearView> {
    return this.academic.amendClass(this.tenant(), id, body);
  }

  @Put('classes/order')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reorderClasses',
    summary: 'Put the classes of one year and campus in order',
    description:
      'The whole set in one request, because dragging one class shifts every class between ' +
      'where it was and where it landed. Ordinals are assigned from the array’s own order. ' +
      'The set must be complete for that year and campus: a partial list leaves the classes ' +
      'it omits holding ordinals from the old scheme, which is a list that looks sorted and ' +
      'is not.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The order is incomplete, or names a class twice.' })
  reorderClasses(@Body() body: ReorderClasses): Promise<AcademicYearView> {
    return this.academic.reorderClasses(this.tenant(), body.ids);
  }

  @Delete('classes/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteClass',
    summary: 'Remove a class nothing hangs off',
    description:
      'Refuses while the class has sections, rather than cascading. Retiring is how a class ' +
      'leaves the pickers and keeps its history; this is for a row typed by mistake.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The class still has sections.' })
  deleteClass(@Param('id') id: string): Promise<AcademicYearView> {
    return this.academic.deleteClass(this.tenant(), id);
  }

  // --------------------------------------------------------------- sections

  @Post('classes/:id/sections')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'createSection', summary: 'Add a section to a class' })
  @ApiCreatedResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'That class already has a section of that name.' })
  createSection(
    @Param('id') id: string,
    @Body() body: CreateSection,
  ): Promise<AcademicYearView> {
    return this.academic.createSection(this.tenant(), id, body);
  }

  @Post('sections/bulk')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createSectionsForAllClasses',
    summary: 'Add a section to every class of the current year at once',
    description:
      'A class that already has a section of that name is skipped, so it is safe to repeat. ' +
      'Each section made is audited in the same transaction.',
  })
  @ApiCreatedResponse({ type: BulkSectionsResult })
  createSectionsForAll(@Body() body: BulkSections): Promise<BulkSectionsResult> {
    return this.academic.createSectionsForAll(body);
  }

  @Get('sections/:id/class-teacher-options')
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listClassTeacherOptions',
    summary: 'Who may be made this section’s class teacher',
    description:
      'Active staff of the section’s campus who can sign in, teaching staff first, plus the current class ' +
      'teacher if they have no staff record. Each says whether they hold the class teacher role at this ' +
      'campus and which other sections of the year they already lead. classTeacherRoleId is the role to ' +
      'grant, through POST /v1/people/{userId}/grants, to somebody who lacks it.',
  })
  @ApiOkResponse({ type: ClassTeacherOptions })
  @ApiNotFoundResponse({ description: 'No such section.' })
  classTeacherOptions(@Param('id', ParseUUIDPipe) id: string): Promise<ClassTeacherOptions> {
    return this.academic.classTeacherOptions(this.tenant(), id);
  }

  @Patch('sections/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'amendSection',
    summary: 'Rename a section, or change its room, capacity, teacher or standing',
    description:
      'A field left out is left alone. classTeacherId sent as null clears it, which is not the ' +
      'same request as leaving it out — a teacher leaving must be able to be unassigned.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiNotFoundResponse({ description: 'No such section.' })
  amendSection(@Param('id') id: string, @Body() body: AmendSection): Promise<AcademicYearView> {
    return this.academic.amendSection(this.tenant(), id, body);
  }

  @Delete('sections/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteSection',
    summary: 'Remove a section nobody sits in',
    description:
      'Refuses while any student record points at it, including a leaver’s — their record ' +
      'keeps the section they left.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The section still holds student records.' })
  deleteSection(@Param('id') id: string): Promise<AcademicYearView> {
    return this.academic.deleteSection(this.tenant(), id);
  }

  // --------------------------------------------------------------- subjects

  @Post('subjects')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createSubject',
    summary: 'Add a subject to a year',
    description: 'The code is stored upper case, because it is printed and MATH is not Math.',
  })
  @ApiCreatedResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'That campus already has a subject with that code that year.' })
  createSubject(@Body() body: CreateSubject): Promise<AcademicYearView> {
    return this.academic.createSubject(this.tenant(), body);
  }

  @Patch('subjects/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'amendSubject', summary: 'Rename, recode, reorder or retire a subject' })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiNotFoundResponse({ description: 'No such subject.' })
  amendSubject(@Param('id') id: string, @Body() body: AmendSubject): Promise<AcademicYearView> {
    return this.academic.amendSubject(this.tenant(), id, body);
  }

  @Delete('subjects/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteSubject',
    summary: 'Remove a subject no class takes',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The subject is still taught to at least one class.' })
  deleteSubject(@Param('id') id: string): Promise<AcademicYearView> {
    return this.academic.deleteSubject(this.tenant(), id);
  }

  @Put('subjects/:id/classes')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setSubjectClasses',
    summary: 'Say which classes take a subject',
    description:
      'The whole set in one request, because the screen edits it as one set of ticks. Classes ' +
      'must be in the same academic year as the subject.',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'Those classes are not all in the subject’s year.' })
  setSubjectClasses(
    @Param('id') id: string,
    @Body() body: SetSubjectClasses,
  ): Promise<AcademicYearView> {
    return this.academic.setSubjectClasses(this.tenant(), id, body.classIds);
  }

  // ------------------------------------------------------------------ terms

  @Post('terms')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createTerm',
    summary: 'Add a term to a campus’s year',
    description:
      'Placed after the last term. Dates are optional and come as a pair, inside the academic ' +
      'year (April to March), and never overlapping another term of the campus’s year.',
  })
  @ApiCreatedResponse({ type: AcademicYearView })
  @ApiConflictResponse({
    description: 'A term of that name exists, or the dates are half given, outside the year or overlap.',
  })
  createTerm(@Body() body: CreateTerm): Promise<AcademicYearView> {
    return this.academic.createTerm(this.tenant(), body);
  }

  @Put('terms/order')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reorderTerms',
    summary: 'Put the terms of one year and campus in order',
  })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiConflictResponse({ description: 'The order misses a term, repeats one or mixes campuses or years.' })
  reorderTerms(@Body() body: ReorderTerms): Promise<AcademicYearView> {
    return this.academic.reorderTerms(this.tenant(), body.ids);
  }

  @Patch('terms/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'amendTerm', summary: 'Rename a term, or set or clear its dates' })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiNotFoundResponse({ description: 'No such term.' })
  @ApiConflictResponse({ description: 'The name is taken, or the dates are half given, outside the year or overlap.' })
  amendTerm(@Param('id') id: string, @Body() body: AmendTerm): Promise<AcademicYearView> {
    return this.academic.amendTerm(this.tenant(), id, body);
  }

  @Delete('terms/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'deleteTerm', summary: 'Remove a term nothing names' })
  @ApiOkResponse({ type: AcademicYearView })
  @ApiNotFoundResponse({ description: 'No such term.' })
  @ApiConflictResponse({ description: 'A kit names the term.' })
  deleteTerm(@Param('id') id: string): Promise<AcademicYearView> {
    return this.academic.deleteTerm(this.tenant(), id);
  }

  private tenant(): string {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    return context.tenantId;
  }
}
