import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ContextSchool {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Greenwood Public School' })
  name!: string;

  @ApiProperty({ example: 'greenwood-public', description: 'The login subdomain.' })
  slug!: string;
}

export class ContextBranch {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'MAIN' })
  code!: string;

  @ApiProperty({ example: 'Anna Nagar Campus' })
  name!: string;
}

export class ContextTerm {
  @ApiProperty({ example: '2026-27' })
  id!: string;

  @ApiProperty({ example: 'Academic year' })
  name!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;
}

export class ContextModule {
  @ApiProperty({ example: 'attendance', description: 'A module key from the permission matrix.' })
  key!: string;

  @ApiProperty({
    example: 'W',
    enum: ['R', 'W', 'A'],
    description: 'The strongest level this person holds. Absent modules are not returned at all.',
  })
  level!: string;
}

export class MeContext {
  @ApiProperty({ type: ContextSchool })
  school!: ContextSchool;

  @ApiProperty({
    type: [ContextBranch],
    description:
      'The campuses this person may act in. Every campus when their grant names no branch; ' +
      'otherwise only the ones it does.',
  })
  branches!: ContextBranch[];

  @ApiProperty({
    example: true,
    description:
      'Whether they act across the whole school. Not the same as being offered every ' +
      'campus in a list — it is the absence of a branch on their grant, and it is what ' +
      'lets a header show "All campuses" honestly.',
  })
  allBranches!: boolean;

  @ApiProperty({
    type: [ContextTerm],
    description:
      'Academic years, standing in for terms until there is a term table — that arrives ' +
      'with the timetable schema. Derived from the classes that exist.',
  })
  terms!: ContextTerm[];

  @ApiProperty({
    type: [ContextModule],
    description:
      'What to draw. A module the school has not bought, or that no role of theirs ' +
      'reaches, is not listed — a nav rail offering Fees to someone who will be refused ' +
      'is a rail that lies.',
  })
  modules!: ContextModule[];

  @ApiProperty({ example: { id: 'uuid', name: 'Lakshmi Raghavan', roles: ['principal'] } })
  user!: { id: string; name: string; roles: string[] };

  @ApiPropertyOptional({
    example: 'Support: priya@ai-school.example',
    description: 'Present when a platform operator is acting as this user.',
  })
  impersonatedBy?: string | null;
}
