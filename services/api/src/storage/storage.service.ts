import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';

/**
 * Where files live.
 *
 * The first thing in this application that stores bytes. Everything until now
 * was rows, and rows go in Postgres; a photograph does not - see the comment in
 * 0025 for why a school's nineteen hundred faces must not be in the backup of
 * its fee ledger.
 *
 * One interface, two implementations, and only the local one exists today.
 * S1-INF-03 provisions the bucket and the second implementation is a dozen
 * lines against it; the point of the interface is that nothing above this file
 * learns which one it is talking to. `infra/dev/storage.tf` already describes
 * the bucket, versioned with public access blocked, and comments it as "a
 * bucket holding children's records" - which is exactly what this is.
 */
export interface StoredObject {
  key: string;
  contentType: string;
  bytes: number;
}

export abstract class FileStore {
  abstract put(key: string, body: Buffer, contentType: string): Promise<StoredObject>;
  abstract get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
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
 * Development and single-node deployments. It is deliberately not clever: no
 * streaming, no ranges, no cache headers, because the thing above it is a
 * 40 KB photograph and the thing below it will be S3 before any of that
 * matters.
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
    // still round-trips one. S3 carries this natively and this line goes away.
    await writeFile(`${path}.type`, contentType, 'utf8');

    return { key, contentType, bytes: body.byteLength };
  }

  async get(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    const path = this.pathFor(key);
    if (!path) return null;

    try {
      const [body, contentType] = await Promise.all([
        readFile(path),
        readFile(`${path}.type`, 'utf8'),
      ]);
      return { body, contentType: contentType.trim() };
    } catch {
      // A missing object is not an error here. The row that named it may have
      // been restored from a backup taken before the file was written, and a
      // roster that fails to load because one photograph is gone is worse than
      // a roster with one face missing.
      return null;
    }
  }

  async remove(key: string): Promise<void> {
    const path = this.pathFor(key);
    if (!path) return;
    await rm(path, { force: true });
    await rm(`${path}.type`, { force: true });
  }
}

/** A weak ETag over the bytes, so a browser can skip a photograph it holds. */
export function etagFor(body: Buffer): string {
  return `W/"${createHash('sha1').update(body).digest('base64url')}"`;
}
