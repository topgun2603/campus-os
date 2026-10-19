export { StorageModule, chooseFileStore } from './storage.module';
export { FileStore, LocalFileStore, objectKey, tenantOf } from './storage.service';
export { S3FileStore, DEFAULT_REGION } from './s3-file-store';
export { parseRange, resolveRange } from './range';
export type { ObjectStream, StoredObject, UnsatisfiableRange } from './storage.service';
export type { ByteRange, RangeRequest } from './range';
