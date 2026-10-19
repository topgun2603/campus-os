import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { Injectable, Logger } from '@nestjs/common';
import { ByteRange, RangeRequest, resolveRange } from './range';

/**
 * Where files live.
 *
 * The first thing in this application that stores bytes. Everything until now
 * was rows, and rows go in Postgres; a photograph does not - see the comment in
 * 0026 for why a school's nineteen hundred faces must not be in the backup of
 * its fee ledger.
 *
 * One interface, two implementations: LocalFileStore below, on this machine's
 * disk, and S3FileStore in s3-file-store.ts, in the uploads bucket that each
 * Terraform root's storage.tf describes - versioned, encrypted, public access
 * blocked. StorageModule picks one from UPLOADS_BUCKET; nothing above this
 * file learns which one it is talking to.
 */
export interface StoredObject {
  key: string;
  contentType: string;
  bytes: number;
}

/**
 * An object being read: a stream, never a Buffer of the whole thing.
 *
 * A 40 KB photograph would not notice the difference. A 300 MB lesson video
 * read by thirty students at once is nine gigabytes of heap if each read is a
 * Buffer, and a few socket buffers if each is a stream. S3-API-05.
 */
export interface ObjectStream {
  /** The bytes of `range`, or of the whole object when range is null. Read it or destroy it. */
  body: Readable;
  contentType: string;
  /** The whole object's length, whatever part of it `body` holds. */
  size: number;
  range: ByteRange | null;
  /** A validator for the object, so a browser can skip what it already holds. */
  etag: string;
}

/** A range that names no byte of the object - `bytes=99999-` of a 1 KB file. HTTP 416. */
export interface UnsatisfiableRange {
  unsatisfiable: true;
  size: number;
  contentType: string;
}

export abstract class FileStore {
  abstract put(key: string, body: Buffer, contentType: string): Promise<StoredObject>;

  /**
   * The object as a stream, or null when there is no such object.
   *
   * With a range, only those bytes are read from the store - not read whole
   * and sliced. A missing object is null and never an error: the row that
   * named it may have been restored from a backup older than the file.
   */
  abstract open(key: string): Promise<ObjectStream | null>;
  abstract open(
    key: string,
    range: RangeRequest | null,
  ): Promise<ObjectStream | UnsatisfiableRange | null>;

  abstract remove(key: string): Promise<void>;
}

/**
 * The key for one object, always beginning with the tenant.
 *
 * A key that starts with the school means a key that leaked into a log cannot
 * be turned into another school's object by editing the last path segment -
 * the read path checks the tenant prefix before it opens anything, and a
 * mismatch is a miss rather than a file.
 *
 * The random segment is not security; row level security and the prefix check
 * are. It exists so that replacing a photograph writes a new object rather than
 * overwriting one a cached page may still be serving.
 */
export function objectKey(tenantId: string, kind: string, ownerId: string): string {
  return `${tenantId}/${kind}/${ownerId}/${randomUUID()}`;
}

/** The tenant a key belongs to, or null if it is not shaped like one of ours. */
export function tenantOf(key: string): string | null {
  const [tenant] = key.split('/');
  return tenant && /^[0-9a-f-]{36}$/i.test(tenant) ? tenant : null;
}

/**
 * Files on this machine's disk.
 *
 * Development only - whenever UPLOADS_BUCKET is unset. Never what a Fargate
 * task uses: that disk is gone when the task is replaced. It streams all the
 * same, so that a range request on a laptop is the same code path, and the same
 * memory, as one in production.
 */
@Injectable()
export class LocalFileStore extends FileStore {
  private readonly logger = new Logger('LocalFileStore');
  private readonly root: string;

  constructor() {
    super();
    this.root = resolve(process.env['STORAGE_DIR'] ?? join(process.cwd(), '.storage'));
    this.logger.log(`Files under ${this.root}`);
  }

  /**
   * Resolves a key to a path, and refuses anything that escapes the root.
   *
   * A key reaches this from a database column, and a column is a place a bug
   * can put `../../etc/passwd` as easily as a uuid. Normalising and then
   * checking the prefix is the whole defence, and it is cheap enough to do on
   * every call rather than trusting the writer.
   */
  private pathFor(key: string): string | null {
    const full = resolve(this.root, normalize(key));
    return full === this.root || full.startsWith(this.root + sep) ? full : null;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const path = this.pathFor(key);
    if (!path) throw new Error('Refusing a key that leaves the store.');

    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
    // The type beside the bytes, so a store that has no metadata of its own
    // still round-trips one. S3 carries this natively.
    await writeFile(`${path}.type`, contentType, 'utf8');

    return { key, contentType, bytes: body.byteLength };
  }

  open(key: string): Promise<ObjectStream | null>;
  open(key: string, range: RangeRequest | null): Promise<ObjectStream | UnsatisfiableRange | null>;
  async open(
    key: string,
    request: RangeRequest | null = null,
  ): Promise<ObjectStream | UnsatisfiableRange | null> {
    const path = this.pathFor(key);
    if (!path) return null;

    let size: number;
    let mtime: number;
    let contentType: string;
    try {
      const [info, type] = await Promise.all([stat(path), readFile(`${path}.type`, 'utf8')]);
      if (!info.isFile()) return null;
      size = info.size;
      mtime = info.mtimeMs;
      contentType = type.trim();
    } catch {
      // A missing object is not an error here. A roster that fails to load
      // because one photograph is gone is worse than one with a face missing.
      return null;
    }

    let range: ByteRange | null = null;
    if (request) {
      const resolved = resolveRange(request, size);
      if (resolved === 'unsatisfiable') return { unsatisfiable: true, size, contentType };
      range = resolved;
    }

    // Both ends inclusive, as createReadStream and Content-Range both count.
    const body = createReadStream(path, range ?? {});
    try {
      // Opened, not merely asked for: a file removed since the stat is a miss
      // here rather than an error halfway through a reply.
      await once(body, 'ready');
    } catch {
      body.destroy();
      return null;
    }

    return {
      body,
      contentType,
      size,
      range,
      // Keys are never rewritten - a replacement is a new key - so length and
      // time of writing identify the bytes without reading them.
      etag: `W/"${size.toString(36)}-${Math.trunc(mtime).toString(36)}"`,
    };
  }

  async remove(key: string): Promise<void> {
    const path = this.pathFor(key);
    if (!path) return;
    await rm(path, { force: true });
    await rm(`${path}.type`, { force: true });
  }
}
