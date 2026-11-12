import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';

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

export class ContextClaudeAddon {
  @ApiProperty({
    example: true,
    description:
      'Whether the platform has switched the Claude add-on on for this school, in force now. ' +
      'A fact about the school, not a permission: every signed-in user is told.',
  })
  enabled!: boolean;

  @ApiProperty({
    example: false,
    description:
      'Whether this month’s cap is reached. Always false with the add-on off or no cap set. ' +
      'The cap amount and the spend are never here: they are on /v1/ai/addon, for claude_addon.',
  })
  capReached!: boolean;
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

  @ApiProperty({
    type: ContextClaudeAddon,
    description:
      'The school’s Claude add-on, read-only (S4-API-11). Screens that offer an AI feature ' +
      'read this, not the claude_addon cell, which only gates changing the setting. The ' +
      'gateway’s own refusal stays the source of truth.',
  })
  claudeAddon!: ContextClaudeAddon;

  @ApiProperty({ example: { id: 'uuid', name: 'Lakshmi Raghavan', roles: ['principal'] } })
  user!: { id: string; name: string; roles: string[] };

  @ApiPropertyOptional({
    example: 'Support: priya@campus-os.example',
    description: 'Present when a platform operator is acting as this user.',
  })
  impersonatedBy?: string | null;

  @ApiPropertyOptional({
    type: () => ActingAsBanner,
    nullable: true,
    description:
      'Present when a platform operator is acting as this user (S4-PLT-03), for the banner ' +
      '"you are acting as…". `user` above is the person acted as; this says who is at the keyboard.',
  })
  actingAs?: ActingAsBanner | null;
}

export class ActingAsBanner {
  @ApiProperty({ example: 'Gowtham (platform)' })
  operator!: string;

  @ApiProperty({ example: false, description: 'A parent’s or pupil’s account: nothing can be written.' })
  readOnly!: boolean;

  @ApiProperty({ description: 'When the session stops, whatever anybody does.' })
  expiresAt!: string;
}

/**
 * The student record that is the caller's own, for the student app.
 *
 * What a pupil's phone needs before it can name them in a progress packet or
 * open their own course progress: the id, and what the header draws. Like the
 * child switcher, only that - the record itself is still /v1/students/{id},
 * behind the permission check.
 */
export class MyStudentRecord {
  @ApiProperty({ format: 'uuid', description: 'The student id to send as studentId.' })
  id!: string;

  @ApiProperty({ example: 'Asha Menon' })
  fullName!: string;

  @ApiProperty({ example: 'ADM-2026-0142' })
  admissionNo!: string;

  @ApiProperty({ example: 'Grade 8', nullable: true, type: String })
  className!: string | null;

  @ApiProperty({ example: 'A', nullable: true, type: String })
  sectionName!: string | null;

  @ApiProperty({ example: 'Anna Nagar Campus' })
  branchName!: string;
}

/**
 * One child a guardian may switch to in the parent app.
 *
 * Only what the switcher draws: a name, where they sit, and which campus. The
 * child's record itself is still /v1/students/{id}, behind the permission
 * check - this list is not a way round it.
 */
export class MyChild {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Asha Menon' })
  fullName!: string;

  @ApiProperty({ example: 'ADM-2026-0142' })
  admissionNo!: string;

  @ApiProperty({ example: 'Mother', description: 'How the caller is related to this child.' })
  relationship!: string;

  @ApiProperty({ example: true, description: 'Whether the caller is the primary guardian.' })
  isPrimary!: boolean;

  @ApiProperty({ example: 'Grade 8', nullable: true, type: String })
  className!: string | null;

  @ApiProperty({ example: 'A', nullable: true, type: String })
  sectionName!: string | null;

  @ApiProperty({ example: 'Anna Nagar Campus' })
  branchName!: string;
}

/** An in-app notice addressed to the caller alone. */
export class MyNotice {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'pupil_login_given', description: 'Why the notice exists.' })
  kind!: string;

  @ApiProperty({ example: 'Asha Menon now has an app login' })
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ example: 'student', nullable: true, type: String })
  aboutType!: string | null;

  @ApiProperty({ format: 'uuid', nullable: true, type: String })
  aboutId!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  readAt!: string | null;
}

export class ReadMyNotices {
  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'The notices read. Absent marks every unread one: "Mark all read".',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids?: string[];
}
