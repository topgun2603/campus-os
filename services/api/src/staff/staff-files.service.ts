import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { FileStore, type ObjectStream, objectKey, tenantOf } from '../storage/storage.service';
import { cleanFileName, cleanImage, cleanPortrait, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import { fromList } from './staff.service';
import type { StaffDocument, UploadStaffDocument } from './staff.dto';

/** What a request hands over: multer's file, held in memory. */
export interface UploadedBytes {
  buffer: Buffer;
  size: number;
  originalname?: string;
}

interface DocumentRow {
  id: string;
  doc_type: string;
  title: string;
  kind: 'photo' | 'pdf';
  content_type: string;
  byte_size: string;
  file_name: string;
  uploaded_by_label: string;
  created_at: Date;
}

const DOCUMENT_COLUMNS =
  'id, doc_type, title, kind, content_type, byte_size, file_name, uploaded_by_label, created_at';

/** Most a staff record holds, so one form cannot fill the bucket. */
export const MAX_DOCUMENTS_PER_STAFF = 40;

/**
 * A staff member's photograph and documents (S4-API-78).
 *
 * The same rules as every other file in the product, from clean-upload: the
 * bytes decide the type and never the label a browser put on them, a photo is
 * re-encoded so a phone's EXIF and GPS do not survive, and a PDF is stored as
 * sent. Bytes go to the store first and the row second; a row that does not
 * take removes its object, so no file outlives the record that named it.
 *
 * Who may is the controller's: the route's `row` declaration walks the staff
 * id back to a campus before any byte is read, so a refused caller's upload is
 * never parsed. Reads go through the API, never a link to the store, because a
 * link outlives the permission that produced it.
 */
@Injectable()
export class StaffFilesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
  ) {}

  // ---------------------------------------------------------------- photo

  async setPhoto(tenantId: string, staffId: string, file: UploadedBytes | undefined): Promise<void> {
    if (!file) throw new BadRequestException('No photograph was sent.');
    const sniffed = sniffUpload(file.buffer);
    if (!sniffed || sniffed.kind !== 'photo') {
      throw new UnsupportedMediaTypeException('A photograph must be a JPEG, PNG or WebP.');
    }
    if (file.size > MAX_UPLOAD_BYTES.photo) throw new PayloadTooLargeException('A photograph can be at most 10 MB.');
    // A square portrait, as a student's: the register draws a face, not a page.
    const portrait = await cleanPortrait(file.buffer).catch(() => {
      throw new UnsupportedMediaTypeException('That photograph could not be read.');
    });

    const key = objectKey(tenantId, 'staff-photo', staffId);
    await this.files.put(key, portrait.bytes, portrait.contentType);

    const previous = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ photo_key: string | null; full_name: string }>(
          'SELECT photo_key, full_name FROM staff WHERE id = $1 FOR UPDATE',
          [staffId],
        );
        const was = rows[0];
        if (!was) throw new NotFoundException('No such member of staff.');
        await client.query(
          `UPDATE staff SET photo_key = $2, photo_content_type = $3, photo_updated_at = now() WHERE id = $1`,
          [staffId, key, portrait.contentType],
        );
        audit({
          action: was.photo_key ? 'staff.photo_replaced' : 'staff.photo_added',
          entityType: 'staff',
          entityId: staffId,
          summary: was.full_name,
          after: { contentType: portrait.contentType, bytes: portrait.bytes.byteLength },
        });
        return was.photo_key;
      })
      .catch(async (error: unknown) => {
        await this.files.remove(key).catch(() => undefined);
        throw error;
      });
    if (previous) await this.files.remove(previous).catch(() => undefined);
  }

  async removePhoto(staffId: string): Promise<void> {
    const previous = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ photo_key: string | null; full_name: string }>(
        'SELECT photo_key, full_name FROM staff WHERE id = $1 FOR UPDATE',
        [staffId],
      );
      const was = rows[0];
      if (!was) throw new NotFoundException('No such member of staff.');
      if (!was.photo_key) throw new NotFoundException('No photograph.');
      await client.query(
        'UPDATE staff SET photo_key = NULL, photo_content_type = NULL, photo_updated_at = now() WHERE id = $1',
        [staffId],
      );
      audit({ action: 'staff.photo_removed', entityType: 'staff', entityId: staffId, summary: was.full_name });
      return was.photo_key;
    });
    await this.files.remove(previous).catch(() => undefined);
  }

  async photo(tenantId: string, staffId: string): Promise<ObjectStream> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ photo_key: string | null }>('SELECT photo_key FROM staff WHERE id = $1', [
        staffId,
      ]);
      return rows[0];
    });
    if (!row?.photo_key || tenantOf(row.photo_key) !== tenantId) throw new NotFoundException('No photograph.');
    const object = await this.files.open(row.photo_key);
    if (!object) throw new NotFoundException('No photograph.');
    return object;
  }

  // ------------------------------------------------------------ documents

  async documents(tenantId: string, staffId: string): Promise<StaffDocument[]> {
    return this.db.withTenant(tenantId, async (client) => {
      await requireStaff(client, staffId);
      const { rows } = await client.query<DocumentRow>(
        `SELECT ${DOCUMENT_COLUMNS} FROM staff_document WHERE staff_id = $1 ORDER BY created_at, id`,
        [staffId],
      );
      return rows.map(toDocument);
    });
  }

  async addDocument(
    tenantId: string,
    staffId: string,
    file: UploadedBytes | undefined,
    body: UploadStaffDocument,
  ): Promise<StaffDocument[]> {
    if (!file) throw new BadRequestException('No file was sent.');
    const sniffed = sniffUpload(file.buffer);
    if (!sniffed) throw new UnsupportedMediaTypeException('A document must be a PDF, or a JPEG, PNG or WebP photo.');
    const limit = MAX_UPLOAD_BYTES[sniffed.kind];
    if (file.size > limit) {
      throw new PayloadTooLargeException(
        `${sniffed.kind === 'pdf' ? 'A PDF' : 'A photo'} can be at most ${limit / (1024 * 1024)} MB.`,
      );
    }
    let bytes = file.buffer;
    if (sniffed.kind === 'photo') {
      const clean = await cleanImage(file.buffer, sniffed.contentType).catch(() => {
        throw new UnsupportedMediaTypeException('That photo could not be read.');
      });
      bytes = clean.bytes;
    }
    const fileName = cleanFileName(file.originalname, sniffed.contentType);
    const uploadedBy = currentContext()?.actorLabel ?? 'Someone';

    const key = objectKey(tenantId, 'staff-document', staffId);
    await this.files.put(key, bytes, sniffed.contentType);
    try {
      await this.db.mutate(async (client, audit) => {
        const staff = await requireStaff(client, staffId, true);
        const docType = await fromList(client, 'staff_document_type', 'label', body.docType);
        const title = body.title?.trim() || docType;
        const { rows: held } = await client.query<{ c: string }>(
          'SELECT count(*) AS c FROM staff_document WHERE staff_id = $1',
          [staffId],
        );
        if (Number(held[0]?.c ?? 0) >= MAX_DOCUMENTS_PER_STAFF) {
          throw new BadRequestException(
            `A staff record holds at most ${MAX_DOCUMENTS_PER_STAFF} documents. Remove one first.`,
          );
        }
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO staff_document
             (tenant_id, branch_id, staff_id, doc_type, title, kind, content_type, byte_size, file_name,
              object_key, uploaded_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [staff.branch_id, staffId, docType, title, sniffed.kind, sniffed.contentType, bytes.byteLength, fileName, key, uploadedBy],
        );
        audit({
          action: 'staff.document_added',
          entityType: 'staff',
          entityId: staffId,
          summary: `${staff.full_name}: ${title}`,
          after: { documentId: rows[0]?.id, docType, kind: sniffed.kind, bytes: bytes.byteLength },
        });
      });
    } catch (error) {
      await this.files.remove(key).catch(() => undefined);
      throw error;
    }
    return this.documents(tenantId, staffId);
  }

  async document(
    tenantId: string,
    staffId: string,
    documentId: string,
  ): Promise<{ object: ObjectStream; fileName: string }> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ object_key: string; file_name: string }>(
        'SELECT object_key, file_name FROM staff_document WHERE id = $1 AND staff_id = $2',
        [documentId, staffId],
      );
      return rows[0];
    });
    if (!row || tenantOf(row.object_key) !== tenantId) throw new NotFoundException('No such document.');
    const object = await this.files.open(row.object_key);
    if (!object) throw new NotFoundException('No such document.');
    return { object, fileName: row.file_name };
  }

  async removeDocument(tenantId: string, staffId: string, documentId: string): Promise<StaffDocument[]> {
    const key = await this.db.mutate(async (client, audit) => {
      const staff = await requireStaff(client, staffId, true);
      const { rows } = await client.query<{ object_key: string; title: string; doc_type: string }>(
        'DELETE FROM staff_document WHERE id = $1 AND staff_id = $2 RETURNING object_key, title, doc_type',
        [documentId, staffId],
      );
      const gone = rows[0];
      if (!gone) throw new NotFoundException('No such document.');
      audit({
        action: 'staff.document_removed',
        entityType: 'staff',
        entityId: staffId,
        summary: `${staff.full_name}: ${gone.title}`,
        before: { documentId, docType: gone.doc_type, title: gone.title },
      });
      return gone.object_key;
    });
    await this.files.remove(key).catch(() => undefined);
    return this.documents(tenantId, staffId);
  }
}

async function requireStaff(
  client: import('pg').PoolClient,
  staffId: string,
  lock = false,
): Promise<{ branch_id: string; full_name: string }> {
  const { rows } = await client.query<{ branch_id: string; full_name: string }>(
    `SELECT branch_id, full_name FROM staff WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [staffId],
  );
  if (!rows[0]) throw new NotFoundException('No such member of staff.');
  return rows[0];
}

function toDocument(row: DocumentRow): StaffDocument {
  return {
    id: row.id,
    docType: row.doc_type,
    title: row.title,
    kind: row.kind,
    contentType: row.content_type,
    byteSize: Number(row.byte_size),
    fileName: row.file_name,
    uploadedBy: row.uploaded_by_label,
    createdAt: row.created_at.toISOString(),
  };
}
