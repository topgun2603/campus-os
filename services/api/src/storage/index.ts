export { StorageModule, chooseFileStore } from './storage.module';
export { FileStore, LocalFileStore, objectKey, tenantOf } from './storage.service';
export { S3FileStore, DEFAULT_REGION } from './s3-file-store';
export { parseRange, resolveRange } from './range';
export {
  cleanFileName,
  cleanImage,
  MAX_IMAGE_EDGE,
  MAX_UPLOAD_BYTES,
  sniffUpload,
} from './clean-upload';
export type { CleanImage, SniffedType, UploadKind } from './clean-upload';
export type { ObjectStream, StoredObject, UnsatisfiableRange } from './storage.service';
export type { ByteRange, RangeRequest } from './range';
