import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Badge,
  DataTable,
  OfflineBanner,
  Screen,
  Skeleton,
  SkeletonTable,
} from "../ui/index.js";
import type { Column, ScreenStatus } from "../ui/index.js";
import { cn } from "../lib/cn.js";
import { useTenant } from "../shell/tenant-context.js";
import { useStrings } from "../i18n/context.js";
import type { Strings } from "../i18n/strings.js";
import { FinanceError } from "./finance.source.js";
import type {
  CollectionSummary,
  FinanceScope,
  FinanceSource,
  OutstandingPage,
  OutstandingRow,
  OutstandingSort,
  SettlementSummary,
} from "./finance.source.js";

/**
 * Money, in three questions.
 *
 * "What came in", "who still owes", and "what has actually reached the
 * school's bank". The API answers them separately because they are asked at
 * different moments by different people, and this screen keeps them
 * separate for a second reason: they fail separately. A settlements call
 * that times out must not take down the outstanding list an accounts clerk
 * works from all day, so each panel carries its own five states and its own
 * retry rather than one retry that re-runs all three.
 *
 * The campus and the year come from the shell, not from pickers of this
 * screen's own. There is already a branch selector and a term selector in
 * the header, and a second pair here would be two controls that mean the
 * same thing and disagree - the reader would have no way to tell which one
 * the number obeyed.
 *
 * What is deliberately not here: a default-risk score. The item's title asks
 * for one and there is no model - `S4-AI-03` builds it. Days overdue is a
 * fact and is shown as one; a column called "risk" holding a number
 * somebody invented is the worst kind of number, because it looks like it
 * came from somewhere. `docs/design/README.md` records the gap.
 */
const PAGE_SIZE = 10;

/*
 * Three panels: the donut and the settlement figures side by side, the
 * outstanding list underneath at full width. The list is the working
 * surface - somebody sits in it all day - so it gets the room, and the two
 * summaries are the glance above it.
 */
const PANEL =
  "flex min-w-0 flex-col gap-[var(--cos-space-tight)] rounded-card border border-border " +
  "bg-card p-[var(--cos-space-loose)]";
const PANEL_TITLE = "m-0 text-[var(--cos-color-text-faint)]";

export interface FinanceScreenProps {
  source: FinanceSource;
}

