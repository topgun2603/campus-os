'use client';

/**
 * The studio's Doubts page (S4-PUB-21): every question learners asked on the
 * creator's courses, as a table on the data-table kit - search, waiting or
 * answered (with counts), dates, sorted by activity or replies, paged by the
 * server - and the thread, where the creator answers as the teacher and
 * marks the reply that answered it.
 */
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Hourglass, MessageCircleQuestion, MessageSquareReply, MessagesSquare } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import type { CreatorDoubt, DoubtPage } from './model.ts';
import { doubtStrings, studioDoubtStrings } from './strings.ts';
import { ThreadDialog } from './thread.tsx';

const t = studioDoubtStrings;

/** A one-line preview: the maths markers read as noise there. */
export const plain = (body: string): string => body.replace(/\$+/g, '').replace(/\s+/g, ' ');

export const STUDIO_DOUBTS_SPEC: ListSpec = {
  pageSizes: [10, 20, 50, 100],
  defaultPageSize: 20,
  defaultSort: { id: 'active', desc: true },
  sorts: {
    active: { asc: 'active', desc: 'active' },
    replies: { asc: 'most_comments', desc: 'most_comments' },
    asked: { asc: 'oldest', desc: 'newest' },
  },
  filters: ['answered', 'from', 'to'],
  single: ['answered', 'from', 'to'],
};

function State({ d }: { d: CreatorDoubt }) {
  if (d.status === 'hidden') return <Badge variant="outline" className="border-destructive/30 px-2 py-0.5 text-[12px] font-bold text-destructive">{doubtStrings('en').hiddenBadge}</Badge>;
  return d.answered ? (
    <Badge className="gap-1 bg-secondary px-2 py-0.5 text-[12px] font-bold text-secondary-foreground">
      <CheckCircle2 className="size-3" aria-hidden="true" /> {doubtStrings('en').answered}
    </Badge>
  ) : (
    <Badge variant="outline" className="gap-1 border-cta/50 bg-cta/10 px-2 py-0.5 text-[12px] font-bold text-foreground">
      <Hourglass className="size-3" aria-hidden="true" /> {doubtStrings('en').waiting}
    </Badge>
  );
}

