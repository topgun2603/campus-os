import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { render, segments, TemplateMismatchError } from './render';
import { senderFor } from './sender';
import type { SmsSender } from './sender';
import type {
  Message,
  MessageQuery,
  SendMessage,
  Sender,
  SenderSetup,
  Template,
  UpsertTemplate,
} from './sms.dto';

/**
 * Sending an SMS a school is actually allowed to send.
 *
 * Four things have to be true before a message goes out, and three of
 * them are somebody else's rules rather than ours: the school is a
 * registered entity, it has a registered header, the template has an
 * operator id, and the values fill it exactly. Miss any one and the
 * operator drops the message - the send "succeeds" and the parent
 * hears nothing, which is the failure mode this service is built to
 * refuse rather than reproduce.
 *
 * So each is checked here, and each has its own sentence, because a
 * school that cannot send needs to know which of the four it is.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly sender: SmsSender = senderFor();

  constructor(private readonly db: DatabaseService) {}

  // ----------------------------------------------------------- the sender

  async sender_(): Promise<Sender | null> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SenderRow>(
        'SELECT id, dlt_entity_id, header, approved FROM sms_sender',
      );
      const row = rows[0];
      return row
        ? { id: row.id, dltEntityId: row.dlt_entity_id, header: row.header, approved: row.approved }
        : null;
    });
  }

  /**
   * One sender per school, so this replaces rather than adds.
   *
   * A school re-registering under a new header is an ordinary thing -
   * they rebrand, or the first registration is rejected - and a second
   * row would make "which header did this go out under" unanswerable.
   */
  async setSender(body: SenderSetup): Promise<Sender> {
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO sms_sender (tenant_id, dlt_entity_id, header)
         VALUES (app_current_tenant_id(), $1, $2)
         ON CONFLICT (tenant_id) DO UPDATE
            SET dlt_entity_id = excluded.dlt_entity_id,
                header = excluded.header,
                -- A new header is a new registration, and approval does
                -- not carry over from the old one.
                approved = false`,
        [body.dltEntityId, body.header],
      );
      audit({
        action: 'sms.sender_set',
        entityType: 'sms_sender',
        summary: `Sending as ${body.header}`,
        after: { header: body.header, dltEntityId: body.dltEntityId },
      });
    });

    const saved = await this.sender_();
    if (!saved) throw new NotFoundException('The sender could not be saved.');
    return saved;
  }

  // -------------------------------------------------------- the templates

  async templates(): Promise<Template[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<TemplateRow>(
        `SELECT id, key, name, body, variables, dlt_template_id, category
           FROM sms_template ORDER BY key`,
      );
      return rows.map(toTemplate);
    });
  }

  async upsertTemplate(body: UpsertTemplate): Promise<Template> {
    const expected = body.body.split('{#var#}').length - 1;
    if (expected !== body.variables.length) {
      // The database refuses this too. Said here so the message is one
      // a person can act on rather than a constraint name.
      throw new UnprocessableEntityException(
        `This text has ${expected} placeholders and you named ${body.variables.length}. ` +
          'Each {#var#} needs one name, in the order they appear.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      await client.query(
        `INSERT INTO sms_template (tenant_id, key, name, body, variables, dlt_template_id, category)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
         ON CONFLICT (tenant_id, key) DO UPDATE
            SET name = excluded.name,
                body = excluded.body,
                variables = excluded.variables,
                dlt_template_id = excluded.dlt_template_id,
                category = excluded.category`,
        [
          body.key,
          body.name,
          body.body,
          body.variables,
          body.dltTemplateId ?? null,
          body.category ?? 'service_implicit',
        ],
      );
      audit({
        action: 'sms.template_set',
        entityType: 'sms_template',
        summary: `Template ${body.key}`,
        after: { key: body.key, dltTemplateId: body.dltTemplateId ?? null },
      });
    });

    const saved = (await this.templates()).find((t) => t.key === body.key);
    if (!saved) throw new NotFoundException('The template could not be saved.');
    return saved;
  }

  // ---------------------------------------------------------- the sending

  /**
   * Render, record, then send - in that order.
   *
   * The row is written before the message leaves, for the same reason a
   * payment row is written before its order: if this process dies mid
   * send there must be a record that it was attempted. The alternative
   * loses the fact entirely, and the retry sends a second SMS.
   */
  async send(body: SendMessage): Promise<Message> {
    const existing = await this.byKey(body.idempotencyKey);
    if (existing) {
      // A retry, not a second message. Returning what was already sent
      // rather than failing: the caller wants the outcome, and that is
      // the outcome.
      return existing;
    }

    const sender = await this.sender_();
    if (!sender) {
      throw new UnprocessableEntityException(
        'This school has no registered sender yet. An entity id and a header are ' +
          'registered with a DLT operator before anything can be sent.',
      );
    }
    if (!sender.approved) {
      throw new UnprocessableEntityException(
        `The registration for ${sender.header} has not been approved yet. Messages sent ` +
          'before it is are dropped by the operator.',
      );
    }

    const template = (await this.templates()).find((t) => t.key === body.template);
    if (!template) throw new NotFoundException(`No template called ${body.template}.`);
    if (!template.dltTemplateId) {
      throw new UnprocessableEntityException(
        `The template ${template.key} has no operator id yet, so a message using it ` +
          'would be dropped rather than delivered.',
      );
    }

    let text: string;
    try {
      text = render(template.body, template.variables, body.values);
    } catch (error) {
      if (error instanceof TemplateMismatchError) {
        throw new UnprocessableEntityException(error.message);
      }
      throw error;
    }

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO sms_message
           (tenant_id, template_id, body, to_phone, status, idempotency_key, about_type, about_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, 'queued', $4, $5, $6)
         RETURNING id`,
        [
          template.id,
          text,
          body.to,
          body.idempotencyKey,
          body.aboutType ?? null,
          body.aboutId ?? null,
        ],
      );
      const created = rows[0];
      if (!created) throw new UnprocessableEntityException('The message could not be queued.');

      audit({
        action: 'sms.queued',
        entityType: 'sms_message',
        entityId: created.id,
        summary: `${template.key} to ${body.to}`,
        after: { template: template.key, to: body.to, segments: segments(text) },
      });
      return created.id;
    });

    /*
     * Outside the transaction, deliberately.
     *
     * Holding a database transaction open across a network call to a
     * third party ties a connection to their latency, and an SMS that
     * went out cannot be rolled back anyway - so the commit happens
     * first and the outcome is a second write.
     */
    try {
      const sent = await this.sender.send({
        to: body.to,
        body: text,
        header: sender.header,
        entityId: sender.dltEntityId,
        templateId: template.dltTemplateId,
      });
      await this.markSent(id, sent.provider, sent.ref);
    } catch (error) {
      const why = (error as Error).message;
      this.logger.error(`SMS ${id} failed: ${why}`);
      await this.markFailed(id, why);
    }

    return this.get(id);
  }

  private async markSent(id: string, provider: string, ref: string | null): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `UPDATE sms_message
            SET status = 'sent', sent_at = now(), provider = $2, provider_ref = $3
          WHERE id = $1`,
        [id, provider, ref],
      );
      audit({
        action: 'sms.sent',
        entityType: 'sms_message',
        entityId: id,
        after: { provider, providerRef: ref },
      });
    });
  }

  private async markFailed(id: string, why: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `UPDATE sms_message SET status = 'failed', failure = $2 WHERE id = $1`,
        // The column requires a reason, and an empty message from a
        // provider would violate it.
        [id, why.slice(0, 500) || 'The provider gave no reason.'],
      );
      audit({
        action: 'sms.failed',
        entityType: 'sms_message',
        entityId: id,
        summary: why.slice(0, 200),
      });
    });
  }

  async get(id: string): Promise<Message> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<MessageRow>(
        `SELECT ${MESSAGE_COLUMNS} FROM sms_message WHERE id = $1`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such message.');
    return toMessage(row);
  }

  private async byKey(key: string): Promise<Message | null> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<MessageRow>(
        `SELECT ${MESSAGE_COLUMNS} FROM sms_message WHERE idempotency_key = $1`,
        [key],
      );
      return rows[0];
    });
    return row ? toMessage(row) : null;
  }

  async messages(query: MessageQuery): Promise<Message[]> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (query.status) {
      params.push(query.status);
      clauses.push(`status = $${params.length}`);
    }
    if (query.aboutId) {
      params.push(query.aboutId);
      clauses.push(`about_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<MessageRow>(
        `SELECT ${MESSAGE_COLUMNS} FROM sms_message ${where}
          ORDER BY created_at DESC LIMIT 200`,
        params,
      );
      return rows.map(toMessage);
    });
  }
}

interface SenderRow {
  id: string;
  dlt_entity_id: string;
  header: string;
  approved: boolean;
}

interface TemplateRow {
  id: string;
  key: string;
  name: string;
  body: string;
  variables: string[];
  dlt_template_id: string | null;
  category: string;
}

function toTemplate(row: TemplateRow): Template {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    body: row.body,
    variables: row.variables,
    dltTemplateId: row.dlt_template_id,
    category: row.category,
    usable: row.dlt_template_id !== null,
    // The names stand in for the values, which is the closest honest
    // estimate before anybody has sent one.
    segments: segments(row.variables.reduce((text, name) => text.replace('{#var#}', name), row.body)),
  };
}

const MESSAGE_COLUMNS = `id, to_phone, body, status, provider, provider_ref, failure, sent_at`;

interface MessageRow {
  id: string;
  to_phone: string;
  body: string;
  status: string;
  provider: string | null;
  provider_ref: string | null;
  failure: string | null;
  sent_at: Date | null;
}

function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    to: row.to_phone,
    body: row.body,
    status: row.status,
    provider: row.provider,
    providerRef: row.provider_ref,
    failure: row.failure,
    sentAt: row.sent_at?.toISOString() ?? null,
  };
}
