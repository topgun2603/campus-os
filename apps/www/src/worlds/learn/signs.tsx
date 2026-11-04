'use client';

import { Check, Download, FileText, MessageCircleQuestion, Play, RotateCcw, Star, Upload } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn.ts';

/**
 * The boards that hang from the tree's branches: each is the real shape of a
 * thing Learn does, with sample lessons in it.
 */

function Kicker({ children }: { children: string }) {
  return <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-primary">{children}</p>;
}

export function WatchSign() {
  return (
    <div>
      <div className="relative aspect-video overflow-hidden rounded-[18px]" style={{ background: 'linear-gradient(135deg, var(--cover4-from), var(--cover4-to))' }}>
        <p lang="ta" className="absolute left-4 top-3 font-display text-[32px] font-bold leading-none text-white sm:text-[44px]">
          வல்லினம்
        </p>
        <p className="absolute left-4 top-[48px] text-[13px] font-medium text-white sm:top-[60px]">Where the hard consonant doubles</p>
        <span className="absolute bottom-8 right-3 grid size-11 place-items-center rounded-full bg-cta text-cta-foreground">
          <Play className="size-5 fill-current" />
        </span>
        <div className="absolute inset-x-3 bottom-2.5 flex items-center gap-2 text-white">
          <span className="font-mono text-[11px]">12:36</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/35">
            <span className="block h-full w-[44%] rounded-full bg-cta" />
          </span>
          <span className="font-mono text-[11px]">28:10</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <Kicker>Tamil grammar</Kicker>
          <p className="truncate text-[15px] font-semibold text-ink">Lesson 4, with Thenmozhi R.</p>
        </div>
        <div className="flex shrink-0 items-end gap-1.5" aria-label="Lessons can be wide or vertical">
          <span className="block h-6 w-10 rounded-[5px] border-2 border-primary bg-mint" />
          <span className="block h-10 w-6 rounded-[5px] border-2 border-primary bg-mint" />
        </div>
      </div>
    </div>
  );
}

export function ReadSign() {
  return (
    <div>
      <Kicker>Class 7 Science</Kicker>
      <p className="mt-1 font-display text-[24px] font-bold leading-tight tracking-[-0.02em] text-ink">How a leaf makes food</p>
      <p className="mt-2 text-[14px] leading-snug text-ink/80">Sunlight, water and air go in. Sugar and oxygen come out.</p>
      <p className="mt-3 overflow-x-auto rounded-[12px] bg-mint px-3 py-2.5 text-center font-mono text-[13px] font-medium text-mint-ink">
        6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂
      </p>
      <div className="mt-3 flex items-center gap-3 rounded-[14px] border border-ink/10 px-3 py-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-highlight text-highlight-ink">
          <FileText className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">Chapter 7 notes.pdf</span>
        <Download className="size-[18px] shrink-0 text-primary" aria-label="Read or download" />
      </div>
    </div>
  );
}

const CHOICES = [
  { id: 'a', label: '⅖', right: false, why: 'That adds the bottoms too. They have to match first.' },
  { id: 'b', label: '⅚', right: true, why: 'Yes. Cut both into sixths: 3 sixths and 2 sixths make 5 sixths.' },
  { id: 'c', label: '⅙', right: false, why: 'That is what you get when you multiply them.' },
] as const;