export function FinanceScreen({ source }: FinanceScreenProps) {
  const { user, branch, term } = useTenant();
  const t = useStrings();

  const scope = useMemo<FinanceScope>(
    () => ({
      ...(branch ? { branchId: branch.id } : {}),
      ...(term?.academicYear ? { academicYear: term.academicYear } : {}),
    }),
    [branch, term],
  );
  const offlineSince = useOfflineSince();

  return (
    <div className="flex flex-col gap-[var(--cos-space-section)]">
      <header>
        <h1 className="m-0 cos-type-page-title">{t.finance.title}</h1>
        <p className="mt-1 mb-0 text-muted-foreground cos-type-body">
          {t.finance.scope(
            branch?.name ?? t.finance.everyCampus,
            term?.academicYear ?? "—",
          )}
        </p>
      </header>

      {/*
        One banner for the screen rather than one per panel: the connection
        is the browser's, not a panel's, and three identical banners would
        read as three problems. Each panel keeps whatever it last loaded
        underneath, and this screen writes nothing, so nothing is queued.
      */}
      {offlineSince ? <OfflineBanner since={offlineSince} queued={0} /> : null}

      {/* 320px is the narrowest a donut and its figures share a row; under
          it the two summaries stack, so a phone never scrolls sideways. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-[var(--cos-space-base)]">
        <Collection source={source} scope={scope} roles={user.roles} />
        <Settlements source={source} scope={scope} roles={user.roles} />
      </div>

      <Outstanding source={source} scope={scope} roles={user.roles} />
    </div>
  );
}

/**
 * When the connection dropped, or null while there is one.
 *
 * The figures on screen are no newer than that moment, which is what the
 * banner's timestamp has to say.
 */
function useOfflineSince(): Date | null {
  const [since, setSince] = useState<Date | null>(() =>
    isOffline() ? new Date() : null,
  );
  useEffect(() => {
    const down = () => setSince((was) => was ?? new Date());
    const back = () => setSince(null);
    window.addEventListener("offline", down);
    window.addEventListener("online", back);
    return () => {
      window.removeEventListener("offline", down);
      window.removeEventListener("online", back);
    };
  }, []);
  return since;
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

// ------------------------------------------------------------- collection

function Collection({
  source,
  scope,
  roles,
}: {
  source: FinanceSource;
  scope: FinanceScope;
  roles: readonly string[];
}) {
  const t = useStrings();
  const [data, setData] = useState<CollectionSummary | null>(null);
  const [failure, setFailure] = useState<number | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .collection(scope)
      .then(setData)
      .catch((error: unknown) => {
        setData(null);
        setFailure(error instanceof FinanceError ? error.status : 0);
      });
  }, [source, scope]);

  useEffect(load, [load]);

  return (
    <section className={PANEL} aria-labelledby="finance-collection">
      <h2
        id="finance-collection"
        className={cn("cos-type-section-label", PANEL_TITLE)}
      >
        {t.finance.collectionTitle}
      </h2>
      <Screen
        status={panelStatus({
          t,
          data,
          failure,
          roles,
          onRetry: load,
          what: t.finance.failedCollection,
        })}
        skeleton={
          <div className={DONUT}>
            <Skeleton className="size-[148px] shrink-0 rounded-pill" />
            <div className={LEGEND}>
              <Skeleton width="70%" height={12} />
              <Skeleton width="60%" height={12} />
              <Skeleton width="64%" height={12} />
            </div>
          </div>
        }
      >
        {data ? <CollectionDonut summary={data} t={t} /> : null}
      </Screen>
    </section>
  );
}

/**
 * The donut.
 *
 * Hand-drawn SVG, like the dashboard's bars and for the same reason: one
 * arc with a fixed range does not need a charting library, and the smallest
 * one is larger than this screen.
 *
 * Three things it has to get right. The figures sit beside it, because a
 * donut on its own is decoration - nobody reads a percentage off an arc.
 * It carries its claim as an aria-label, because a screen reader cannot
 * read an arc at all. And a school that has billed nothing gets a complete
 * grey ring saying so, rather than an invisible arc that looks like a chart
 * that failed to draw.
 */
/** The ring beside its figures; the skeleton draws the same frame. */
const DONUT = "flex flex-wrap items-center gap-[var(--cos-space-loose)]";
const LEGEND = "m-0 flex min-w-0 flex-1 basis-[220px] flex-col gap-1.5";

export function CollectionDonut({
  summary,
  t,
}: {
  summary: CollectionSummary;
  t: Strings;
}) {
  const nothingBilled = summary.billed.paise === 0;
  const percent = Math.max(0, Math.min(100, summary.collectedPercent));

  // r is chosen so the circumference is a round number to reason about;
  // the dash is then just the percentage of it.
  const r = 54;
  const circumference = 2 * Math.PI * r;
  const filled = (percent / 100) * circumference;

  return (
    <div className={DONUT}>
      <svg
        className="size-[148px] flex-none"
        viewBox="0 0 140 140"
        role="img"
        aria-label={
          nothingBilled
            ? t.finance.nothingBilled
            : t.finance.donutLabel(
                percent,
                summary.collected.display,
                summary.billed.display,
              )
        }
      >
        {/* The whole of what was billed. */}
        <circle
          className="stroke-[var(--cos-color-border-hairline)]"
          cx="70"
          cy="70"
          r={r}
          fill="none"
          strokeWidth="16"
        />
        {nothingBilled ? null : (
          <motion.circle
            data-arc="collected"
            className="stroke-primary"
            cx="70"
            cy="70"
            r={r}
            fill="none"
            strokeWidth="16"
            strokeLinecap="round"
            // Twelve o'clock, clockwise: a ring that starts at three
            // o'clock reads as three-quarters full when it is half.
            transform="rotate(-90 70 70)"
            strokeDasharray={circumference}
            /*
             * The offset is on the element and again in `animate`, and both
             * are needed.
             *
             * With `initial` set to a full offset the first paint drew an
             * empty ring with "72.4%" in the middle - a chart that looks
             * like it failed until an animation frame rescues it. Dropping
             * `initial` was worse: nothing rendered the attribute at all,
             * so the ring defaulted to offset 0 and drew *complete*, which
             * reads as every rupee collected.
             *
             * The attribute makes the server-rendered ring correct; the
             * animate target is the same value, so nothing moves on
             * arrival and the ring still animates when somebody switches
             * campus or the figures reload. Both found by rendering it.
             */
            strokeDashoffset={circumference - filled}
            animate={{ strokeDashoffset: circumference - filled }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          />
        )}
        {/*
          Set in the SVG rather than beside it: the percentage belongs in the
          hole, and a number floating next to a ring is a caption, not a
          reading. Size and weight come from cos-type-metric, because a type
          style is four values that travel together; only the fill and the
          figures are set beside it.
        */}
        <text
          className="fill-[var(--cos-color-text-primary)] tabular-nums cos-type-metric"
          x="70"
          y="70"
          textAnchor="middle"
          dominantBaseline="central"
        >
          {nothingBilled ? "—" : `${percent.toFixed(1)}%`}
        </text>
      </svg>

      {/*
        The figures, which are the part anybody acts on. Tabular, so billed
        and collected line up under one another the way a ledger does.
      */}
      <dl className={LEGEND}>
        <Figure
          label={t.finance.billed}
          value={summary.billed.display}
          tone="billed"
        />
        <Figure
          label={t.finance.collected}
          value={summary.collected.display}
          tone="collected"
        />
        <Figure
          label={t.finance.outstanding}
          value={summary.outstanding.display}
          tone="outstanding"
        />
        <div className="pl-[calc(var(--cos-space-tight)+3px)] text-[var(--cos-color-text-faint)] cos-type-meta">
          {nothingBilled
            ? t.finance.nothingBilled
            : t.finance.invoiceCount(summary.invoices, summary.academicYear)}
        </div>
      </dl>
    </div>
  );
}

/*
 * The swatch is the link between the figure and the arc. Only the two the
 * ring is actually divided into get one; billed is the whole ring.
 */
const SWATCH: Record<string, string> = {
  billed: "border-l-transparent",
  collected: "border-l-primary",
  outstanding: "border-l-border-strong",
};

function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div
      className={cn(
        "flex items-baseline justify-between gap-[var(--cos-space-base)] border-l-[3px] pl-[var(--cos-space-tight)]",
        SWATCH[tone] ?? "border-l-transparent",
      )}
      data-tone={tone}
    >
      <dt className="m-0 text-muted-foreground cos-type-meta">{label}</dt>
      <dd className="m-0 text-foreground tabular-nums cos-type-row-title">
        {value}
      </dd>
    </div>
  );
}

// ------------------------------------------------------------ settlements

function Settlements({
  source,
  scope,
  roles,
}: {
  source: FinanceSource;
  scope: FinanceScope;
  roles: readonly string[];
}) {
  const t = useStrings();
  const [data, setData] = useState<SettlementSummary | null>(null);
  const [failure, setFailure] = useState<number | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    source
      .settlements(scope)
      .then(setData)
      .catch((error: unknown) => {
        setData(null);
        setFailure(error instanceof FinanceError ? error.status : 0);
      });
  }, [source, scope]);

  useEffect(load, [load]);

  return (
    <section className={PANEL} aria-labelledby="finance-settlements">
      <h2
        id="finance-settlements"
        className={cn("cos-type-section-label", PANEL_TITLE)}
      >
        {t.finance.settlementsTitle}
      </h2>
      <Screen
        status={panelStatus({
          t,
          data,
          failure,
          roles,
          onRetry: load,
          what: t.finance.failedSettlements,
        })}
        skeleton={
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            <Skeleton width="54%" height={20} />
            <Skeleton width="42%" height={12} />
            <Skeleton width="68%" height={12} />
          </div>
        }
      >
        {data ? <SettlementPanel summary={data} t={t} /> : null}
      </Screen>
    </section>
  );
}

