import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { SupportService } from '../support/support.service';
import { isPlugInModuleKey, plugInModule, PLUG_IN_MODULE_KEYS, PLUG_IN_MODULES } from './plug-in-modules';
import { PRODUCTS } from './products';
import { ModuleRequested, MyModules, RequestModule } from './products.dto';

/**
 * A school's own modules, read-only, and asking for one (S4-API-42).
 *
 * The switches live in the platform tenant, which a school reads nothing of.
 * What the school is told comes from the gate it is already subject to -
 * app_tenant_has_module, asked about its own keys inside its own transaction -
 * so this view cannot disagree with what the school can actually reach, and
 * it learns nothing about another school.
 */
@Injectable()
export class MyModulesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly support: SupportService,
  ) {}

  async mine(): Promise<MyModules> {
    const keys = PLUG_IN_MODULES.flatMap((m) => m.permissionKeys);
    const reachable = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ key: string; open: boolean }>(
        'SELECT k AS key, app_tenant_has_module(app_current_tenant_id(), k) AS open FROM unnest($1::text[]) k',
        [keys],
      );
      return new Set(rows.filter((r) => r.open).map((r) => r.key));
    });
    return {
      items: PLUG_IN_MODULES.map((m) => ({
        key: m.key,
        name: m.name,
        product: m.product,
        core: m.core,
        state:
          m.permissionKeys.length === 0 ? 'coming' : m.permissionKeys.some((k) => reachable.has(k)) ? 'on' : 'off',
      })),
    };
  }

  /** Lands in the operator's queue as a support ticket, which is audited where it is raised. */
  async request(key: string, body: RequestModule): Promise<ModuleRequested> {
    if (!isPlugInModuleKey(key)) throw new NotFoundException('No such module.');
    const m = plugInModule(key);
    const state = (await this.mine()).items.find((i) => i.key === key)?.state;
    if (state === 'on') throw new UnprocessableEntityException(`Your school already has ${m.name}.`);
    if (state === 'coming') throw new UnprocessableEntityException(`${m.name} is not ready yet.`);
    const note = body.note?.trim();
    const ticket = await this.support.raise({
      subject: `Module request: ${m.name} (${PRODUCTS[m.product].name})`,
      body: note ? `Please switch on ${m.name} for our school.\n\n${note}` : `Please switch on ${m.name} for our school.`,
      category: 'billing',
      priority: 'normal',
    });
    return { ticketId: ticket.id, number: ticket.number };
  }
}

@ApiTags('modules')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'modules', version: '1' })
export class MyModulesController {
  constructor(private readonly modules: MyModulesService) {}

  @Get()
  @RequirePermission({ module: 'support', level: 'R' })
  @ApiOperation({
    operationId: 'listMyModules',
    summary: "The school's fourteen modules: on, off (it can ask for one) or coming",
  })
  @ApiOkResponse({ type: MyModules })
  @ApiForbiddenResponse({ description: 'No support R.' })
  list(): Promise<MyModules> {
    return this.modules.mine();
  }

  @Post(':key/request')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission({ module: 'support', level: 'W' })
  @ApiParam({ name: 'key', enum: PLUG_IN_MODULE_KEYS })
  @ApiOperation({
    operationId: 'requestModule',
    summary: 'Ask for a module: a support ticket in the operator’s queue',
  })
  @ApiCreatedResponse({ type: ModuleRequested })
  @ApiForbiddenResponse({ description: 'No support W.' })
  @ApiNotFoundResponse({ description: 'No such module.' })
  @ApiUnprocessableEntityResponse({ description: 'The school has it already, or it is not built yet.' })
  request(@Param('key') key: string, @Body() body: RequestModule): Promise<ModuleRequested> {
    return this.modules.request(key, body);
  }
}
