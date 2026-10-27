import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { HttpException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import { FileStore, objectKey } from '../storage/storage.service';
import type { ObjectStream, UnsatisfiableRange } from '../storage/storage.service';
import type { RangeRequest } from '../storage/range';
import { rethrowChatError } from './chat.constraints';
import { cleanFileName, cleanImage, detectType, MAX_BYTES, MAX_VOICE_MS } from './media';
import type { AttachmentKind } from './media';
import type { ChatAttachmentRecord, ChatAttachmentUpload } from './media.dto';
import { UploadScanner } from './files/scanner';
import type { ScanResult } from './files/scanner';
import { measureVoiceMs } from './files/voice-duration';

/** What multer hands over for one file held in memory. */
export interface UploadedChatFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

interface AttachmentRow {
  id: string;
  kind: AttachmentKind;
  content_type: string;
  byte_size: string;
  file_name: string;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  scan_status: string;
}

/**
 * Chat files: uploaded into a channel, attached to a message by the database,
 * and served back only through this service to a reader the seat rule allows.
 * S3-API-26.
 *
 * ## The rules are in 0060 and 0056
 *
 * Who may upload is a trigger on chat_attachment (a live seat that may post);
 * what a message may carry is a trigger on chat_message (uploads by its
 * author into its channel, each sent once, within the limits); who may read a
 * file is 0056's chat_message_readable_by, through chat_attachment_readable_by.
 * What is here is what a database cannot do: read the bytes, re-encode a
 * photograph without its metadata, decide a review at A, and stream.
 *
 * ## No URL ever leaves
 *
 * Nothing is presigned, nothing is public. Every read is this service, asked
 * again on every request, so a seat that ends at 10:00 cannot fetch at 10:01
 * a file it could fetch at 09:59 - a link handed out at 09:59 would still work.
 */
@Injectable()
export class ChatMediaService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
    private readonly scanner: UploadScanner,
  ) {}

  async upload(
    tenantId: string,
    userId: string,
    channelId: string,
    file: UploadedChatFile | undefined,
    form: ChatAttachmentUpload,
  ): Promise<ChatAttachmentRecord> {
    if (!file || !file.size) throw new BadRequestException('No file was sent.');
    const { kind } = form;

    if (file.size > MAX_BYTES[kind]) {
      throw new PayloadTooLargeException(
        `A ${kind} in chat is at most ${MAX_BYTES[kind] / (1024 * 1024)} MB.`,
      );
    }
    const contentType = detectType(kind, file.buffer, file.mimetype, file.originalname);
    if (!contentType) {
      throw new UnsupportedMediaTypeException(
        kind === 'image'
          ? 'A photo is a JPEG, PNG or WebP.'
          : kind === 'document'
            ? 'A document is a PDF or a Word, Excel or PowerPoint file.'
            : 'A voice note is m4a/AAC, MP3, Ogg or WebM audio.',
      );
    }

    // A voice note's length is read from the file. Whatever the phone said
    // (form.durationMs, kept only so older apps still work) is not looked at.
    let durationMs: number | null = null;
    if (kind === 'voice') {
      durationMs = measureVoiceMs(file.buffer, contentType);
      if (durationMs === null) {
        throw new UnprocessableEntityException(
          'That recording could not be read, so its length could not be worked out.',
        );
      }
      if (durationMs > MAX_VOICE_MS + VOICE_SLACK_MS) {
        throw new BadRequestException('A voice note is at most five minutes long.');
      }
      durationMs = Math.min(durationMs, MAX_VOICE_MS);
    }

    // A document is looked inside before it is kept. Anything that could not
    // be looked inside is flagged, not waved through.
    let scan: ScanResult | null = null;
    if (kind === 'document') {
      scan = await this.scanner.scan({
        bytes: file.buffer,
        contentType,
        fileName: file.originalname,
      });
    }
    const quarantined = scan?.verdict === 'infected';

    let bytes = file.buffer;
    let width: number | null = null;
    let height: number | null = null;
    if (kind === 'image') {
      try {
        const clean = await cleanImage(file.buffer, contentType);
        bytes = clean.bytes;
        width = clean.width;
        height = clean.height;
      } catch {
        throw new UnsupportedMediaTypeException('That file could not be read as a picture.');
      }
      if (bytes.byteLength > MAX_BYTES.image) {
        throw new PayloadTooLargeException('That photo is too large even once compressed.');
      }
    }

    const fileName = cleanFileName(file.originalname, kind, contentType);
    const key = objectKey(tenantId, 'chat', channelId);
    let stored = false;

    try {
      const saved = await this.db.mutate(async (client, audit) => {
        const { rows: channel } = await client.query<{ branch_id: string }>(
          'SELECT branch_id FROM chat_channel WHERE tenant_id = $1 AND id = $2',
          [tenantId, channelId],
        );
        // Another school's channel is not in the table at all.
        if (!channel[0]) throw new NotFoundException('No such channel.');

        // The row first: its trigger refuses somebody who may not post here,
        // before a byte reaches the store.
        const { rows } = await client.query<AttachmentRow>(
          `INSERT INTO chat_attachment
             (tenant_id, channel_id, uploader_user_id, kind, content_type, byte_size, file_name,
              object_key, duration_ms, width, height,
              scan_status, scan_detail, scanner, scanned_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                   $12, $13, $14, CASE WHEN $12 = 'not_required' THEN NULL ELSE now() END)
           RETURNING id, kind, content_type, byte_size, file_name, duration_ms, width, height,
                     scan_status`,
          [
            tenantId,
            channelId,
            userId,
            kind,
            contentType,
            bytes.byteLength,
            fileName,
            key,
            durationMs,
            width,
            height,
            scan ? scanStatusOf(scan) : 'not_required',
            scan?.detail ?? null,
            scan?.scanner ?? null,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('chat_attachment insert returned no row');

        // Then the bytes, in the same transaction: a failed put rolls the row
        // back, so no row ever names a file that did not fully arrive.
        await this.files.put(key, bytes, contentType);
        stored = true;

        const branchId = channel[0].branch_id;
        audit({
          action: quarantined ? 'chat_attachment.quarantined' : 'chat_attachment.uploaded',
          entityType: 'chat_attachment',
          entityId: row.id,
          branchId,
          // Never the file's name: it is the sender's words as much as a
          // message body is, and the audit trail is read by other people.
          summary: quarantined
            ? 'A document was quarantined on upload and can never be sent'
            : kind === 'image'
              ? 'A photo was uploaded to a conversation, its location and other metadata removed'
              : `A ${kind === 'voice' ? 'voice note' : 'document'} was uploaded to a conversation`,
          after: {
            channelId,
            kind,
            contentType,
            bytes: bytes.byteLength,
            ...(durationMs !== null ? { durationMs } : {}),
            ...(scan
              ? { scan: { status: scanStatusOf(scan), scanner: scan.scanner, detail: scan.detail } }
              : {}),
          },
        });
        if (scan?.verdict === 'unscannable') {
          audit({
            action: 'chat_attachment.unscannable',
            entityType: 'chat_attachment',
            entityId: row.id,
            branchId,
            summary: 'A document could not be scanned and was stored flagged',
            after: { scanner: scan.scanner, detail: scan.detail },
          });
        }

        return this.record(row);
      });
      if (quarantined && scan) {
        throw new UnprocessableEntityException(
          'That document contains something that is not allowed in chat (' +
            scan.detail +
            '), so it was not accepted.',
        );
      }
      return saved;
    } catch (error) {
      // Stored, then the transaction failed after it: the row is gone, so the
      // bytes must be too. Best effort; an orphaned object names nothing.
      if (stored) await this.files.remove(key).catch(() => undefined);
      const mine = translateUploadError(error);
      if (mine) throw mine;
      rethrowChatError(error);
    }
  }

  /**
   * One file's bytes, for a reader the seat rule allows - asked on every
   * request, never remembered.
   *
   * 404 for every refusal, as everywhere in chat: "you may not" and "there is
   * none" must not be told apart, or this becomes a way to ask what was sent
   * in a conversation one is not in.
   */
  async open(
    tenantId: string,
    userId: string,
    attachmentId: string,
    range: RangeRequest | null,
  ): Promise<{ record: ChatAttachmentRecord; object: ObjectStream | UnsatisfiableRange }> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'smart_lms' });
    const mayReadWithdrawn = access !== null && !access.deniedFields.includes('withdrawn_body');

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<
        AttachmentRow & {
          object_key: string;
          uploader_user_id: string;
          message_id: string | null;
          author_user_id: string | null;
          deleted_at: Date | null;
          deliver_after: Date | null;
          branch_id: string;
          moderator_user_id: string | null;
          seat_reads: boolean;
        }
      >(
        `SELECT a.id, a.kind, a.content_type, a.byte_size, a.file_name, a.duration_ms,
                a.width, a.height, a.scan_status, a.object_key, a.uploader_user_id, a.message_id,
                m.author_user_id, m.deleted_at, m.deliver_after,
                c.branch_id, c.moderator_user_id,
                chat_attachment_readable_by(a.tenant_id, a.id, $3) AS seat_reads
           FROM chat_attachment a
           JOIN chat_channel c ON c.tenant_id = a.tenant_id AND c.id = a.channel_id
           LEFT JOIN chat_message m ON m.tenant_id = a.tenant_id AND m.id = a.message_id
          WHERE a.tenant_id = $1 AND a.id = $2`,
        [tenantId, attachmentId, userId],
      );
      return rows[0];
    });

    const missing = new NotFoundException('No such file.');
    // A quarantined file is never served, not even to the one who sent it.
    if (!row || row.scan_status === 'quarantined') throw missing;

    if (row.message_id === null) {
      // Not sent yet: the uploader's own, for a preview, and nobody else's.
      if (row.uploader_user_id !== userId) throw missing;
    } else {
      // A review at A within the campus reads the whole thread (as the feed
      // lets it); everybody else reads what their seat read (0056).
      const reviewing =
        access?.level === 'A' && (await this.inReach(tenantId, userId, row.branch_id));
      if (!row.seat_reads && !reviewing) throw missing;

      // Held for quiet hours: its author and those accountable for the
      // channel, as in the feed.
      const held = row.deliver_after !== null && row.deliver_after.getTime() > Date.now();
      if (
        held &&
        row.author_user_id !== userId &&
        row.moderator_user_id !== userId &&
        access?.level !== 'A'
      ) {
        throw missing;
      }

      // Withdrawn: the file goes where the body goes - to a role that may
      // read a withdrawn body, and to nobody else.
      if (row.deleted_at !== null && !mayReadWithdrawn) throw missing;
    }

    const object = await this.files.open(row.object_key, range);
    if (!object) throw missing;
    return { record: this.record(row), object };
  }

  private async inReach(tenantId: string, userId: string, branchId: string): Promise<boolean> {
    const reach = await this.scope.branchReach(tenantId, userId);
    return reach.everyone || reach.branchIds.includes(branchId);
  }

  private record(row: AttachmentRow): ChatAttachmentRecord {
    return {
      id: row.id,
      kind: row.kind,
      contentType: row.content_type,
      bytes: Number(row.byte_size),
      fileName: row.file_name,
      ...(row.duration_ms !== null ? { durationMs: row.duration_ms } : {}),
      ...(row.width !== null ? { width: row.width } : {}),
      ...(row.height !== null ? { height: row.height } : {}),
      ...(row.scan_status === 'clean' || row.scan_status === 'unscannable'
        ? { scanStatus: row.scan_status }
        : {}),
    };
  }
}