/**
 * Where the money is, which is not the same as whether a parent has paid.
 *
 * "Money never rests with the platform" is a non-negotiable, so what a
 * bursar needs on a Monday is the figure they will reconcile against a bank
 * statement: collected from parents, not yet in the school's account.
 * That number leads, and the breakdown by escrow state is underneath it.
 */
export function SettlementPanel({
  summary,
  t,
}: {
  summary: SettlementSummary;
  t: Strings;
}) {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <div className="flex flex-col gap-0.5">
        <span className="text-muted-foreground cos-type-meta">
          {t.finance.inEscrow}
        </span>
        <span
          data-figure="in-escrow"
          className="text-foreground tabular-nums cos-type-page-title"
        >
          {summary.inEscrow.display}
        </span>
        <span className="text-muted-foreground cos-type-meta">
          {t.finance.settledSoFar(summary.settled.display)}
        </span>
      </div>

      {summary.byState.length === 0 ? (
        // No payments at all is an ordinary state for a school in its first
        // week, and it is not the same as a failed request.
        <p className="m-0 text-muted-foreground cos-type-body">
          {t.finance.noPayments}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-[var(--cos-space-tight)] p-0">
          {summary.byState.map((row) => (
            <li
              key={row.escrowState}
              className="grid grid-cols-[auto_auto_1fr] items-center gap-[var(--cos-space-tight)]"
            >
              <Badge tone={escrowTone(row.escrowState)}>
                {escrowName(row.escrowState, t)}
              </Badge>
              <span className="text-foreground tabular-nums cos-type-row-title">
                {row.amount.display}
              </span>
              <span className="text-[var(--cos-color-text-faint)] cos-type-meta">
                {t.finance.paymentCount(row.payments)}
                {row.latestSettledOn
                  ? ` · ${t.finance.latest(row.latestSettledOn)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      {/*
        DEC-02 is open: which aggregator, and what the split limits are. The
        API returns null when no payments have gone through one, or when
        more than one provider appears. Saying "not decided yet" is the
        honest rendering of that, and naming a provider we have not chosen
        would be the console answering a question the owner owns.
      */}
      <p className="m-0 text-[var(--cos-color-text-faint)] cos-type-meta">
        {summary.provider
          ? t.finance.through(summary.provider)
          : t.finance.noProviderYet}
      </p>
    </div>
  );
}

/** 'settled' is done, 'failed' needs somebody, and the rest are in motion. */
export function escrowTone(
  state: string,
): "paid" | "pending" | "highRisk" | "skipped" {
  if (state === "settled") return "paid";
  if (state === "failed") return "highRisk";
  if (state === "held" || state === "settling") return "pending";
  return "skipped";
}

export function escrowName(state: string, t: Strings): string {
  return t.finance.escrow[state] ?? state;
}

// ----------------------------------------------------------- who still owes

function Outstanding({
  source,
  scope,
  roles,
}: {
  source: FinanceSource;
  scope: FinanceScope;
  roles: readonly string[];
}) {
  const t = useStrings();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<OutstandingSort>("amount");
  const [data, setData] = useState<OutstandingPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);

  // Only the newest answer may render. Without it a slow page two lands
  // after a fast page three and the pager says one thing while the rows
  // say another.
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .outstanding({ ...scope, page, pageSize: PAGE_SIZE, sort })
      .then((result) => {
        if (mine === token.current) setData(result);
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setData(null);
        setFailure(error instanceof FinanceError ? error.status : 0);
      });
  }, [source, scope, page, sort]);

  useEffect(load, [load]);

  // A change of campus or year is a different list, not a different page of
  // this one. Staying on page four would show an arbitrary slice of it.
  useEffect(() => setPage(1), [scope]);

  const columns = useMemo<Column<OutstandingRow>[]>(
    () => [
      {
        // The id is the API's sort key, not a name for the column: a header
        // that sent sort=student would be a 400 the moment anybody clicked.
        id: "name",
        header: t.finance.colStudent,
        cell: ({ row }) => (
          <span className="flex flex-col gap-px">
            <span className="cos-type-row-title">
              {row.original.studentName}
            </span>
            <span className="text-[var(--cos-color-text-faint)] cos-type-meta">
              {row.original.className ?? t.finance.unplaced}
            </span>
          </span>
        ),
      },
      {
        id: "amount",
        header: t.finance.colOwed,
        cell: ({ row }) => (
          <span className="tabular-nums cos-type-row-title">
            {row.original.outstanding.display}
          </span>
        ),
      },
      {
        id: "overdue",
        header: t.finance.colOverdue,
        cell: ({ row }) => <OverdueTag days={row.original.overdueDays} t={t} />,
      },
      {
        id: "invoices",
        header: t.finance.colInvoices,
        cell: ({ row }) => (
          <span className="tabular-nums cos-type-body">
            {row.original.invoices}
          </span>
        ),
      },
    ],
    [t],
  );

  const total = data?.total ?? 0;

  return (
    <section className={PANEL} aria-labelledby="finance-owing">
      <header className="flex flex-wrap items-baseline justify-between gap-[var(--cos-space-base)]">
        <h2
          id="finance-owing"
          className={cn("cos-type-section-label", PANEL_TITLE)}
        >
          {t.finance.owingTitle}
        </h2>
        {data ? (
          <span className="text-[var(--cos-color-text-secondary)] tabular-nums cos-type-body">
            {t.finance.owedBy(data.totalOutstanding.display, total)}
          </span>
        ) : null}
      </header>

      <Screen
        status={owingStatus({ t, data, failure, roles, onRetry: load })}
        skeleton={
          <SkeletonTable
            columns={columns.map((c) => String(c.header))}
            rows={PAGE_SIZE}
          />
        }
      >
        <DataTable
          label={t.finance.owingTitle}
          columns={columns}
          data={data?.items ?? []}
          pager={{
            kind: "pages",
            page,
            pageSize: PAGE_SIZE,
            total,
            onPage: setPage,
          }}
          sort={{
            by: sort,
            // The server orders biggest debt first and offers no direction,
            // so the headers choose the key and never the direction. A caret
            // that flipped nothing would be a lie wearing an arrow.
            descending: false,
            sortable: ["name", "amount", "overdue"],
            onSort: (by) => {
              if (by === "name" || by === "amount" || by === "overdue") {
                setSort(by);
                setPage(1);
              }
            },
          }}
        />
      </Screen>
    </section>
  );
}

/**
 * How late, as a fact rather than as a prediction.
 *
 * The item asks for "default risk" and there is no model; `S4-AI-03` builds
 * one. Days overdue is a real number the ledger knows, and a bursar reads
 * it the same way - what is missing is only the word "risk", which would
 * have implied somebody computed it.
 *
 * Zero days is not "nothing owed": those rows are not returned at all. It
 * means the bill is out and not yet late, which is the ordinary case and
 * therefore gets no badge.
 */
export function OverdueTag({ days, t }: { days: number; t: Strings }) {
  // Not a badge: a badge on every ordinary row hides the one that is sixty
  // days over.
  if (days <= 0) {
    return (
      <span className="text-[var(--cos-color-text-faint)] cos-type-meta">
        {t.finance.notYetDue}
      </span>
    );
  }
  // Two months is the point at which a school stops sending reminders and
  // starts telephoning. Below that it is a reminder, not an emergency.
  const tone = days >= 60 ? "highRisk" : "pending";
  return <Badge tone={tone}>{t.finance.daysLate(days)}</Badge>;
}

// --------------------------------------------------------------- the states

/** The five states for the two summary panels, which have no pager or filter. */
export function panelStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
  what,
}: {
  t: Strings;
  data: unknown;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  what: string;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: "noPermission",
        module: t.finance.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: "error",
      what,
      wrote: "nothing",
      traceId: traceId(),
      onRetry,
    };
  }
  return data ? { kind: "ready" } : { kind: "loading" };
}

/**
 * The outstanding list, which has an empty state the summaries do not.
 *
 * Nobody owing anything is the best news on this screen and is written as
 * such. It is also genuinely different from a list that failed to load, and
 * a grey box would read as the second.
 */
export function owingStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  data: OutstandingPage | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return {
        kind: "noPermission",
        module: t.finance.title.toLowerCase(),
        roles: [...roles],
        onRefused: () => undefined,
      };
    }
    return {
      kind: "error",
      what: t.finance.failedOwing,
      wrote: "nothing",
      traceId: traceId(),
      onRetry,
    };
  }

  if (!data) return { kind: "loading" };

  if (data.items.length === 0) {
    return {
      kind: "empty",
      what: data.total === 0 ? t.finance.nobodyOwes : t.finance.pastTheEnd,
      action: t.finance.refresh,
      onAction: onRetry,
    };
  }

  return { kind: "ready" };
}

/**
 * Something to quote on a support call.
 *
 * The server's own trace id is the one that matters and is not on the
 * response yet; this is the client's, so a reader is never shown an error
 * with nothing to say about it.
 */
function traceId(): string {
  return `web_${Date.now().toString(36)}`;
}
