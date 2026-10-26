import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { placementWithin, ScopeService } from '../authz/scope.service';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import { cleanFileName, cleanImage, MAX_UPLOAD_BYTES, sniffUpload } from '../storage/clean-upload';
import type { HomeworkFileInfo, HomeworkUploadResult } from './homework.dto';

/** What multer hands over for one file held in memory. */
export interface UploadedHomeworkFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

export interface HomeworkFileRow {
  id: string;
  kind: 'photo' | 'pdf';
  content_type: string;
  byte_size: string;
  file_name: string;
  width: number | null;
  height: number | null;
}

/** The public shape of a stored file. The url is a path on this API, never the store's. */
export function fileInfo(row: HomeworkFileRow): HomeworkFileInfo {
  return {
    id: row.id,
    name: row.file_name,
    kind: row.kind,
    contentType: row.content_type,
    sizeBytes: Number(row.byte_size),
    width: row.width,
    height: row.height,
    url: `/v1/homework/files/${row.id}`,
  };
}

/**
 * Homework's files: a pupil's photographed page, a teacher's worksheet.
 * S3-API-35.
 *
 * ## Upload first, attach once
 *
 * A phone uploads each file on its own (one multipart request, one file) and
 * gets an id back; the hand-in or the new homework then names the ids. Until
 * then the file is its uploader's and nobody else's, and attaching it is the
 * one change the row ever takes (0073's homework_file_attached_once). That is
 * what makes the outbox safe: a hand-in that is replayed finds its hand-in by
 * key and attaches nothing a second time.
 *
 * ## The bytes are cleaned before they are stored
 *
 * The type is read from the bytes, a photo is re-encoded without its EXIF
 * (and the GPS position of the child's home), and a PDF is the only document
 * accepted. See storage/clean-upload.ts.
 *
 * ## No URL ever leaves
 *
 * Every read is GET /v1/homework/files/{id}, asked again on every request.
 * Who may read a file is the row it is attached to: a hand-in's files are
 * read by whoever reaches that pupil, a teacher's attachment by whoever can
 * see the homework, an unattached upload by its uploader. Every refusal is a
 * 404, so the route cannot be used to ask what was handed in elsewhere.
 */