/** Slack for a recorder that stops a moment after five minutes. */
const VOICE_SLACK_MS = 1000;

const scanStatusOf = (scan: ScanResult): 'clean' | 'unscannable' | 'quarantined' =>
  scan.verdict === 'infected' ? 'quarantined' : scan.verdict === 'clean' ? 'clean' : 'unscannable';

/** The refusals only an upload meets. Everything else is chat.constraints.ts's. */
function translateUploadError(error: unknown): HttpException | null {
  if (error instanceof NotFoundException) return error;
  const constraint = (error as { constraint?: string } | null)?.constraint;
  switch (constraint) {
    case 'chat_attachment_uploader_is_seated':
      return new ForbiddenException(
        'You are not in this conversation, so you cannot send a file into it.',
      );
    case 'chat_attachment_channel_same_tenant':
      return new NotFoundException('No such channel.');
    case 'chat_attachment_type_allowed':
    case 'chat_attachment_kind_known':
      return new UnsupportedMediaTypeException('That kind of file cannot be sent in chat.');
    case 'chat_attachment_size_allowed':
      return new PayloadTooLargeException('That file is too large to send in chat.');
    case 'chat_attachment_voice_has_duration':
      return new BadRequestException('A voice note is between a moment and five minutes long.');
    case 'chat_attachment_key_unique':
      return new ConflictException('That upload collided with another; send it again.');
    default:
      return null;
  }
}
