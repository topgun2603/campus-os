import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { FileStore, StoredObject, tenantOf } from './storage.service';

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

  async get(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    // Not shaped like one of ours is a miss, the same answer the disk driver
    // gives for a key that escapes its root - and S3 is never asked.
    if (!tenantOf(key)) return null;

    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!response.Body) return null;
      const bytes = await response.Body.transformToByteArray();
      return {
        body: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        contentType: response.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      // A missing object is a miss, as on disk: a row restored from a backup
      // older than its file should cost one face, not the roster. The task
      // role holds s3:ListBucket so that a missing key comes back as
      // NoSuchKey (404) rather than AccessDenied (403), which is what lets
      // this tell "gone" from "not allowed".
      if (isMissing(error)) return null;

      // Anything else - throttling, a network fault, a role without the
      // permission - is not a missing photograph and must not look like one.
      this.logger.error(`Get of ${key} failed: ${describe(error)}`);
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

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
