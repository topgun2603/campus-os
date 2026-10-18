/**
 * The hand-rolled family, as much of it as is still rendered.
 *
 * S1-WEB-02 built this; S1-WEB-25 built `src/ui` beside it; S1-WEB-30 moved
 * the dashboard, the roster, the register, admissions and roles onto that
 * layer and deleted what nothing drew any more - the KPI card, the ink panel,
 * the data row and the module tile.
 *
 * What is left divides in two.
 *
 * `Button`, `Pill` and `Select` have an equivalent in `src/ui` and are still
 * here only because eight screens outside that item render them. Nothing new
 * should import these three: `ui/Button`, `ui/Badge` and `ui/Select` are the
 * ones the converted screens use, and the day the last of those eight moves
 * over, these go.
 *
 * `Screen`, the screen states, the skeletons and `DataTable` are not a second
 * family. `src/ui` has no answer to "which of the five states is this screen
 * in" or "how does this list page", and those are composition rather than
 * appearance. `DataTable` draws itself out of `src/ui` now.
 */
export { Button } from './Button.js';
export { Pill } from './Pill.js';
export {
  Skeleton,
  SkeletonRow,
  SkeletonKpi,
  SkeletonTable,
  SkeletonCards,
  LoadingLabel,
} from './Skeleton.js';
export {
  EmptyState,
  ErrorState,
  NoPermissionState,
  OfflineBanner,
  TraceId,
} from './ScreenState.js';
export { Screen } from './Screen.js';
export { DataTable, Pagination } from './DataTable.js';
export { Select } from './Select.js';

export type { ButtonProps, ButtonVariant } from './Button.js';
export type { PillTone } from './Pill.js';
export type { Wrote } from './ScreenState.js';
export type { ScreenProps, ScreenStatus } from './Screen.js';
export type { Column, DataTableProps, Pager, Sort } from './DataTable.js';
export type { SelectOption, SelectProps } from './Select.js';
