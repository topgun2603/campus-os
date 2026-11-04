import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { AuthService } from '../auth/auth.service';
import { FirebaseVerifier, type FirebaseIdentity } from '../auth/firebase';
import { firebaseOff, firebaseTokenRefused, recordFirebaseProof } from '../open/firebase-proof';
import { platformBranch } from '../platform/plans.service';
import type { VendorSignUpDto, VendorSignUpResultDto } from './marketplace.dto';
import type { DeviceInfo } from '../auth/auth.service';
import { writeAuditEvents } from '../database/audit';
import type { AuditEvent } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import type { RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';

/** The tenant every vendor account lives in (S4-MKT-02). */
const PLATFORM_SLUG = 'platform';

const UNIQUE_VIOLATION = '23505';

interface Person {
  id: string;
  full_name: string;
  status: string;
}

/**
 * A seller signs themselves up (S4-API-48, META-90). A phone code or a Firebase
 * proof makes, in one transaction, a user in the platform tenant, the preset
 * `vendor` role, a vendor in KYC draft and the link between them, and signs in.
 * Nothing sells until the platform approves the KYC.
 *
 * Public, and it writes into the platform tenant, so what it may do is narrow:
 * - The only role it ever grants is `vendor`, whose reach is the vendor_user link.
 * - A person who already holds any other platform role is refused: an operator
 *   must not be able to open a shop they could then approve.
 * - One seller, one vendor: a seller who signs up again is signed in, and the
 *   details sent are not written over what they hold.
 * - A seller whose link was revoked cannot come back by signing up again.
 */
@Injectable()
export class VendorSignUpService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
    private readonly firebase: FirebaseVerifier,
  ) {}

  requestCode(phone: string): Promise<void> {
    return this.auth.requestOtp(PLATFORM_SLUG, phone);
  }

  async signUp(body: VendorSignUpDto, device: DeviceInfo): Promise<VendorSignUpResultDto> {
    const businessName = body.businessName.trim();
    const fullName = body.fullName.trim();
    if (!businessName || !fullName) throw new BadRequestException('Names must not be blank.');
    const byCode = body.phone !== undefined && body.code !== undefined;
    if (byCode === (body.firebaseIdToken !== undefined)) {
      throw new BadRequestException('Send a phone and its code, or a Firebase token: one of them.');
    }

    const tenantId = await this.auth.tenantIdFor(PLATFORM_SLUG);
    const context: RequestContext = { tenantId, actorLabel: 'Seller sign-up', ip: device.ip, requestId: currentRequestId() };
    // Before the code or the transaction is touched: a bad token changes nothing.
    const proof = byCode ? null : await this.proved(body.firebaseIdToken as string, context);

    const outcome = await this.db
      .withTenant(tenantId, async (client) => {
        const events: AuditEvent[] = [];
        const audit = (event: AuditEvent): void => {
          events.push(event);
        };

        if (proof) {
          await recordFirebaseProof(client, tenantId, proof, 'sign_up');
        } else {
          const spent = await this.auth.consumeOtp(client, audit, body.phone as string, body.code as string);
          if (!spent) {
            // The attempt and its failure are kept: committed, as a sign-in's are.
            await writeAuditEvents(client, context, events);
            return 'bad_code' as const;
          }
        }
        const phone = proof ? proof.phone : (body.phone as string);
        const email = proof ? proof.email : null;
        const method = proof ? ('firebase' as const) : ('otp' as const);

        const existing = await this.personFor(client, phone, email);
        if (existing?.status === 'disabled') {
          await writeAuditEvents(client, context, events);
          return 'disabled' as const;
        }
        const link = existing ? await this.linkOf(client, existing.id) : null;
        if (existing && !link?.active) {
          const refused = link ? 'has a revoked seller link' : (await this.holdsOtherRole(client, existing.id)) ? 'holds another platform role' : null;
          if (refused) {
            audit({
              action: 'vendor.sign_up_refused',
              entityType: 'app_user',
              entityId: existing.id,
              summary: `Seller sign-up refused: this account ${refused}`,
            });
            await writeAuditEvents(client, context, events);
            return 'taken' as const;
          }
        }

        let user: Person;
        let created = false;
        if (existing && link?.active) {
          user = existing;
        } else {
          user = existing ?? (await this.newPerson(client, audit, tenantId, fullName, phone, email));
          await this.furnish(client, audit, tenantId, user, { businessName, categories: body.categories, phone, email, method });
          created = true;
        }

        const tokens = await this.auth.startSession(client, audit, tenantId, user, method, device);
        await writeAuditEvents(client, { ...context, userId: user.id, actorLabel: user.full_name }, events);
        return { ...tokens, created };
      })
      .catch((error: unknown) => {
        // Two sign-ups racing for one phone, email or person: the first one won.
        if ((error as { code?: string }).code === UNIQUE_VIOLATION) return 'taken' as const;
        throw error;
      });

    if (outcome === 'bad_code') throw new UnauthorizedException('That code is not valid.');
    if (outcome === 'disabled') {
      throw new ForbiddenException({ statusCode: 403, message: 'This account has been closed.', reason: 'disabled' });
    }
    if (outcome === 'taken') {
      throw new ConflictException({
        statusCode: 409,
        message: 'These details cannot open a seller account. Sign in, or use other details.',
        reason: 'account_taken',
      });
    }
    return outcome;
  }

  /** What a Firebase token proves. A refusal is kept, as a sign-in's is. */
  private async proved(idToken: string, context: RequestContext): Promise<FirebaseIdentity> {
    const check = await this.firebase.check(idToken);
    if (check.kind === 'off') throw firebaseOff();
    if (check.kind === 'ok') return check.who;
    await this.db.mutateAsTenant(context, (_client, audit) => {
      audit({
        action: 'auth.firebase_failed',
        entityType: 'app_user',
        summary: 'A seller sign-up with a Firebase token that did not verify, or proved nothing verified',
      });
      return Promise.resolve();
    });
    throw firebaseTokenRefused();
  }

  private async personFor(client: PoolClient, phone: string | null, email: string | null): Promise<Person | null> {
    const { rows } = await client.query<Person>(
      `SELECT id, full_name, status FROM app_user
        WHERE ($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND email = $2)
        ORDER BY created_at, id LIMIT 2`,
      [phone, email],
    );
    // A proof naming two different people matches neither: nobody is merged by guesswork.
    if (rows.length > 1) {
      throw Object.assign(new Error('A proof names two people.'), { code: UNIQUE_VIOLATION });
    }
    return rows[0] ?? null;
  }

  private async linkOf(client: PoolClient, userId: string): Promise<{ active: boolean } | null> {
    const { rows } = await client.query<{ active: boolean }>(
      'SELECT bool_or(revoked_at IS NULL) AS active FROM vendor_user WHERE user_id = $1 GROUP BY user_id',
      [userId],
    );
    return rows[0] ?? null;
  }

  private async holdsOtherRole(client: PoolClient, userId: string): Promise<boolean> {
    const { rows } = await client.query(
      `SELECT 1 FROM role_grant g JOIN role r ON r.id = g.role_id
        WHERE g.user_id = $1 AND r.key <> 'vendor' LIMIT 1`,
      [userId],
    );
    return rows.length > 0;
  }

  private async newPerson(
    client: PoolClient,
    audit: (event: AuditEvent) => void,
    tenantId: string,
    fullName: string,
    phone: string | null,
    email: string | null,
  ): Promise<Person> {
    const { rows } = await client.query<Person>(
      `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
       VALUES ($1, $2, $3, $4, 'active') RETURNING id, full_name, status`,
      [tenantId, fullName, email, phone],
    );
    const person = rows[0] as Person;
    audit({ action: 'user.created', entityType: 'app_user', entityId: person.id, summary: `${fullName} signed up as a seller` });
    return person;
  }

  /** The vendor in draft, the link and the role, for someone who holds none of them. */
  private async furnish(
    client: PoolClient,
    audit: (event: AuditEvent) => void,
    tenantId: string,
    user: Person,
    what: { businessName: string; categories: string[]; phone: string | null; email: string | null; method: string },
  ): Promise<void> {
    const branchId = await platformBranch(client);
    const label = `${user.full_name} (seller)`;
    const vendor = await client.query<{ id: string }>(
      // The rate is the panel's setting for new sellers (ADR-0032), or the owner's 5% until one is set.
      `INSERT INTO vendor (tenant_id, branch_id, commission_rate_bp, display_name, categories, contact_email, contact_phone, kyc_entered_by, kyc_entered_by_label)
       VALUES ($1, $2, coalesce((SELECT default_rate_bp FROM seller_pricing WHERE effective_from <= now() ORDER BY effective_from DESC LIMIT 1), 500), $3, $4, $5, $6, $7, $8) RETURNING id`,
      [tenantId, branchId, what.businessName, what.categories, what.email, what.phone, user.id, label],
    );
    const vendorId = (vendor.rows[0] as { id: string }).id;
    await client.query(
      'INSERT INTO vendor_user (tenant_id, branch_id, vendor_id, user_id, linked_by_label) VALUES ($1, $2, $3, $4, $5)',
      [tenantId, branchId, vendorId, user.id, label],
    );
    const role = await client.query<{ id: string }>("SELECT id FROM role WHERE key = 'vendor'");
    const roleId = role.rows[0]?.id;
    if (!roleId) throw new ConflictException('The platform has no seller role to give.');
    await client.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id)
       SELECT $1::uuid, $2::uuid, $3::uuid WHERE NOT EXISTS (SELECT 1 FROM role_grant WHERE user_id = $2::uuid AND role_id = $3::uuid)`,
      [tenantId, user.id, roleId],
    );
    audit({
      action: 'vendor.signed_up',
      entityType: 'vendor',
      entityId: vendorId,
      branchId,
      summary: `${what.businessName} signed up by ${what.method}, in KYC draft, seller terms accepted`,
      after: { displayName: what.businessName, categories: what.categories, acceptedTerms: true },
    });
  }
}
