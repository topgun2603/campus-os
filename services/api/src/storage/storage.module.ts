import { Global, Module } from '@nestjs/common';
import { S3FileStore } from './s3-file-store';
import { FileStore, LocalFileStore } from './storage.service';

/**
 * The file store for this process: the bucket if there is one, the disk if
 * there is not.
 *
 * UPLOADS_BUCKET set - as both Terraform roots set it on the task - means S3,
 * because a Fargate task's disk does not survive the task. Unset means
 * STORAGE_DIR on this machine, so a laptop needs no AWS account, no
 * credentials and no network to upload a photograph.
 *
 * Decided once, when the application is built, and never per request: a
 * process that wrote some files to disk and some to S3 would be a process
 * whose rows point at two places.
 *
 * Global because more than one module wants it - student photographs, the
 * LMS library's media, and certificates next.
 */
export function chooseFileStore(env: NodeJS.ProcessEnv = process.env): FileStore {
  const bucket = env['UPLOADS_BUCKET']?.trim();
  return bucket ? new S3FileStore(bucket) : new LocalFileStore();
}

@Global()
@Module({
  providers: [{ provide: FileStore, useFactory: () => chooseFileStore() }],
  exports: [FileStore],
})
export class StorageModule {}
