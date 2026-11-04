import { Injectable, Logger, NotFoundException, UnauthorizedException, UnprocessableEntityException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import sharp from 'sharp';
import { PermissionService } from '../authz/permission.service';
import { UploadScanner } from '../chat/files/scanner';
import { registerJob, runJob } from '../common/job-runs';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { OpenTenant } from '../open/open-tenant';
import { cleanFileName, sniffUpload } from '../storage/clean-upload';
import { FileStore, objectKey } from '../storage/storage.service';
import { PURCHASE_MODULE } from './checkout.service';

/** What a shop's counter copes with, and the same figure the database holds. */
export const MAX_PRINT_BYTES = 50 * 1024 * 1024;
/** A file nobody put on an order goes after a day. */
const STAGED_HOURS = 24;
const BATCH = 200;

export interface PrintFileView {
  id: string;
  name: string;
  kind: 'document' | 'image';
  pages: number | null;
  bytes: number;
}

/**
 * The pages of a PDF, read by the same library the buyer's browser used. The count is
 * what the job is priced on, so it is read here and never taken from the page. Null for
 * a file with a password or one that cannot be opened: neither can be printed by a shop.
 *
 * Through `Function`, because this package compiles to CommonJS and the library is ESM.
 */
const loadPdf = new Function('s', 'return import(s)') as (s: string) => Promise<{ getDocument: (o: Record<string, unknown>) => { promise: Promise<{ numPages: number; destroy: () => Promise<void> }> } }>;

export async function pdfPages(bytes: Buffer): Promise<number | null> {
  try {
    const pdfjs = await loadPdf('pdfjs-dist/legacy/build/pdf.mjs');
    // Nothing in a buyer's file is evaluated, and nothing is drawn.
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
    const doc = await Promise.race([task.promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('too slow')), 20_000).unref())]);
    const pages = doc.numPages;
    await doc.destroy();
    return pages > 0 ? pages : null;
  } catch {
    return null;
  }
}

const field = (message: string) => new UnprocessableEntityException({ statusCode: 422, message, field: 'file' });

/**
 * A buyer's file on its way to a shop (S4-MKT-08). Scanned and read here before it is
 * kept. The bytes never leave except through `openForShop`, on a paid order of that
 * shop's, and they are deleted on a date the row carries.
 */
