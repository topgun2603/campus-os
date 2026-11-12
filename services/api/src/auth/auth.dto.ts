import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * The school is named in the body rather than inferred from a header.
 *
 * The console and the public sites are served per-subdomain, so the client
 * knows which school it is. Making it explicit means the contract says so, the
 * mobile apps do not have to fake a Host header, and there is one place - not
 * a proxy configuration - where the answer comes from.
 */
class TenantScopedDto {
  @ApiProperty({ example: 'greenwood-public', description: "The school's subdomain." })
  @IsString()
  @Matches(/^[a-z][a-z0-9-]{1,62}$/, { message: 'tenantSlug is not a valid subdomain.' })
  tenantSlug!: string;
}

export class RequestOtpDto extends TenantScopedDto {
  @ApiProperty({ example: '+919876543210', description: 'E.164. Indian mobiles are +91…' })
  @Matches(/^\+[1-9][0-9]{7,14}$/, { message: 'phone must be in E.164 format, e.g. +919876543210.' })
  phone!: string;
}

export class VerifyOtpDto extends RequestOtpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  code!: string;
}

export class FirebaseSignInDto extends TenantScopedDto {
  @ApiProperty({
    description:
      "The Firebase ID token from the client's sign-in: a phone code, an email link or Google (ADR-0030).",
  })
  @IsString()
  @MaxLength(4096)
  idToken!: string;
}

export class PasswordLoginDto extends TenantScopedDto {
  @ApiProperty({ example: 'principal@greenwood.example' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'correct horse battery staple' })
  @IsString()
  // A floor, not a ceiling. Length is the only password rule here: composition
  // rules push people towards Passw0rd! and away from anything memorable.
  @MinLength(10)
  @MaxLength(200)
  password!: string;
}

/**
 * A signed-in person changing their own password (S4-API-66). The ten-character
 * floor is the service's, so a short one is a 422 the screen can name rather
 * than a 400.
 */
export class ChangeMyPasswordDto {
  @ApiPropertyOptional({
    description:
      'The password they sign in with now. Left out only by a login that has none yet - one that signs in by ' +
      'phone code or Google - which may set its first this way.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  current?: string;

  @ApiProperty({ minLength: 10, maxLength: 200, description: 'At least ten characters: the sign-in floor.' })
  @IsString()
  @MaxLength(200)
  next!: string;
}

export class RefreshDto {
  @ApiProperty({ description: 'The refresh token from a previous sign-in.' })
  @IsString()
  @MaxLength(200)
  refreshToken!: string;
}

export class TokenPairDto {
  @ApiProperty({ description: 'Bearer token. Short-lived; refresh rather than storing it long.' })
  accessToken!: string;

  @ApiProperty({ description: 'Single use. Each refresh returns a new one and revokes this one.' })
  refreshToken!: string;

  @ApiProperty({ example: 1800, description: 'Seconds until the access token expires.' })
  expiresIn!: number;
}

export class OtpRequestedDto {
  @ApiProperty({
    example: true,
    description:
      'Always true for a valid request, whether or not the number belongs to anyone. ' +
      'Answering differently would turn this into a way to ask who attends the school.',
  })
  accepted!: boolean;

  @ApiProperty({ example: 300 })
  expiresInSeconds!: number;
}

export class MeDto {
  @ApiProperty()
  userId!: string;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({
    description: "Branch ids, or '*' for every branch of the school.",
    oneOf: [{ type: 'string', enum: ['*'] }, { type: 'array', items: { type: 'string' } }],
  })
  branches!: '*' | string[];

  @ApiProperty({ type: [String], description: 'Role keys held at sign-in.' })
  roles!: string[];
}

/** S4-PLT-46: the second step of a platform operator's sign-in. */
export class TwoFactorChallengeDto {
  @ApiProperty({ description: 'From the 401 of the first step. Lasts ten minutes and five attempts.' })
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  challenge!: string;
}

export class TwoFactorCodeDto extends TwoFactorChallengeDto {
  @ApiProperty({ description: 'Six digits from the authenticator app, or a recovery code.' })
  @IsString()
  @MinLength(6)
  @MaxLength(40)
  code!: string;
}

export class TwoFactorSetupDto {
  @ApiProperty({ description: 'Base32, for typing into the app by hand.' }) secret!: string;
  @ApiProperty({ description: 'The same, as the address a QR code carries.' }) otpauthUrl!: string;
}

export class TwoFactorEnrolledDto extends TokenPairDto {
  @ApiProperty({ type: [String], description: 'Shown once, never again. Each works once.' }) recoveryCodes!: string[];
}
