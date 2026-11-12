/**
 * The shadcn layer.
 *
 * Radix primitives plus Tailwind classes, where every class points at a design
 * token through `theme.css`. Two rules keep this from becoming a second design
 * system beside `packages/tokens`:
 *
 *   No literal values. A colour, radius or shadow that is not a token is a
 *   value the Flutter apps do not have, because tokens.json generates their
 *   ThemeExtension from the same file.
 *
 *   No new vocabulary. If a component needs a tone the system has not named,
 *   the tone goes in tokens.json first and the component uses it second.
 */
export { Button, buttonVariants } from './button.js';
export type { ButtonProps } from './button.js';

export { Input, Textarea, Label, Hint, Field } from './input.js';
export { Checkbox } from './checkbox.js';

export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  SectionLabel,
  RECORD_CARD,
} from './card.js';
export type { CardProps } from './card.js';

export { Badge, ModuleTag } from './badge.js';
export type { BadgeProps } from './badge.js';

export { Avatar, StatusDot, initialsOf, washFor } from './avatar.js';

export { InkPanel } from './ink-panel.js';
export type { InkPanelKind } from './ink-panel.js';

export { StatTile } from './stat.js';

export { ConfirmDelete } from './confirm-delete.js';
export type { StatTint } from './stat.js';

export {
  Dialog,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './dialog.js';

export {
  Select,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
} from './select.js';
export type { SelectOption, SelectOptionGroup } from './select.js';

export {
  TableWrapper,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  CellStack,
  RowActions,
  RowAction,
} from './table.js';

// The owner's reference look (S4-WEB-20): tinted cards, charts, side lists and
// a whole-screen empty state. Every colour is a `tint.*` token by name.
export { TINTS, tintRail, tintWash, tintSolid, tintInk, tintStroke, tintCard, tintEdge } from './tint.js';
export type { Tint } from './tint.js';
export { StatCard, StatRow } from './stat-card.js';
export type { StatDelta } from './stat-card.js';
export { ChartCard, Legend, DonutChart, RingGauge, BarChart, FunnelChart } from './charts.js';
export type { Segment, BarSeries } from './charts.js';
export { NoticeList, EventList, DateChip, ListCard } from './lists.js';
export type { Notice, UpcomingEvent } from './lists.js';
export { EmptyState } from './empty-state.js';
export { Skeleton, StatCardSkeleton, ChartCardSkeleton } from './skeleton.js';

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './dropdown-menu.js';
export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetTitle, SheetDescription } from './sheet.js';

// The five screen states, the skeletons that mirror each layout, and the
// server-paged table (S4-WEB-28): what `components/` held, on this layer.
export { Screen, EmptyPanel, ErrorState, NoPermissionState, OfflineBanner, TraceId } from './screen.js';
export type { ScreenProps, ScreenStatus, Wrote } from './screen.js';
export { SkeletonRow, SkeletonTable, SkeletonCards, SkeletonKpi, LoadingLabel } from './skeleton.js';
export { DataTable, Pagination, pageWindow } from './data-table.js';
export { FilterPills, PAGE_SIZES, SearchBox, istDay, usePaged, withinDays } from './list-tools.js';
export type { Column, DataTableProps, DataView, Pager, Sort } from './data-table.js';
export { Tabs, TabsList, TabsTrigger, TabsContent } from './tabs.js';

// Calendars (S4-WEB-27): the month calendar, the popover and the date picker
// that replaces every native date input.
export { Calendar, dayToDate, dateToDay } from './calendar.js';
export type { DayButtonProps } from './calendar.js';
export { Popover } from './popover.js';
export { DatePicker } from './date-picker.js';
export { DateInput, DateTimeInput, MonthInput, TimeInput, parseDateTime, parseDay, parseMonth, parseTime } from './date-inputs.js';
