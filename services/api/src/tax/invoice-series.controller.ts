import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { InvoiceSeries, InvoiceSeriesCreate, InvoiceSeriesList } from './invoice-series.dto';
import { InvoiceSeriesService } from './invoice-series.service';

/**
 * The school's invoice series (S2-API-22).
 *
 * On invoicing_payments: R lists, A creates - what these say is the number
 * printed on every tax invoice. Each campus is its own register, so a grant
 * narrowed to a campus reads and creates series for that campus only.
 */
@ApiTags('settings')
@Controller({ path: 'settings/invoice-series', version: '1' })
export class InvoiceSeriesController {
  constructor(private readonly series: InvoiceSeriesService) {}

  @Get()
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listInvoiceSeries',
    summary: 'The invoice series at the campuses the caller reaches',
  })
  @ApiOkResponse({ type: InvoiceSeriesList })
  list(): Promise<InvoiceSeriesList> {
    return this.series.list();
  }

  @Post()
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createInvoiceSeries',
    summary: 'Set up an invoice series for a campus, supply type and financial year',
    description:
      'One series per campus, per supply type (exempt or taxable), per financial year. Numbers ' +
      'are handed out consecutively. A series cannot be edited or deleted once it exists.',
  })
  @ApiCreatedResponse({ type: InvoiceSeries })
  @ApiNotFoundResponse({ description: 'No such campus at this school.' })
  @ApiForbiddenResponse({ description: 'The campus is outside the caller reach.' })
  @ApiConflictResponse({ description: 'That campus already has a series for that supply and year.' })
  @ApiUnprocessableEntityResponse({
    description: 'A malformed prefix or year, or a number that would exceed sixteen characters.',
  })
  create(@Body() body: InvoiceSeriesCreate): Promise<InvoiceSeries> {
    return this.series.create(body);
  }
}
