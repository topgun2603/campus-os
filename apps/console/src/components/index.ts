/**
 * Where the five screen states, the skeletons and the paged table used to be.
 *
 * S4-WEB-28 moved all of it onto `src/ui` - the states and the frame are
 * `ui/screen`, the skeletons `ui/skeleton`, the table `ui/data-table` - and
 * deleted the hand-rolled `Button`, `Pill` and `Select` once the last screen
 * that drew them had moved over. Nothing here draws anything any more.
 *
 * This file is only the old import path, kept so the screens that item did not
 * touch keep compiling: a screen that imports `Screen` from here gets the
 * `ui/` one. Nothing new imports from here, and a screen that is edited for any
 * other reason should switch its import to `../ui/index.js` while it is open.
 * When the last import goes, so does this file.
 */
export {
  Screen,
  EmptyPanel as EmptyState,
  ErrorState,
  NoPermissionState,
  OfflineBanner,
  TraceId,
  Skeleton,
  SkeletonRow,
  SkeletonKpi,
  SkeletonTable,
  SkeletonCards,
  LoadingLabel,
  DataTable,
  Pagination,
} from '../ui/index.js';

export type { ScreenProps, ScreenStatus, Wrote, Column, DataTableProps, Pager, Sort } from '../ui/index.js';