@Injectable()
export class HomeworkFilesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
  ) {}

  async upload(
    tenantId: string,
    userId: string,
    file: UploadedHomeworkFile | undefined,
  ): Promise<HomeworkUploadResult> {
    /*
     * The route asks for smart_lms R, which everybody in the LMS holds. An
     * upload is the first half of a write, so it is allowed to whoever holds
     * one of the two writes that can attach it: handing in
     * (homework_submissions W) or setting homework (smart_lms W). Cells,
     * asked of the matrix - not a question about who the caller is.
     */
    const [handsIn, sets] = await Promise.all([
      this.permissions.isAllowed({ tenantId, userId, module: 'homework_submissions', level: 'W' }),
      this.permissions.isAllowed({ tenantId, userId, module: 'smart_lms', level: 'W' }),
    ]);
    if (!handsIn && !sets) {
      throw new ForbiddenException(
        'Uploading a file for homework needs permission to hand homework in or to set it.',
      );
    }

    if (!file || !file.size) throw new BadRequestException('No file was sent.');

    const sniffed = sniffUpload(file.buffer);
    if (!sniffed) {
      throw new UnsupportedMediaTypeException(
        'Homework takes a photo (JPEG, PNG or WebP) or a PDF.',
      );
    }
    if (file.size > MAX_UPLOAD_BYTES[sniffed.kind]) {
      throw new PayloadTooLargeException(
        `A ${sniffed.kind === 'photo' ? 'photo' : 'PDF'} for homework is at most ` +
          `${MAX_UPLOAD_BYTES[sniffed.kind] / (1024 * 1024)} MB.`,
      );
    }

    let bytes = file.buffer;
    let width: number | null = null;
    let height: number | null = null;
    if (sniffed.kind === 'photo') {
      try {
        const clean = await cleanImage(file.buffer, sniffed.contentType);
        bytes = clean.bytes;
        width = clean.width;
        height = clean.height;
      } catch {
        throw new UnsupportedMediaTypeException('That file could not be read as a picture.');
      }
      if (bytes.byteLength > MAX_UPLOAD_BYTES.photo) {
        throw new PayloadTooLargeException('That photo is too large even once compressed.');
      }
    }

    const fileName = cleanFileName(file.originalname, sniffed.contentType);
    // Keyed by the uploader: the file has no homework yet, and the key is
    // never what decides who may read it.
    const key = objectKey(tenantId, 'homework', userId);
    let stored = false;

    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<HomeworkFileRow>(
          `INSERT INTO homework_file
             (tenant_id, uploader_user_id, kind, content_type, byte_size, file_name, object_key,
              width, height)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, kind, content_type, byte_size, file_name, width, height`,
          [
            tenantId,
            userId,
            sniffed.kind,
            sniffed.contentType,
            bytes.byteLength,
            fileName,
            key,
            width,
            height,
          ],
        );
        const row = rows[0];
        if (!row) throw new Error('homework_file insert returned no row');

        // The bytes inside the transaction: a failed put rolls the row back,
        // so no row ever names a file that did not fully arrive.
        await this.files.put(key, bytes, sniffed.contentType);
        stored = true;

        audit({
          action: 'homework_file.uploaded',
          entityType: 'homework_file',
          entityId: row.id,
          // Never the file's name: it is the pupil's words as much as their
          // answer is, and the audit trail is read by other people.
          summary:
            sniffed.kind === 'photo'
              ? 'A photo was uploaded for homework, its location and other metadata removed'
              : 'A PDF was uploaded for homework',
          after: { kind: sniffed.kind, contentType: sniffed.contentType, bytes: bytes.byteLength },
        });

        return { ...fileInfo(row), uploadId: row.id };
      });
    } catch (error) {
      // Stored, then the transaction failed after it: the row is gone, so the
      // bytes must be too. Best effort; an orphaned object names nothing.
      if (stored) await this.files.remove(key).catch(() => undefined);
      throw error;
    }
  }

  /** One file's bytes, for a reader the row it is attached to allows. 404 for every refusal. */
  async open(
    tenantId: string,
    userId: string,
    fileId: string,
  ): Promise<{ info: HomeworkFileInfo; object: ObjectStream }> {
    const missing = new NotFoundException('No such file.');
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<
        HomeworkFileRow & {
          object_key: string;
          uploader_user_id: string;
          purpose: 'attachment' | 'hand_in' | null;
          hand_in_id: string | null;
        }
      >(
        `SELECT id, kind, content_type, byte_size, file_name, width, height, object_key,
                uploader_user_id, purpose, hand_in_id
           FROM homework_file WHERE id = $1`,
        [fileId],
      );
      const found = rows[0];
      if (!found) return null;

      // Their own upload, attached or not.
      if (found.uploader_user_id === userId) return found;
      if (found.purpose === null) return null;

      if (found.purpose === 'hand_in') {
        // A hand-in's files go where the pupil's record goes.
        const params = [...filter.params, found.hand_in_id];
        const { rows: reach } = await client.query(
          `SELECT 1 FROM homework_hand_in i
             JOIN homework_submission sub ON sub.id = i.submission_id
             JOIN student s ON s.id = sub.student_id
            WHERE i.id = $${params.length} AND ${filter.sql}`,
          params,
        );
        return reach.length ? found : null;
      }

      // A teacher's attachment: whoever can see one of the homework it is on.
      const { rows: on } = await client.query<{
        homework_id: string;
        branch_id: string;
        section_id: string;
        set_by_user_id: string;
      }>(
        `SELECT h.id AS homework_id, h.branch_id, h.section_id, h.set_by_user_id
           FROM homework_attachment a JOIN homework h ON h.id = a.homework_id
          WHERE a.file_id = $1`,
        [fileId],
      );
      if (
        on.some(
          (h) =>
            h.set_by_user_id === userId ||
            placementWithin(scope, { branchId: h.branch_id, sectionId: h.section_id }),
        )
      ) {
        return found;
      }
      // A pupil or a guardian: a child in reach who sits in one of those
      // sections, or has handed in one of those pieces.
      const params = [...filter.params, on.map((h) => h.section_id), on.map((h) => h.homework_id)];
      const { rows: learner } = await client.query(
        `SELECT 1 FROM student s
          WHERE (s.section_id = ANY($${params.length - 1}::uuid[])
                 OR EXISTS (SELECT 1 FROM homework_submission sub
                             WHERE sub.student_id = s.id
                               AND sub.homework_id = ANY($${params.length}::uuid[])))
            AND ${filter.sql}
          LIMIT 1`,
        params,
      );
      return learner.length ? found : null;
    });

    if (!row) throw missing;
    // Belt and braces, as the student photo does: a key from another school
    // is a miss, whatever a row says.
    if (tenantOf(row.object_key) !== tenantId) throw missing;
    const object = await this.files.open(row.object_key);
    if (!object) throw missing;
    return { info: fileInfo(row), object };
  }
}
