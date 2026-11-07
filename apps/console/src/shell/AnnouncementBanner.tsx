import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Icon } from './icons.js';
import type { IconName } from './icons.js';
import { useStrings } from '../i18n/context.js';
import { cn } from '../lib/cn.js';
import { getBannerSource } from '../platform/announcements.source.js';
import type { LiveAnnouncement } from '../platform/announcements.source.js';

/**
 * The platform's live announcements across the top of every console
 * (S4-PLT-17). A school sees the words and nothing else; dismissing one
 * hides it on this browser, and a new one shows again.
 */
const DISMISSED = 'ais.dismissed-announcements';

/*
 * News wears the chosen colour (S4-WEB-57), darkened so white reads on it in both
 * themes, where the accent itself is pale in dark. Maintenance stays amber: it is
 * a warning, and a warning that changes colour with the school stops being one.
 */
const ACCENT_TONE = 'from-[color-mix(in_srgb,var(--cos-color-accent-indigo)_72%,black)] to-[color-mix(in_srgb,var(--cos-color-accent-indigo)_50%,black)]';
const LOOK: Record<LiveAnnouncement['tone'], { icon: IconName; tone: string }> = {
  info: { icon: 'support', tone: ACCENT_TONE },
  maintenance: { icon: 'settings', tone: 'from-[#F59E0B] to-[#C2410C]' },
  feature: { icon: 'sparkle', tone: ACCENT_TONE },
};

function dismissed(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/** One announcement as a banner - also the platform screen's preview. */
export function BannerView({
  item,
  onDismiss,
  dismissLabel,
}: {
  item: Pick<LiveAnnouncement, 'title' | 'body' | 'tone'>;
  onDismiss?: (() => void) | undefined;
  dismissLabel: string;
}) {
  const look = LOOK[item.tone];
  return (
    <div
      className={cn('flex items-start gap-3 rounded-2xl bg-gradient-to-r px-4 py-3 text-white shadow-[0_12px_30px_-20px_rgba(15,23,42,0.8)]', look.tone)}
      role="status"
      data-part="announcement"
      data-tone={item.tone}
    >
      <span aria-hidden="true" className="mt-0.5 flex size-8 flex-none items-center justify-center rounded-xl bg-white/20 [&_svg]:size-4">
        <Icon name={look.icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-bold">{item.title}</span>
        <span className="text-meta text-white/85">{item.body}</span>
      </span>
      {onDismiss ? (
        <button
          type="button"
          className="flex-none cursor-pointer rounded-full border-0 bg-white/20 px-3 py-1 text-meta font-semibold text-white hover:bg-white/30"
          onClick={onDismiss}
        >
          {dismissLabel}
        </button>
      ) : null}
    </div>
  );
}

export function AnnouncementBanner() {
  const t = useStrings();
  const [items, setItems] = useState<LiveAnnouncement[]>([]);
  const [hidden, setHidden] = useState<string[]>(dismissed);

  useEffect(() => {
    const source = getBannerSource();
    if (!source) return;
    let alive = true;
    source
      .live()
      .then((list) => {
        if (alive) setItems(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const shown = items.filter((i) => !hidden.includes(i.id));
  return (
    <AnimatePresence initial={false}>
      {shown.length > 0 ? (
        <motion.div
          key="banners"
          className="flex flex-col gap-2 px-[var(--cos-space-base)] pt-[var(--cos-space-base)]"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
        >
          {shown.map((item) => (
            <BannerView
              key={item.id}
              item={item}
              dismissLabel={t.announcements.dismiss}
              onDismiss={() => {
                const next = [...hidden, item.id].slice(-50);
                setHidden(next);
                try {
                  localStorage.setItem(DISMISSED, JSON.stringify(next));
                } catch {
                  /* A private window: dismissed for this visit only. */
                }
              }}
            />
          ))}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
