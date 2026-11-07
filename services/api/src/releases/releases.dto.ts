import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class SetSchoolAppBuildFloor {
  @ApiProperty({
    example: 42,
    description:
      'The oldest build of this app the school will serve. Only ever stricter than the ' +
      'platform: the effective floor is the higher of the two.',
  })
  @IsInt()
  @Min(1)
  @Max(2_100_000_000)
  minimumBuild!: number;
}

export class SetPlatformAppBuildFloor extends SetSchoolAppBuildFloor {
  @ApiPropertyOptional({
    example: 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.parent',
    description:
      'Where an older build is sent. Defaults to the Play listing for the flavor’s ' +
      'application id. https only.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^https:\/\/\S+$/, { message: 'storeUrl must be an https link.' })
  storeUrl?: string;
}

export class AppBuildFloor {
  @ApiProperty({ enum: ['parent', 'student', 'teacher', 'learn'] }) flavor!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The floor this row sets, or null when it sets none.',
  })
  minimumBuild!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'What a phone of this flavor is held to here: the higher of platform and school.',
  })
  effectiveMinimumBuild!: number | null;

  @ApiProperty({ description: 'Where an older build is sent.' })
  storeUrl!: string;
}

/** One build of one app, across schools (S4-PLT-25). */
export class AppBuildCount {
  @ApiProperty({ example: 57 }) build!: number;
  @ApiProperty({ description: 'Devices registered on this build.' }) devices!: number;
  @ApiProperty({ description: 'Of those, seen in the last 7 days.' }) active7d!: number;
  @ApiProperty({ description: 'Schools with at least one device on it.' }) schools!: number;
  @ApiProperty({ description: 'Below the floor: these phones are asked to update.' }) belowFloor!: boolean;
}

export class AppBuildUsage {
  @ApiProperty({ enum: ['parent', 'student', 'teacher', 'learn'] }) flavor!: string;
  @ApiProperty({ type: Number, nullable: true, description: 'The platform floor, or null when none is set.' })
  minimumBuild!: number | null;
  @ApiProperty() storeUrl!: string;
  @ApiProperty() devices!: number;
  @ApiProperty() active7d!: number;
  @ApiProperty({ description: 'Devices on a build below the floor.' }) belowFloor!: number;
  @ApiProperty({ type: Number, nullable: true, description: 'The newest build any device reports.' }) newestBuild!: number | null;
  @ApiProperty({ type: [AppBuildCount], description: 'Newest first.' }) builds!: AppBuildCount[];
}

export class AppBuildUsageList {
  @ApiProperty({ type: [AppBuildUsage] }) items!: AppBuildUsage[];
}

export class AppBuildFloorList {
  @ApiProperty({ type: [AppBuildFloor] }) items!: AppBuildFloor[];
}

/** The body of a 426. Described for the contract; the guard writes it. */
export class AppUpgradeRequired {
  @ApiProperty({ example: 426 }) statusCode!: number;
  @ApiProperty({ example: 'Upgrade Required' }) error!: string;
  @ApiProperty() message!: string;
  @ApiProperty({ enum: ['parent', 'student', 'teacher', 'learn'] }) flavor!: string;
  // Not `build`: the generated Dart model is built_value, where build() is taken.
  @ApiProperty({ example: 17 }) currentBuild!: number;
  @ApiProperty({ example: 42 }) minimumBuild!: number;
  @ApiProperty() storeUrl!: string;
}
