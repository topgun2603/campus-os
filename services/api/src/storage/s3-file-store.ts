import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  GetObjectCommandOutput,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  neverSatisfiable,
  parseContentRange,
  rangeHeader,
  type RangeRequest,
} from './range';
import {
  FileStore,
  type ObjectStream,
  type StoredObject,
  tenantOf,
  type UnsatisfiableRange,
} from './storage.service';

/** Where the bucket is when nothing says otherwise. Every byte stays in India. */
export const DEFAULT_REGION = 'ap-south-1';

/**
 * Files in the uploads bucket.
 *
 * What a deployment uses, because a Fargate task's disk is thrown away every
 * time the task is replaced - which is every release. Chosen by StorageModule
 * whenever UPLOADS_BUCKET is set; nothing above FileStore knows which it got.
 *
 * NO CREDENTIALS HERE.
 *
 * The client is built with a region and nothing else, so it finds credentials
 * the way every AWS SDK does: environment, shared config, and on Fargate the
 * task role through the container credentials endpoint. Reading a key out of
 * the environment by name would be the first step to one being written into a
 * task definition, which ECS keeps forever.
 *
 * NO URLS HANDED OUT.
 *
 * Nothing here presigns. The bucket is private and stays private; every read
 * comes back through the API, which checks the caller's tenant and permission
 * on every request. A presigned URL is a credential that outlives the
 * permission that minted it, and a child's photograph is not something to
 * leave at an address that works for whoever has it for the next hour.
 *
 * THE TENANT IS THE FIRST SEGMENT.
 *
 * Every key is `<tenant>/<kind>/<owner>/<random>` (see objectKey), so a bucket
 * listing is partitioned by school and a lifecycle rule or an export can be
 * scoped to one. This driver refuses to write or read a key that does not
 * start with a tenant, rather than trusting every caller to have used
 * objectKey.
 */
export class S3FileStore extends FileStore {
  private readonly logger = new Logger('S3FileStore');

  constructor(
    private readonly bucket: string,
    private readonly client: S3Client = new S3Client({
      region: process.env['AWS_REGION'] ?? DEFAULT_REGION,
    }),
  ) {
    super();
    this.logger.log(`Files in s3://${bucket}`);
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    if (!tenantOf(key)) throw new Error('Refusing a key that does not begin with a tenant.');

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          // Encryption is the bucket's default (storage.tf), not a header
          // here, so there is one place that decides it.
        }),
      );
    } catch (error) {
      // The caller has not written its row yet, so failing here leaves nothing
      // claiming a file exists. 503 rather than 500: the request was fine and
      // the same request a moment later may well succeed.
      this.logger.error(`Put of ${key} failed: ${describe(error)}`);
      throw new ServiceUnavailableException('The file could not be stored. Nothing was saved; try again.');
    }

    return { key, contentType, bytes: body.byteLength };
  }

  open(key: string): Promise<ObjectStream | null>;
  open(key: string, range: RangeRequest | null): Promise<ObjectStream | UnsatisfiableRange | null>;
  async open(
    key: string,
    request: RangeRequest | null = null,
  ): Promise<ObjectStream | UnsatisfiableRange | null> {
    // Not shaped like one of ours is a miss, the same answer the disk driver
    // gives for a key that escapes its root - and S3 is never asked.
    if (!tenantOf(key)) return null;

    // S3 serves a backwards range whole rather than refusing it. Refused here
    // instead, so both drivers give a client the same answer.
    if (request && neverSatisfiable(request)) return this.unsatisfiable(key);

    try {
      /*
       * The range goes to S3 as asked, not resolved first.
       *
       * Resolving `bytes=-200` or `bytes=500-` needs the object's length, and
       * asking for it would be a HeadObject before every GetObject of every
       * seek. S3 resolves the header itself, clamps an end past the object as
       * we do, and says what it chose in Content-Range.
       */
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
          ...(request ? { Range: rangeHeader(request) } : {}),
        }),
      );
      if (!response.Body) return null;

      const contentType = response.ContentType ?? 'application/octet-stream';
      const served = parseContentRange(response.ContentRange);
      const size = served?.size ?? response.ContentLength ?? 0;

      return {
        body: asReadable(response.Body),
        contentType,
        size,
        range: served?.range ?? null,
        etag: response.ETag ?? `W/"${size.toString(36)}"`,
      };
    } catch (error) {
      // A missing object is a miss, as on disk: a row restored from a backup
      // older than its file should cost one face, not the roster. The task
      // role holds s3:ListBucket so that a missing key comes back as
      // NoSuchKey (404) rather than AccessDenied (403), which is what lets
      // this tell "gone" from "not allowed".
      if (isMissing(error)) return null;

      // 416 from S3: a start past the end. Its error carries no length, and
      // Content-Range on our 416 must, so this one case asks for it.
      if (request && isInvalidRange(error)) return this.unsatisfiable(key);

      // Anything else - throttling, a network fault, a role without the
      // permission - is not a missing photograph and must not look like one.
      this.logger.error(`Get of ${key} failed: ${describe(error)}`);
      throw new ServiceUnavailableException('The file store is not answering. Try again.');
    }
  }

  /** The object's length and type, and no bytes, for a 416. Null if it is not there. */
  private async unsatisfiable(key: string): Promise<UnsatisfiableRange | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return {
        unsatisfiable: true,
        size: head.ContentLength ?? 0,
        contentType: head.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      // HeadObject has no body to name the error in, so a missing key is
      // NotFound here rather than NoSuchKey.
      if (isMissing(error) || (error instanceof S3ServiceException && error.name === 'NotFound')) {
        return null;
      }
      this.logger.error(`Head of ${key} failed: ${describe(error)}`);
      throw new ServiceUnavailableException('The file store is not answering. Try again.');
    }
  }

  async remove(key: string): Promise<void> {
    if (!tenantOf(key)) return;
    // Versioned bucket: this writes a delete marker, and the bytes themselves
    // go when the noncurrent-version rule in storage.tf expires them. A
    // photograph removed by mistake can be got back for that long.
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/**
 * The object is not there - and only that.
 *
 * By name, not by status: NoSuchBucket is a 404 too, and a task pointed at a
 * misspelt bucket must fail loudly rather than serve every school a roster of
 * missing faces.
 */
function isMissing(error: unknown): boolean {
  return error instanceof S3ServiceException && error.name === 'NoSuchKey';
}

/** S3's 416: the range starts past the end of the object. */
function isInvalidRange(error: unknown): boolean {
  return error instanceof S3ServiceException && error.name === 'InvalidRange';
}

/**
 * The SDK's body as a Node stream.
 *
 * On Node it already is one - an IncomingMessage with the SDK's helpers mixed
 * in. The web-stream branch is for a runtime where it is not, and is never a
 * read into memory.
 */
function asReadable(body: NonNullable<GetObjectCommandOutput['Body']>): Readable {
  if (body instanceof Readable) return body;
  return Readable.fromWeb(body.transformToWebStream() as Parameters<typeof Readable.fromWeb>[0]);
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
