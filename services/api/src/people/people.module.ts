import { Module } from '@nestjs/common';
import { RolesModule } from '../roles/roles.module';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';
import { PlatformSchoolPeopleController } from './platform-school.controller';

/**
 * A school's people and access (S4-API-63), and the same from the platform
 * for one school (S4-API-64) - which edits that school's roles too, so the
 * roles module's service is imported.
 */
@Module({
  imports: [RolesModule],
  controllers: [PeopleController, PlatformSchoolPeopleController],
  providers: [PeopleService],
})
export class PeopleModule {}
