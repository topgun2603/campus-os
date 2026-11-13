import {
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { cleanFileName, cleanImage, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import type { SupportAttachment } from './support.dto';

/** Most images one message carries. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;

/** What multer hands over: a file held in memory. */
export interface UploadedImage {
  buffer: Buffer;
  size: number;
  originalname?: string;
}

/** An image that has been checked and cleaned, and is stored, waiting for its row. */
export interface StoredImage {
  key: string;
  contentType: string;
  byteSize: number;
  width: number;
  height: number;
  fileName: string;
}

interface AttachmentRow {
  id: string;
  message_id: string;
  file_name: string;
  content_type: string;
  byte_size: string;
  width: number | null;
  height: number | null;
}

/**
 * Checks every image before any is stored: the count, the size, and what the
 * bytes are (never what the browser called them). Each is re-encoded so a
 * phone's EXIF and GPS do not survive. Throws before a byte reaches the store.
 */
async function prepare(files: readonly UploadedImage[]): Promise<Array<Omit<StoredImage, 'key'> & { bytes: Buffer }>> {
  if (files.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new UnprocessableEntityException(
      `A message carries at most ${MAX_ATTACHMENTS_PER_MESSAGE} images; ${files.length} were sent.`,
    );
  }
  const out: Array<Omit<StoredImage, 'key'> & { bytes: Buffer }> = [];
  for (const file of files) {
    const name = file.originalname ? ` (${cleanFileName(file.originalname, 'image/png')})` : '';
    const sniffed = sniffUpload(file.buffer);
    if (!sniffed || sniffed.kind !== 'photo') {
      throw new UnsupportedMediaTypeException(`Only JPEG, PNG or WebP images can be attached${name}.`);
    }
    if (file.size > MAX_UPLOAD_BYTES.photo) {
      throw new PayloadTooLargeException(`An image can be at most 10 MB${name}.`);
    }
    const clean = await cleanImage(file.buffer, sniffed.contentType).catch(() => {
      throw new UnsupportedMediaTypeException(`That image could not be read${name}.`);
    });
    out.push({
      bytes: clean.bytes,
      contentType: sniffed.contentType,
      byteSize: clean.bytes.byteLength,
      width: clean.width,
      height: clean.height,
      fileName: cleanFileName(file.originalname, sniffed.contentType),
    });
  }
  return out;
}

/**
 * Validates and stores a message's images under the school's prefix, and says
 * how to take them back out. The caller writes the rows in its transaction and
 * calls `discard` when that transaction fails, so no object outlives the
 * message that named it.
 */
export async function storeImages(
  files: FileStore,
  tenantId: string,
  ownerId: string,
  uploads: readonly UploadedImage[] | undefined,
): Promise<{ stored: StoredImage[]; discard: () => Promise<void> }> {
  const checked = await prepare(uploads ?? []);
  const stored: StoredImage[] = [];
  const discard = async (): Promise<void> => {
    await Promise.all(stored.map((s) => files.remove(s.key).catch(() => undefined)));
  };
  try {
    for (const image of checked) {
      const key = objectKey(tenantId, 'support-attachment', ownerId);
      await files.put(key, image.bytes, image.contentType);
      const { bytes: _bytes, ...rest } = image;
      stored.push({ key, ...rest });
    }
  } catch (error) {
    await discard();
    throw error;
  }
  return { stored, discard };
}

/** The rows for a message's images, each audited in the same transaction. */
export async function insertAttachments(
  client: PoolClient,
  audit: AuditRecorder,
  ticket: { id: string; number: number },
  messageId: string,
  author: { userId: string },
  images: readonly StoredImage[],
): Promise<void> {
  for (const image of images) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO support_attachment
         (tenant_id, ticket_id, message_id, content_type, byte_size, width, height, file_name, object_key, created_by)
       VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [ticket.id, messageId, image.contentType, image.byteSize, image.width, image.height, image.fileName, image.key, author.userId],
    );
    audit({
      action: 'support.attachment_added',
      entityType: 'support_ticket',
      entityId: ticket.id,
      summary: `Attached ${image.fileName} to support ticket #${ticket.number}`,
      after: {
        attachmentId: rows[0]?.id,
        ticketNumber: ticket.number,
        fileName: image.fileName,
        contentType: image.contentType,
        bytes: image.byteSize,
      },
    });
  }
}

/** The images of a ticket's messages, by message id. Internal notes never carry any. */
export async function attachmentsOf(
  client: PoolClient,
  ticketId: string,
  withInternal: boolean,
): Promise<Map<string, SupportAttachment[]>> {
  const { rows } = await client.query<AttachmentRow>(
    `SELECT a.id, a.message_id, a.file_name, a.content_type, a.byte_size, a.width, a.height
       FROM support_attachment a
       JOIN support_message m ON m.id = a.message_id AND m.tenant_id = a.tenant_id
      WHERE a.ticket_id = $1 AND ($2 OR NOT m.internal)
      ORDER BY a.created_at, a.id`,
    [ticketId, withInternal],
  );
  const byMessage = new Map<string, SupportAttachment[]>();
  for (const r of rows) {
    const list = byMessage.get(r.message_id) ?? [];
    list.push({
      id: r.id,
      fileName: r.file_name,
      contentType: r.content_type,
      byteSize: Number(r.byte_size),
      width: r.width,
      height: r.height,
    });
    byMessage.set(r.message_id, list);
  }
  return byMessage;
}

/**
 * One image's bytes, on a ticket the caller can already read. Row level
 * security has the client's tenant; the key's own prefix is checked as well,
 * so a row that somehow named another school's object is a miss.
 */
export async function openAttachment(
  client: PoolClient,
  files: FileStore,
  tenantId: string,
  ticketId: string,
  attachmentId: string,
  withInternal: boolean,
): Promise<{ object: ObjectStream; fileName: string; contentType: string }> {
  const { rows } = await client.query<{ object_key: string; file_name: string; content_type: string }>(
    `SELECT a.object_key, a.file_name, a.content_type
       FROM support_attachment a
       JOIN support_message m ON m.id = a.message_id AND m.tenant_id = a.tenant_id
      WHERE a.id = $1 AND a.ticket_id = $2 AND ($3 OR NOT m.internal)`,
    [attachmentId, ticketId, withInternal],
  );
  const row = rows[0];
  if (!row || tenantOf(row.object_key) !== tenantId) throw new NotFoundException('No such image.');
  const object = await files.open(row.object_key);
  if (!object) throw new NotFoundException('No such image.');
  return { object, fileName: row.file_name, contentType: row.content_type };
}