@Injectable()
export class PrintFilesService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(PrintFilesService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
    private readonly scanner: UploadScanner,
    private readonly open: OpenTenant,
    private readonly permissions: PermissionService,
  ) {}

  onApplicationBootstrap(): void {
    const every = Number(process.env['PRINT_FILE_SWEEP_MS'] ?? 3_600_000);
    if (!process.env['DATABASE_URL'] || !(every > 0)) return;
    registerJob('print_files', 'Print file retention', every);
    this.timer = setInterval(() => void runJob('print_files', () => this.sweep()), every);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Takes a file from a buyer. Nothing is kept if it fails any check. */
  async upload(file: { buffer: Buffer; originalname: string; size: number } | undefined): Promise<PrintFileView> {
    const context = currentContext();
    if (!context?.userId || !context.tenantId) throw new UnauthorizedException();
    const { tenantId, userId } = context;
    const opened = await this.open.ids();
    const shopper = opened.tenantId === tenantId;
    if (!shopper) {
      const allowed = await this.permissions.isAllowed({ tenantId, userId, module: PURCHASE_MODULE, level: 'W', unscoped: true });
      if (!allowed) throw new ForbiddenException('Your role does not allow this.');
    }
    if (!file?.buffer?.length) throw field('Choose a file to print.');
    if (file.size > MAX_PRINT_BYTES) throw field('That file is over 50 MB. Compress it, or take it to the shop on a pen drive.');

    const sniffed = sniffUpload(file.buffer);
    if (!sniffed) throw field('Send a PDF or a photo. Save a Word, PowerPoint or Excel file as a PDF first.');
    let pages: number | null = null;
    if (sniffed.contentType === 'application/pdf') {
      pages = await pdfPages(file.buffer);
      if (pages === null) throw field('That PDF could not be opened. If it has a password, remove it and send it again.');
    } else {
      try {
        // Kept as it came, for the print's quality; only proved to be a picture.
        await sharp(file.buffer, { limitInputPixels: 200_000_000, failOn: 'error' }).metadata();
      } catch {
        throw field('That file could not be opened as a picture.');
      }
    }
    const fileName = cleanFileName(file.originalname, sniffed.contentType);
    // A document is scanned, as chat's are. A picture has no macros to find: it was proved by decoding it above.
    const scan = sniffed.contentType === 'application/pdf' ? await this.scanner.scan({ bytes: file.buffer, contentType: sniffed.contentType, fileName }) : { verdict: 'clean' as const, scanner: 'decoded', detail: 'a picture' };
    if (scan.verdict === 'infected') {
      this.logger.warn(`A print file was refused by ${scan.scanner}`);
      throw field('That file was refused because it may be unsafe, such as a PDF with scripts in it. Save it again as a plain PDF.');
    }
    if (scan.verdict !== 'clean') throw field('That file could not be checked, so it cannot be sent. Save it again and retry.');

    const id = await this.db.mutateAsTenant({ ...context, tenantId }, async (client, audit) => {
      let branchId = opened.branchId;
      if (!shopper) {
        const { rows } = await client.query<{ id: string }>("SELECT id FROM branch WHERE status = 'active' ORDER BY created_at, id LIMIT 1");
        if (!rows[0]) throw new ServiceUnavailableException('This school has no campus to file it under.');
        branchId = rows[0].id;
      }
      const key = objectKey(tenantId, 'print', userId);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO print_file (tenant_id, branch_id, uploaded_by, object_key, file_name, content_type, byte_size, page_count, scanner, delete_after)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + make_interval(hours => $10)) RETURNING id`,
        [tenantId, branchId, userId, key, fileName, sniffed.contentType, file.size, pages, scan.scanner, STAGED_HOURS],
      );
      const fileId = (rows[0] as { id: string }).id;
      // Inside the transaction: a store that fails leaves no row pointing at nothing.
      await this.files.put(key, file.buffer, sniffed.contentType);
      // A buyer's document: its name and length, and nothing of what is in it.
      audit({ action: 'print_file.uploaded', entityType: 'print_file', entityId: fileId, branchId, summary: 'A file was sent to be printed', after: { fileName, pages, bytes: file.size, scanner: scan.scanner } });
      return fileId;
    });
    return { id, name: fileName, kind: sniffed.kind === 'pdf' ? 'document' : 'image', pages, bytes: file.size };
  }

  /**
   * The bytes, for the shop on a paid order of its own. Any other answer is the same 404,
   * so a shop learns nothing about an order that is not its to read.
   */
  async openForShop(schoolId: string, vendorId: string, orderId: string, fileId: string, actorLabel: string) {
    const context = currentContext();
    const row = await this.db.mutateAsTenant({ ...context, tenantId: schoolId, actorLabel }, async (client, audit) => {
      const { rows } = await client.query<{ object_key: string; file_name: string; content_type: string; page_count: number | null; branch_id: string }>(
        `SELECT f.object_key, f.file_name, f.content_type, f.page_count, o.branch_id
           FROM print_file f
           JOIN store_order o ON o.id = f.order_id
          WHERE f.id = $1 AND f.order_id = $2 AND o.vendor_id = $3
            AND o.status IN ('paid', 'accepted', 'ready_for_pickup', 'shipped', 'delivered', 'collected')
            AND f.delete_after > now()`,
        [fileId, orderId, vendorId],
      );
      const found = rows[0];
      if (!found) {
        audit({ action: 'print_file.open_refused', entityType: 'print_file', entityId: fileId, summary: 'A shop asked for a file it may not open yet' });
        return null;
      }
      audit({ action: 'print_file.opened', entityType: 'print_file', entityId: fileId, branchId: found.branch_id, summary: `${actorLabel} opened a file to print`, after: { fileName: found.file_name, pages: found.page_count, orderId } });
      return found;
    });
    if (!row) throw new NotFoundException('No such file.');
    const object = await this.files.open(row.object_key);
    if (!object) throw new NotFoundException('That file has been deleted.');
    return { object, fileName: row.file_name, contentType: row.content_type };
  }

  /** Every tenant that can hold print files: the open tenant and any school that has bought. */
  private async tenants(): Promise<string[]> {
    const platformId = await this.db.platformTenantId();
    const { tenantId: openId } = await this.open.ids();
    if (!platformId) return [openId];
    const schools = await this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM app_platform_school_roster()');
      return rows.map((r) => r.id);
    });
    return [openId, ...schools];
  }

  /** Deletes what is past its date, bytes and row together. A failed removal rolls back and is tried again. */
  async sweep(): Promise<{ deleted: number; failedTenants: number }> {
    let deleted = 0;
    let failedTenants = 0;
    for (const tenantId of await this.tenants()) {
      try {
        for (;;) {
          const n = await this.sweepBatch(tenantId);
          deleted += n;
          if (n < BATCH) break;
        }
      } catch (error) {
        failedTenants += 1;
        this.logger.error(`Print files in ${tenantId} were not swept: ${(error as Error).message}`);
      }
    }
    return { deleted, failedTenants };
  }

  private async sweepBatch(tenantId: string): Promise<number> {
    const { rows: any } = await this.db.withTenant(tenantId, (client) => client.query('SELECT 1 FROM print_file WHERE delete_after <= now() LIMIT 1'));
    if (!any.length) return 0;
    return this.db.mutateAsTenant({ tenantId, actorLabel: 'System: print file retention' }, async (client, audit) => {
      const { rows } = await client.query<{ id: string; object_key: string; file_name: string; page_count: number | null; branch_id: string; state: string }>(
        `DELETE FROM print_file WHERE id IN (
           SELECT id FROM print_file WHERE delete_after <= now() ORDER BY delete_after LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
         RETURNING id, object_key, file_name, page_count, branch_id, state`,
      );
      for (const row of rows) {
        await this.files.remove(row.object_key);
        audit({ action: 'print_file.swept', entityType: 'print_file', entityId: row.id, branchId: row.branch_id, summary: 'A print file was deleted on its date', reason: 'retention', before: { fileName: row.file_name, pages: row.page_count, state: row.state } });
      }
      if (!rows.length) audit({ action: 'print_file.sweep_empty', entityType: 'print_file', entityId: tenantId, summary: 'Another sweep took them first' });
      return rows.length;
    });
  }
}
