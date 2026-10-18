export { StorageModule, chooseFileStore } from './storage.module';
export { FileStore, LocalFileStore, objectKey, tenantOf, etagFor } from './storage.service';
export { S3FileStore, DEFAULT_REGION } from './s3-file-store';
export type { StoredObject } from './storage.service';