/** The one board you can touch. It marks in the browser and saves nothing. */
export function TrySign() {
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = CHOICES.find((c) => c.id === picked);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Kicker>Try this one</Kicker>
        <span className="rounded-full bg-mint px-2.5 py-1 text-[12px] font-semibold text-mint-ink">Pass mark 60%</span>
      </div>
      <p className="mt-2 font-display text-[30px] font-bold leading-none tracking-[-0.02em] text-ink">½ + ⅓ = ?</p>
      <div role="group" aria-label="Choose an answer" className="mt-3 grid grid-cols-3 gap-2">
        {CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={picked === c.id}
            onClick={() => setPicked(c.id)}
            className={cn(
              'h-14 rounded-[14px] border-2 font-display text-[24px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              picked === c.id
                ? c.right
                  ? 'border-primary bg-primary text-white'
                  : 'border-cta bg-highlight text-highlight-ink'
                : 'border-ink/15 bg-card text-ink hover:border-primary',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="mt-3 min-h-[44px] text-[14px] leading-snug text-ink/85">
        {chosen ? chosen.why : 'Pick one. On Learn, marks come from the server, so the answers cannot be peeked at.'}
      </p>
    </div>
  );
}

export function HandInSign() {
  return (
    <div>
      <Kicker>Assignment</Kicker>
      <p className="mt-1 text-[17px] font-semibold leading-snug text-ink">Write ten lines about Pongal, in English.</p>
      <div className="mt-3 flex items-center gap-3 rounded-[14px] bg-mint px-3 py-2.5">
        <Upload className="size-[18px] shrink-0 text-mint-ink" />
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-mint-ink">pongal-ten-lines.jpg</span>
        <Check className="size-[18px] shrink-0 text-mint-ink" aria-label="Handed in" />
      </div>
      <div className="mt-3 rounded-[16px] rounded-tl-[4px] bg-highlight px-3.5 py-3 text-highlight-ink">
        <p className="text-[12px] font-bold">Reviewed by Joseph Mathew</p>
        <p className="mt-1 font-serif text-[20px] italic leading-[1.15]">Lovely detail about the pot boiling over. Check the verb in line 4.</p>
      </div>
    </div>
  );
}

export function AskSign() {
  return (
    <div className="grid gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <Kicker>Doubts on lesson 6</Kicker>
        <span className="flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[12px] font-semibold text-white">
          <Check className="size-3.5" /> Answered
        </span>
      </div>
      <div className="flex gap-2.5">
        <MessageCircleQuestion className="mt-1 size-5 shrink-0 text-primary" />
        <p className="text-[16px] font-semibold leading-snug text-ink">Why do we flip the second fraction when we divide?</p>
      </div>
      <div className="rounded-[16px] rounded-tl-[4px] bg-mint px-3.5 py-2.5">
        <p className="text-[12px] font-bold text-mint-ink">Meena Krishnan, the teacher</p>
        <p className="mt-0.5 text-[14px] leading-snug text-ink">Ask how many halves fit in 3. Six! So dividing by ½ is the same as multiplying by 2.</p>
      </div>
      <div className="rounded-[16px] rounded-tl-[4px] border border-ink/10 px-3.5 py-2.5">
        <p className="text-[12px] font-bold text-ink/80">Another learner</p>
        <p className="mt-0.5 text-[14px] leading-snug text-ink">Drawing it with rotis made it click for us.</p>
      </div>
    </div>
  );
}

export function KeepGoingSign() {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
        <RotateCcw className="size-4" /> Continue where you left off
      </div>
      <p className="mt-1.5 text-[19px] font-bold leading-tight tracking-[-0.01em] text-ink">Spoken English, lesson 9</p>
      <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-mint">
        <div className="h-full w-[62%] rounded-full bg-primary" />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <span className="rounded-[12px] bg-mint px-1 py-2 text-[14px] font-semibold text-mint-ink">English</span>
        <span lang="ta" className="rounded-[12px] bg-mint px-1 py-2 text-[14px] font-semibold text-mint-ink">
          தமிழ்
        </span>
        <span lang="hi" className="rounded-[12px] bg-mint px-1 py-2 text-[14px] font-semibold text-mint-ink">
          हिन्दी
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-ink/10 pt-3">
        <span className="text-[14px] font-medium text-ink">Rate this course</span>
        <span className="flex gap-0.5 text-cta" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <Star key={i} className="size-[18px] fill-current stroke-ink/40" />
          ))}
          <Star className="size-[18px] stroke-ink/40" />
        </span>
      </div>
    </div>
  );
}
