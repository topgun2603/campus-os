import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { FeesService } from './fees.service';
import { FeeSchemesService } from './fees.extra';
import {
  ActivateStructures,
  AmendFeeStructure,
  ConcessionScheme,
  CreateFeeHead,
  DuplicateStructure,
  UpsertScheme,
  CreateFeeStructure,
  FeeHead,
  FeeStructure,
  FeeStructureDecision,
  FeeStructureDetail,
  FeeStructureQuery,
  PriceableClass,
  PupilStructures,
  PupilStructuresQuery,
  SetLines,
  StructuresActivated,
} from './fees.dto';

/**
 * What a school decided to charge.
 *
 * Behind `fee_structure`, deliberately not `invoicing_payments`. Those
 * are two questions asked by two people: an accounts clerk chases what
 * is owed, and deciding that Class 6 pays ₹48,000 in three instalments
 * is a decision a head or a trustee makes once a year. A school that
 * gives its clerk the first and not the second is the ordinary case,
 * and the permission matrix already has both modules.
 */
@ApiTags('fees')
@Controller({ path: 'fees', version: '1' })
export class FeesController {
  constructor(
    private readonly fees: FeesService,
    private readonly schemes: FeeSchemesService,
  ) {}

  @Get('heads')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listFeeHeads',
    summary: 'What a fee slip may be made of',
    description:
      'In the school’s own display order, because a slip reads Tuition, then transport, ' +
      'then the examination fee, and alphabetical would put Admission first every year. ' +
      '`inUse` says whether any structure charges it: renaming a head nothing uses is ' +
      'free, and renaming one half the school is billed under is a decision.',
  })
  @ApiOkResponse({ type: [FeeHead] })
  heads(): Promise<FeeHead[]> {
    return this.fees.heads();
  }

  @Get('classes')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPriceableClasses',
    summary: 'The classes a structure can be written for',
    description:
      'Not `GET /v1/classes`, which answers which classes hold a child the caller may ' +
      'read and is behind `student_records` for that reason. A bursar may read no child ' +
      'at all and still has to price Grade 6. `priced` says a structure already names ' +
      'the class, so a picker can stop offering what would only come back a 409.',
  })
  @ApiOkResponse({ type: [PriceableClass] })
  classes(): Promise<PriceableClass[]> {
    return this.fees.classes();
  }

  @Post('heads')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addFeeHead',
    summary: 'Add a head',
    description:
      'The key is the school’s own and is what a report joins on across years, so it is ' +
      'lower case, stable, and never reused for something else.',
  })
  @ApiCreatedResponse({ type: [FeeHead] })
  @ApiConflictResponse({ description: 'That key is taken.' })
  addHead(@Body() body: CreateFeeHead): Promise<FeeHead[]> {
    return this.fees.addHead(body);
  }

  @Get('structures')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listFeeStructures',
    summary: 'What each class is charged',
    description:
      'A structure with no class is the campus default, which a class can then ' +
      'override - so the ones with no class name are listed first.',
  })
  @ApiOkResponse({ type: [FeeStructure] })
  list(@Query() query: FeeStructureQuery): Promise<FeeStructure[]> {
    return this.fees.list(query);
  }

  @Get('structures/:id')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getFeeStructure',
    summary: 'One structure, with every amount on it',
  })
  @ApiOkResponse({ type: FeeStructureDetail })
  @ApiNotFoundResponse({ description: 'No such fee structure.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<FeeStructureDetail> {
    return this.fees.get(id);
  }

  @Post('structures')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createFeeStructure',
    summary: 'Start a structure for a class and a year',
    description: 'Always as a draft. Nothing can be billed from it until somebody activates it.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'That campus already has one of this name for the year.' })
  create(@Body() body: CreateFeeStructure): Promise<FeeStructureDetail> {
    return this.fees.create(body);
  }

  @Post('structures/:id/lines')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setFeeStructureLines',
    summary: 'Set every amount on a structure',
    description:
      'The whole grid, not one cell. A fee structure is edited as a table - instalments ' +
      'down, heads across - and sending all of it is what makes "I removed a row" ' +
      'expressible. Only a draft may be priced.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'The structure is active or archived, so it is closed.' })
  @ApiUnprocessableEntityResponse({ description: 'An instalment number the structure does not have.' })
  setLines(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetLines,
  ): Promise<FeeStructureDetail> {
    return this.fees.setLines(id, body);
  }

  @Post('structures/activate')
  @HttpCode(200)
  @RequirePermission({ module: 'fee_structure', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'activateFeeStructures',
    summary: 'Put several drafts in force at once',
    description:
      'The same approval as activating one, for a school that has just priced every ' +
      'class. Each structure is checked and audited on its own; drafts that cannot go ' +
      '(nothing priced, not a draft, not found) are listed in `skipped` and the rest go ' +
      'anyway. Refused with 422 when none can.',
  })
  @ApiOkResponse({ type: StructuresActivated })
  @ApiUnprocessableEntityResponse({ description: 'None of them could be put in force.' })
  activateMany(@Body() body: ActivateStructures): Promise<StructuresActivated> {
    return this.fees.activateMany(body);
  }

  @Post('structures/:id/status')
  @RequirePermission({ module: 'fee_structure', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'decideFeeStructure',
    summary: 'Activate, archive, or reopen a structure',
    description:
      'Approve rather than write: activating is what makes a structure billable to every ' +
      'family in a class, which is the decision a head makes rather than the person who ' +
      'typed the amounts. An empty structure cannot be activated - it would bill nothing ' +
      'and mark everybody paid.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiUnprocessableEntityResponse({ description: 'Nothing on it to bill, or nothing to archive.' })
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: FeeStructureDecision,
  ): Promise<FeeStructureDetail> {
    return this.fees.decide(id, decision);
  }

  @Patch('structures/:id')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'amendFeeStructure',
    summary: 'Correct a draft’s name, audience or sections',
    description:
      'Only a draft. Sections narrow its class (a stream, e.g. Std 11 Biology); sent, they replace the ' +
      'old ones, and empty means the whole class. audience new_admissions bills only pupils admitted in ' +
      'its academic year - the admission fee (S4-API-102).',
  })
  @ApiOkResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'It is in force or archived; or the name is taken.' })
  @ApiUnprocessableEntityResponse({ description: 'A section of another class, or sections on a campus default.' })
  amend(@Param('id', ParseUUIDPipe) id: string, @Body() body: AmendFeeStructure): Promise<FeeStructureDetail> {
    return this.fees.amend(id, body);
  }

  @Get('students/:studentId/structures')
  @RequirePermission({
    module: 'fee_structure',
    level: 'R',
    row: { kind: 'student', from: 'params', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'pupilFeeStructures',
    summary: 'Which structures one pupil is billed from in a year',
    description:
      'The structure in force for everyone that covers them - their section’s, else their class’s, else ' +
      'the campus default - and, when they were admitted that year, the new-admissions one. The rule the ' +
      'issue run uses, so what this says is what they are billed from.',
  })
  @ApiOkResponse({ type: PupilStructures })
  @ApiNotFoundResponse({ description: 'No such student at this school.' })
  forPupil(
    @Param('studentId', ParseUUIDPipe) studentId: string,
    @Query() query: PupilStructuresQuery,
  ): Promise<PupilStructures> {
    return this.fees.forPupil(studentId, query.academicYear);
  }

  @Post('structures/:id/duplicate')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'duplicateFeeStructure',
    summary: 'Copy a structure onto another class',
    description:
      'How a school prices ten classes without typing ten grids. The copy is always a ' +
      'draft, because a duplicate nobody has looked at is not a price anybody agreed to, ' +
      'and `upliftPercent` adds a flat percentage to every amount - rounded to the rupee, ' +
      'since a fee with paise in it is a fee somebody has to explain.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'That class already has a structure of this name.' })
  duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DuplicateStructure,
  ): Promise<FeeStructureDetail> {
    return this.fees.duplicate(id, body);
  }

  @Delete('structures/:id')
  @HttpCode(204)
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteFeeStructure',
    summary: 'Delete a draft outright',
    description:
      'Only a draft: a draft has never been billed from, so nothing points at it and ' +
      'nothing becomes unexplainable. Anything in force or archived is refused, because ' +
      'invoices raised from it have to stay readable.',
  })
  @ApiConflictResponse({ description: 'Not a draft. Archive it instead.' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.fees.remove(id);
  }

  // ---------------------------------------- discounts and scholarships

  @Get('schemes')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listConcessionSchemes',
    summary: 'The discounts and scholarships this school offers',
    description:
      'The offer, not the grant: `invoice_concession` records a particular child being ' +
      'given one. `granted` counts how many have been, which is the difference between ' +
      'a scheme that can be deleted and one that can only be retired.',
  })
  @ApiOkResponse({ type: [ConcessionScheme] })
  schemeList(): Promise<ConcessionScheme[]> {
    return this.schemes.schemes();
  }

  @Post('schemes')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addConcessionScheme',
    summary: 'Offer a discount or a scholarship',
    description: 'A percentage or an amount, never both and never neither.',
  })
  @ApiCreatedResponse({ type: [ConcessionScheme] })
  @ApiConflictResponse({ description: 'That name is taken, or neither measure was given.' })
  addScheme(@Body() body: UpsertScheme): Promise<ConcessionScheme[]> {
    return this.schemes.addScheme(body);
  }

  @Put('schemes/:id')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateConcessionScheme',
    summary: 'Change one, or retire it',
    description:
      'Retiring is `active: false`. It stops being offered and keeps explaining every ' +
      'waiver already granted from it.',
  })
  @ApiOkResponse({ type: [ConcessionScheme] })
  updateScheme(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpsertScheme,
  ): Promise<ConcessionScheme[]> {
    return this.schemes.updateScheme(id, body);
  }

  @Delete('schemes/:id')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeConcessionScheme',
    summary: 'Delete one nobody has been given',
    description:
      'Refused once anybody has: those records point back at it, and "why was this child ' +
      'given four thousand rupees" has to keep having an answer. Retire it instead.',
  })
  @ApiOkResponse({ type: [ConcessionScheme] })
  @ApiConflictResponse({ description: 'It has been granted. Retire it instead.' })
  removeScheme(@Param('id', ParseUUIDPipe) id: string): Promise<ConcessionScheme[]> {
    return this.schemes.removeScheme(id);
  }
}
