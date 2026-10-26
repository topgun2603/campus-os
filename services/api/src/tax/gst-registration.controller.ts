import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { GstRegistration, SetGstRegistration } from './gst-registration.dto';
import { GstRegistrationService } from './gst-registration.service';

/**
 * The school's GSTIN and state, and each campus's (S3-API-19).
 *
 * On invoicing_payments, because what these say is printed on every tax
 * invoice: reading is R, and changing them is A - the same level as setting
 * the account the school's money settles to, and for a similar reason. A
 * wrong GSTIN puts the school's sales on somebody else's return.
 *
 * A school setting, about no one child, so each level is held through a
 * grant that names no scope (S2-PAY-10): the parent preset's R, narrowed to
 * its own children, reads their bills - which carry the GSTIN they were
 * issued under - and not the school's tax settings.
 */
@ApiTags('settings')
@Controller({ path: 'settings/gst', version: '1' })
export class GstRegistrationController {
  constructor(private readonly registrations: GstRegistrationService) {}

  @Get()
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getGstRegistration',
    summary: 'The school’s GST registration, and the one covering each campus',
    description:
      'Each campus carries the GSTIN its invoices will be issued under, and whether it can ' +
      'issue a taxable invoice at all. A campus outside the school’s registered state with ' +
      'no registration of its own cannot: a registration does not cross a state border.',
  })
  @ApiOkResponse({ type: GstRegistration })
  read(): Promise<GstRegistration> {
    return this.registrations.read();
  }

  @Put()
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setSchoolGstRegistration',
    summary: 'Record the school’s GSTIN and state',
    description:
      'Covers every campus in the GSTIN’s state that has none of its own. Invoices already ' +
      'issued keep the GSTIN they were issued under. Needs a grant across the school.',
  })
  @ApiOkResponse({ type: GstRegistration })
  @ApiForbiddenResponse({ description: 'The caller acts for a campus, not the school.' })
  @ApiUnprocessableEntityResponse({
    description: 'Not a GSTIN: the wrong length or shape, an unknown state, or a mistyped character.',
  })
  setSchool(@Body() body: SetGstRegistration): Promise<GstRegistration> {
    return this.registrations.setSchool(body);
  }

  @Put('campuses/:branchId')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setCampusGstRegistration',
    summary: 'Record one campus’s own GSTIN or state',
    description:
      'For a campus registered separately, or in another state. Null for both returns it ' +
      'to the school’s.',
  })
  @ApiOkResponse({ type: GstRegistration })
  @ApiNotFoundResponse({ description: 'No such campus at this school.' })
  @ApiForbiddenResponse({ description: 'The campus is outside the caller’s reach.' })
  @ApiUnprocessableEntityResponse({
    description: 'Not a GSTIN, or a GSTIN from a different state than the one given.',
  })
  setCampus(
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body() body: SetGstRegistration,
  ): Promise<GstRegistration> {
    return this.registrations.setCampus(branchId, body);
  }
}
