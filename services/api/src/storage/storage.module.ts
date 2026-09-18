import { Global, Module } from '@nestjs/common';
import { FileStore, LocalFileStore } from './storage.service';

/**
 * The file store, bound once.
 *
 * Global because more than one module will want it - the photograph is first,
 * certificates already render PDFs it should hold, and slice 3's LMS video is
 * the same interface with a much larger body. Binding the abstract class to the
 * local implementation here is the only line that changes when S1-INF-03 lands
 * the bucket.
 */
@Global()
@Module({
  providers: [{ provide: FileStore, useClass: LocalFileStore }],
  exports: [FileStore],
})
export class StorageModule {}
