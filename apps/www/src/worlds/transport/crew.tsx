'use client';

import { AnimatePresence, motion, useInView } from 'framer-motion';
import { Check, Satellite, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn.ts';
import { Phone } from '../../ui/devices.tsx';
import { EASE, Reveal } from '../../ui/motion.tsx';
import { Milestone, useCalm } from './bits.tsx';

/** The crew screen's real words, from the app's English, Hindi and Tamil files. */
const WORDS = {
  en: {
    tag: 'English',
    duty: 'Bus duty',
    which: 'Which way?',
    toSchool: 'To school',
    home: 'Home',
    start: 'Start trip',
    end: 'End trip',
    stops: 'Stops',
    board: 'Boarded',
    sharing: 'Sharing the bus’s position',
    queued: (n: number) => (n === 1 ? '1 change not sent yet. It goes when there is signal.' : `${n} changes not sent yet. They go when there is signal.`),
  },
  hi: {
    tag: 'हिन्दी',
    duty: 'बस ड्यूटी',
    which: 'किस ओर?',
    toSchool: 'स्कूल की ओर',
    home: 'घर की ओर',
    start: 'ट्रिप शुरू करें',
    end: 'ट्रिप ख़त्म करें',
    stops: 'स्टॉप',
    board: 'चढ़ा',
    sharing: 'बस की जगह साझा हो रही है',
    queued: (n: number) => (n === 1 ? '1 बदलाव अभी नहीं भेजा गया। नेटवर्क मिलते ही जाएगा।' : `${n} बदलाव अभी नहीं भेजे गए। नेटवर्क मिलते ही जाएँगे।`),
  },
  ta: {
    tag: 'தமிழ்',
    duty: 'பேருந்துப் பணி',
    which: 'எந்தப் பக்கம்?',
    toSchool: 'பள்ளிக்கு',
    home: 'வீட்டுக்கு',
    start: 'பயணம் தொடங்கு',
    end: 'பயணம் முடி',
    stops: 'நிறுத்தங்கள்',
    board: 'ஏறினார்',
    sharing: 'பேருந்தின் இடம் பகிரப்படுகிறது',
    queued: (n: number) => (n === 1 ? '1 மாற்றம் இன்னும் அனுப்பப்படவில்லை. இணைப்பு கிடைத்ததும் செல்லும்.' : `${n} மாற்றங்கள் இன்னும் அனுப்பப்படவில்லை. இணைப்பு கிடைத்ததும் செல்லும்.`),
  },
} as const;
type Lang = keyof typeof WORDS;

const RIDERS = [
  { stop: 'Temple Tank', names: ['Diya Raghavan', 'Kabir Shaikh'] },
  { stop: 'Big Banyan', names: ['Sneha Gowda'] },
];

type Fix = { n: number; time: string; lat: string; lng: string; kmh: number; held: boolean };

const makeFix = (n: number, held: boolean): Fix => {
  const secs = n * 5;
  return {
    n,
    time: `7:10:${String(secs % 60).padStart(2, '0')}`.replace('7:10', `7:${10 + Math.floor(secs / 60)}`),
    lat: (12.9184 + n * 0.00031).toFixed(4),
    lng: (77.5736 - n * 0.00018).toFixed(4),
    kmh: 18 + ((n * 7) % 13),
    held,
  };
};

export function CrewSection() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.12 });
  const reduce = useCalm();
  const [lang, setLang] = useState<Lang>('en');
  const [way, setWay] = useState<'to' | 'home'>('to');
  const [running, setRunning] = useState(false);
  const [everStarted, setEverStarted] = useState(false);
  const [signal, setSignal] = useState(true);
  const [fixes, setFixes] = useState<Fix[]>([]);
  const [tapped, setTapped] = useState<Record<string, boolean>>({ 'Diya Raghavan': false });
  const [heldTaps, setHeldTaps] = useState(0);
  const count = useRef(0);
  const t = WORDS[lang];

  // Press Start trip once for the reader, the first time they arrive.
  useEffect(() => {
    if (!inView || everStarted || reduce) return;
    const id = window.setTimeout(() => {
      setRunning(true);
      setEverStarted(true);
    }, 1400);
    return () => window.clearTimeout(id);
  }, [inView, everStarted, reduce]);

  // A fix every five seconds on the bus; every second here, so the reader sees it.
  useEffect(() => {
    if (!running || !inView) return;
    const id = window.setInterval(() => {
      count.current += 1;
      const fix = makeFix(count.current, !signal);
      setFixes((list) => [fix, ...list].slice(0, 6));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, inView, signal]);

  const heldFixes = fixes.some((f) => f.held);
  const queued = (heldFixes ? 1 : 0) + heldTaps;

  function start() {
    setRunning(true);
    setEverStarted(true);
    setFixes([]);
    count.current = 0;
  }
  function end() {
    setRunning(false);
    setEverStarted(true);
    setFixes((list) => list.map((f) => ({ ...f, held: false })));
    setHeldTaps(0);
    setSignal(true);
  }
  function toggleSignal() {
    if (!signal) {
      // Back in signal: everything held goes as one batch.
      setFixes((list) => list.map((f) => ({ ...f, held: false })));
      setHeldTaps(0);
    }
    setSignal(!signal);
  }
  function tap(name: string) {
    setTapped((m) => ({ ...m, [name]: !m[name] }));
    if (!signal) setHeldTaps((n) => n + 1);
  }

  return (
    <section ref={ref} aria-labelledby="no-box" className="relative overflow-hidden bg-cta text-cta-foreground">
      <div className="page-wrap relative py-24 lg:py-40">
        <Reveal>
          <Milestone cap="14" label="Crew" />
          <h2 id="no-box" className="sign-type mt-5 text-[clamp(3.8rem,11.6vw,12.4rem)]">
            No box to install.
          </h2>
        </Reveal>

        <div className="mt-12 grid items-start gap-12 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_300px_minmax(0,1.15fr)] lg:gap-14">
          {/* What is not in the bus. */}
          <Reveal className="lg:pt-6">
            <ul className="space-y-1" aria-label="What a school does not need">
              {['GPS device', 'Wiring', 'Fitter’s visit'].map((word, i) => (
                <li key={word} className="sign-type relative w-fit text-[clamp(2rem,3.4vw,3.2rem)] text-cta-foreground/70">
                  {word}
                  <motion.span
                    aria-hidden="true"
                    className="rv absolute inset-x-[-4px] top-[55%] h-[5px] origin-left rounded-full bg-cta-foreground"
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, ease: EASE, delay: 0.3 + i * 0.25 }}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-6 max-w-[24rem] text-[18px] font-medium leading-snug">
              The driver or attendant carries a smartphone or an iPad. While a trip runs, that is the tracker. Before Start trip and after End trip, it shares nothing.
            </p>
            <p className="mt-4 max-w-[24rem] text-[15px] leading-snug">
              It lives in the teacher app, under Bus duty, in English, Hindi and Tamil. Lose signal and the positions and taps wait on the phone, then go in order when it comes back.
            </p>
          </Reveal>

          {/* The crew's phone: the buttons work, and nothing is saved. */}
          <div className="mx-auto">
            <Phone className="w-[300px] max-[360px]:w-[280px]">
              <div className="flex h-full flex-col bg-background pt-8 text-ink">
                <div className="flex items-start justify-between gap-2 px-3.5">
                  <div>
                    <p className="sign-small text-[22px]">{t.duty}</p>
                    <p className="mt-0.5 text-[12px] text-ink/70">Route 14 · Anita Devi, attendant</p>
                  </div>
                </div>
                <div role="group" aria-label="Language on the crew phone" className="mx-3 mt-2 flex rounded-[12px] bg-mint p-0.5">
                  {(Object.keys(WORDS) as Lang[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={lang === k}
                      onClick={() => setLang(k)}
                      className={cn('h-11 flex-1 rounded-[10px] text-[13px] font-semibold text-mint-ink transition-colors', lang === k && 'bg-card shadow-sm')}
                    >
                      {WORDS[k].tag}
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 flex flex-1 flex-col gap-2 overflow-hidden px-3">
                  {!running ? (
                    <>
                      <p className="text-[13px] font-bold">{t.which}</p>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ['to', t.toSchool],
                            ['home', t.home],
                          ] as const
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={way === k}
                            onClick={() => setWay(k)}
                            className={cn('h-12 rounded-[14px] border text-[13px] font-semibold transition-colors', way === k ? 'border-primary bg-mint text-mint-ink' : 'border-ink/15 bg-card text-ink')}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <motion.button
                        type="button"
                        onClick={start}
                        whileTap={{ scale: 0.97 }}
                        className="mt-1 h-[88px] rounded-[22px] bg-cta text-[21px] font-extrabold text-cta-foreground shadow-[0_14px_30px_-14px_var(--cta)]"
                      >
                        {t.start}
                      </motion.button>
                    </>
                  ) : (
                    <>
                      <p className="flex items-center gap-2 rounded-[12px] bg-mint px-3 py-2 text-[12px] font-semibold leading-tight text-mint-ink">
                        <motion.span aria-hidden="true" className="size-2 flex-none rounded-full bg-[var(--cos-color-semantic-live)]" animate={{ opacity: [1, 0.3, 1] }} transition={{ duration: 1.4, repeat: Infinity }} />
                        {t.sharing}
                      </p>
                      <p className="text-[13px] font-bold">{t.stops}</p>
                      {RIDERS.map((r) => (
                        <div key={r.stop} className="rounded-[14px] bg-card px-2.5 py-1.5 shadow-[0_6px_16px_-10px_rgb(14_35_80/0.35)]">
                          <p className="text-[11px] font-semibold text-ink/70">{r.stop}</p>
                          {r.names.map((name) => (
                            <div key={name} className="flex items-center gap-2 py-0.5">
                              <span className="flex-1 truncate text-[12.5px] font-medium">{name}</span>
                              <button
                                type="button"
                                aria-pressed={!!tapped[name]}
                                aria-label={`${t.board}: ${name}`}
                                onClick={() => tap(name)}
                                className={cn(
                                  'flex h-11 min-w-[84px] items-center justify-center gap-1 rounded-[12px] px-2 text-[12px] font-bold transition-colors',
                                  tapped[name] ? 'bg-primary text-white' : 'border border-ink/20 text-ink',
                                )}
                              >
                                {tapped[name] ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : null}
                                {t.board}
                              </button>
                            </div>
                          ))}
                        </div>
                      ))}
                      {queued > 0 ? <p className="rounded-[10px] bg-highlight p-2 text-[11px] font-medium leading-snug text-highlight-ink">{t.queued(queued)}</p> : null}
                      <button type="button" onClick={end} className="mt-auto mb-3 h-12 flex-none rounded-[14px] border border-ink/25 text-[14px] font-bold">
                        {t.end}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </Phone>
            <p className="mt-3 text-center text-[13px] font-medium">A demo. Press anything. Nothing here is saved.</p>
          </div>

          {/* Where the positions go. */}
          <Reveal delay={0.1}>
            <div className="overflow-hidden rounded-[28px] text-white shadow-[0_40px_70px_-40px_rgb(0_0_0/0.75)]" style={{ background: 'var(--n0)' }}>
              <div className="flex items-center gap-2 px-5 pt-5">
                <Satellite className="size-4 text-cta" aria-hidden="true" />
                <h3 className="sign-small flex-1 text-[24px]">Positions leaving the phone</h3>
              </div>
              <p className="px-5 pt-1 text-[13px] text-white/75">Over ordinary mobile data, every few seconds. Shown faster here.</p>
              <div className="mt-3 min-h-[244px] px-5" aria-live="off">
                {fixes.length === 0 ? (
                  <p className="pt-14 text-center font-mono text-[13px] text-white/75">{running ? 'Waiting for the phone’s position…' : everStarted ? 'Trip ended. Nothing more leaves this phone.' : 'Nothing leaves this phone until Start trip.'}</p>
                ) : (
                  <ul className="space-y-1">
                    <AnimatePresence initial={false}>
                      {fixes.map((f) => (
                        <motion.li
                          key={f.n}
                          layout="position"
                          initial={{ opacity: 0, x: -24 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="tabular flex h-[38px] items-center gap-2.5 rounded-[10px] bg-white/[0.06] px-3 font-mono text-[12px]"
                        >
                          <span className="w-[62px] text-white/75">{f.time}</span>
                          <span className="flex-1 truncate">
                            {f.lat}, {f.lng}
                          </span>
                          <span className="hidden w-[52px] text-right text-white/75 sm:block">{f.kmh} km/h</span>
                          <span className={f.held ? 'w-[48px] text-right font-semibold text-[var(--highlight)]' : 'w-[48px] text-right text-cta'}>{f.held ? 'held' : 'sent'}</span>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/10 px-5 py-4">
                <button
                  type="button"
                  onClick={toggleSignal}
                  disabled={!running}
                  aria-pressed={!signal}
                  className={cn('inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold transition-colors disabled:opacity-40', signal ? 'border border-white/30 text-white hover:bg-white/10' : 'bg-cta text-cta-foreground')}
                >
                  <WifiOff className="size-4" aria-hidden="true" />
                  {signal ? 'Drive out of signal' : 'Signal is back: send'}
                </button>
                <p className="min-w-0 flex-1 text-[13px] leading-snug text-white/80">
                  Goes to two places: the parent’s Bus tab and the school’s desk.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