export function DoubtsApp() {
  const s = doubtStrings('en');
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);

  const columns: Column<CreatorDoubt>[] = [
    {
      id: 'doubt',
      header: t.colDoubt,
      accessorFn: (d) => d.title,
      enableHiding: false,
      className: 'min-w-[220px] max-w-[320px]',
      cell: (c) => {
        const d = c.row.original;
        return (
          <span className="grid gap-0.5">
            <span className="line-clamp-1 font-semibold">{d.title}</span>
            <span className="line-clamp-1 text-sm text-muted-foreground">{plain(d.body)}</span>
          </span>
        );
      },
    },
    {
      id: 'course',
      header: t.colCourse,
      accessorFn: (d) => d.courseTitle,
      className: 'min-w-[140px] max-w-[190px]',
      cell: (c) => (
        <span className="grid">
          <span className="line-clamp-1 text-sm font-medium">{c.row.original.courseTitle}</span>
          <span className="line-clamp-1 text-xs text-muted-foreground">{c.row.original.lessonTitle ?? t.wholeCourse}</span>
        </span>
      ),
    },
    { id: 'asked', header: t.colAsked, accessorFn: (d) => d.createdAt, hiddenByDefault: true, cell: (c) => <span className="text-sm">{c.row.original.authorName} · {s.when(c.row.original.createdAt)}</span> },
    {
      id: 'replies',
      header: t.colReplies,
      accessorFn: (d) => d.commentCount,
      className: 'whitespace-nowrap',
      cell: (c) => (
        <span className="inline-flex items-center gap-1.5 tabular-nums text-sm">
          <MessagesSquare className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {c.row.original.commentCount}
        </span>
      ),
    },
    { id: 'state', header: t.colState, accessorFn: (d) => d.answered, cell: (c) => <State d={c.row.original} /> },
    {
      id: 'active',
      header: t.colActive,
      accessorFn: (d) => d.lastActivityAt,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="text-sm tabular-nums text-muted-foreground">{s.when(c.row.original.lastActivityAt)}</span>,
    },
    {
      id: 'open',
      header: '',
      enableHiding: false,
      className: 'w-[1%] text-right',
      cell: (c) => (
        <Button
          size="sm"
          variant={c.row.original.answered ? 'ghost' : 'outline'}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(c.row.original.id);
          }}
          data-action="open-doubt"
          aria-label={c.row.original.answered ? t.view : t.open}
          title={c.row.original.answered ? t.view : t.open}
          className="px-2.5 2xl:px-4"
        >
          {c.row.original.answered ? <Eye aria-hidden="true" /> : <MessageSquareReply aria-hidden="true" />}
          <span className="hidden 2xl:inline">{c.row.original.answered ? t.view : t.open}</span>
        </Button>
      ),
    },
  ];

  return (
    <div data-view="doubts">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{t.body}</p>
      </header>
      <DataTable<CreatorDoubt, DoubtPage<CreatorDoubt>>
        id="studio-doubts"
        url="/api/studio/doubts"
        label={t.title}
        spec={STUDIO_DOUBTS_SPEC}
        columns={columns}
        rowId={(d) => d.id}
        onRow={(d) => setOpen(d.id)}
        searchPlaceholder={t.search}
        dates
        facets={[
          {
            name: 'answered',
            title: t.colState,
            options: [
              { value: 'false', label: s.waiting },
              { value: 'true', label: s.answered },
            ],
            counts: (p) => ({ false: p.facets.unanswered, true: p.facets.answered }),
          },
        ]}
        above={(p) => <Tiles page={p} />}
        empty={{ title: t.emptyTitle, body: t.emptyBody }}
        signInHref="/sign-in?as=teacher&next=%2Fstudio%2Fdoubts"
        card={(d) => (
          <div className="grid gap-1.5">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold leading-snug">{d.title}</p>
              <State d={d} />
            </div>
            <p className="line-clamp-2 text-sm text-muted-foreground">{plain(d.body)}</p>
            <p className="text-xs text-muted-foreground">
              {d.courseTitle} · {s.comments(d.commentCount)} · {s.when(d.lastActivityAt)}
            </p>
          </div>
        )}
      />
      {open ? (
        <ThreadDialog
          endpoint={`/api/studio/doubts/${open}`}
          s={s}
          asTeacher
          onClose={() => setOpen(null)}
          onChanged={() => void qc.invalidateQueries({ queryKey: ['list', 'studio-doubts'] })}
        />
      ) : null}
    </div>
  );
}

function Tile({ icon, label, value, tone }: { icon: ReactNode; label: string; value: string; tone: string }) {
  return (
    <div className="flex items-center gap-4 rounded-card border bg-card p-5 shadow-soft">
      <span className={cn('grid size-12 flex-none place-items-center rounded-[16px] [&_svg]:size-6', tone)} aria-hidden="true">
        {icon}
      </span>
      <div>
        <p className="text-sm font-semibold text-muted-foreground">{label}</p>
        <p className="text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
      </div>
    </div>
  );
}

function Tiles({ page }: { page: DoubtPage<CreatorDoubt> | undefined }) {
  const n = (v: number | undefined) => (page && v !== undefined ? v.toLocaleString('en-IN') : '–');
  return (
    <div className="grid gap-4 sm:grid-cols-3" data-part="tiles">
      <Tile icon={<Hourglass />} tone="bg-cta/20 text-foreground" label={t.waitingTile} value={n(page?.facets.unanswered)} />
      <Tile icon={<CheckCircle2 />} tone="bg-secondary text-secondary-foreground" label={t.answeredTile} value={n(page?.facets.answered)} />
      <Tile icon={<MessageCircleQuestion />} tone="bg-accent text-primary" label={t.totalTile} value={n(page ? page.facets.answered + page.facets.unanswered : undefined)} />
    </div>
  );
}
