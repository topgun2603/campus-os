import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * A creator's whole KYC details, sealed for creator_kyc.details_sealed (0275).
 *
 * The owner wants them on our servers, not only at Route. So they are kept,
 * but never plain: AES-256-GCM under KYC_SEAL_KEY, which lives in the secrets
 * manager beside TWO_FACTOR_KEY and never in the database. A database dump or
 * a stray SELECT shows ciphertext; reading the details needs the database and
 * the key together.
 *
 * Each value is bound to the creator's tenant (GCM's additional data), so a
 * sealed value copied onto another creator's row refuses to open. The leading
 * `v1` names the key, so a new key can be added beside the old one later.
 */
export interface KycDetails {
  pan: string;
  accountNumber: string;
  email: string;
  address: { street: string; city: string; postalCode: string };
}

const VERSION = 'v1';

function keyFrom(env: NodeJS.ProcessEnv): Buffer {
  const raw = env['KYC_SEAL_KEY'];
  if (!raw) {
    // Refused rather than defaulted: details under a known key are not sealed.
    if (env['NODE_ENV'] === 'production') {
      throw new HttpException('KYC details cannot be kept: KYC_SEAL_KEY is not set.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return createHash('sha256').update('campus-os development kyc key').digest();
  }
  return createHash('sha256').update(raw).digest();
}

const boundTo = (tenantId: string): Buffer => Buffer.from(`creator_kyc:${tenantId}`);

export function sealKycDetails(details: KycDetails, tenantId: string, env: NodeJS.ProcessEnv = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(env), iv);
  cipher.setAAD(boundTo(tenantId));
  const body = Buffer.concat([cipher.update(JSON.stringify(details), 'utf8'), cipher.final()]);
  return [VERSION, ...[iv, cipher.getAuthTag(), body].map((b) => b.toString('base64'))].join('.');
}

export function openKycDetails(sealed: string, tenantId: string, env: NodeJS.ProcessEnv = process.env): KycDetails {
  const [version, ...parts] = sealed.split('.');
  const [iv, tag, body] = parts.map((part) => Buffer.from(part, 'base64'));
  if (version !== VERSION || !iv || !tag || !body) throw new Error('not sealed KYC details');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(env), iv);
  decipher.setAAD(boundTo(tenantId));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')) as KycDetails;
}
