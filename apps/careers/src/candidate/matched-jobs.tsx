"use client";

/**
 * The profile header's openings: two or three real jobs from the board that
 * fit this candidate, as glass cards fanned in the space beside their name.
 * Each is a link to the job and says why it fits. When nothing fits yet they
 * are the newest openings, and say so. Large screens only: on a phone the
 * header is the name and the completeness card, and nothing else.
 */
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, MapPin } from "lucide-react";
import type { Candidate, JobSummary } from "../careers-api.ts";
import { matchJobs, salaryText } from "../careers-api.ts";
import { cn } from "../lib/cn.ts";
import { Crest } from "../ui/parts.tsx";

/** A fan, not a stack: each card turned a little, the middle one raised. */
const FAN = [
  { rotate: -2.5, y: 8 },
  { rotate: 1, y: 0 },
  { rotate: 3, y: 8 },
] as const;

export function MatchedJobs({
  candidate,
  jobs,
}: {
  candidate: Candidate;
  jobs: JobSummary[];
}) {
  const reduce = useReducedMotion() ?? false;
  const { matched, items } = matchJobs(candidate, jobs);
  if (items.length === 0) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 hidden lg:block"
      data-part="matched-jobs"
    >
      <div className="page-wrap h-full">
        <div className="relative h-full">
          <section
            aria-labelledby="matched-h"
            className="pointer-events-auto absolute left-0 top-[100px] w-[calc(100%-420px)] max-w-[820px]"
          >
            <div className="mb-3 flex items-baseline gap-3">
              <h2
                id="matched-h"
                className="text-xs font-bold uppercase tracking-[0.18em] text-white/55"
              >
                {matched
                  ? "Openings that fit your profile"
                  : "New on the board"}
              </h2>
              <a
                href="/jobs"
                className="text-xs font-semibold text-white/70 underline-offset-4 hover:text-white hover:underline"
              >
                See all jobs
              </a>
            </div>
            <ul className="flex gap-4">
              {items.map(({ job, reasons }, i) => {
                const fan = FAN[i] ?? FAN[1];
                return (
                  <motion.li
                    key={job.id}
                    className="w-1/3 min-w-0"
                    initial={
                      reduce ? false : { opacity: 0, y: fan.y + 24, rotate: 0 }
                    }
                    animate={{ opacity: 1, y: fan.y, rotate: fan.rotate }}
                    whileHover={reduce ? {} : { rotate: 0, y: fan.y - 6 }}
                    transition={{
                      type: "spring",
                      stiffness: 220,
                      damping: 24,
                      delay: reduce ? 0 : 0.15 + i * 0.12,
                    }}
                  >
                    <a
                      href={`/jobs/${job.slug}`}
                      className={cn(
                        "group flex h-full flex-col gap-3 rounded-[22px] border border-white/12 bg-white/[0.07] p-4 text-white shadow-[0_18px_40px_-20px_rgba(0,0,0,0.6)] backdrop-blur-md transition-colors",
                        "hover:border-white/25 hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white/40",
                      )}
                    >
                      <span className="flex items-start gap-3">
                        <Crest school={job.school} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-bold leading-snug">
                            {job.title}
                          </span>
                          <span className="block truncate text-[13px] text-white/65">
                            {job.school.name}
                          </span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1 text-[13px] text-white/65">
                        <MapPin
                          className="size-3.5 flex-none"
                          aria-hidden="true"
                        />
                        <span className="truncate">{job.school.city}</span>
                      </span>
                      <span className="mt-auto flex items-end justify-between gap-2 border-t border-white/10 pt-3">
                        <span className="min-w-0">
                          <span className="display block text-lg font-semibold tabular-nums">
                            {salaryText(job.salary)}
                          </span>
                          {reasons.length > 0 ? (
                            <span className="block truncate text-[11px] font-semibold text-cta">
                              Fits: {reasons.join(" · ")}
                            </span>
                          ) : (
                            <span className="block text-[11px] text-white/50">
                              a month
                            </span>
                          )}
                        </span>
                        <span className="grid size-8 flex-none place-items-center rounded-full bg-white/10 transition-colors group-hover:bg-cta group-hover:text-cta-foreground">
                          <ArrowRight className="size-4" aria-hidden="true" />
                          <span className="sr-only">View job</span>
                        </span>
                      </span>
                    </a>
                  </motion.li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
