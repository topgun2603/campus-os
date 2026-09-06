import { ApiProperty } from '@nestjs/swagger';

export class HealthResponse {
  /** Always "ok". A degraded process fails to answer rather than answering "degraded". */
  @ApiProperty({ example: 'ok', enum: ['ok'] })
  status!: 'ok';

  /** The build this process is running, so a probe can tell a stale task from a new one. */
  @ApiProperty({ example: '0.1.0' })
  version!: string;

  /** Seconds since the process started. Distinguishes a crash loop from a healthy service. */
  @ApiProperty({ example: 1234 })
  uptimeSeconds!: number;
}
