/**
 * Structured data for search engines (schema.org, as JSON-LD).
 *
 * A job page carries a `JobPosting` with the fields Google's job rich result
 * requires - title, description, datePosted, hiringOrganization and
 * jobLocation - and the salary band, which every posting on this network
 * shows. Only what the posting says goes in.
 */
import type { Job, JobSummary, JobType, School } from './careers-api.ts';
import { absolute, siteName } from './site.ts';

type Json = Record<string, unknown>;

const EMPLOYMENT: Record<JobType, string> = { full_time: 'FULL_TIME', part_time: 'PART_TIME', contract: 'CONTRACTOR' };

export function jobPostingJsonLd(job: Job): Json {
  const description = [
    `<p>${escapeHtml(job.summary)}</p>`,
    `<h3>What you will do</h3><ul>${job.responsibilities.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`,
    `<h3>What we are looking for</h3><ul>${job.requirements.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`,
  ].join('');
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description,
    identifier: { '@type': 'PropertyValue', name: job.school.name, value: job.id },
    datePosted: job.postedAt,
    ...(job.closesAt ? { validThrough: job.closesAt } : {}),
    employmentType: EMPLOYMENT[job.type],
    hiringOrganization: { '@type': 'Organization', name: job.school.name, sameAs: absolute(`/schools/${job.school.slug}`) },
    jobLocation: {
      '@type': 'Place',
      address: { '@type': 'PostalAddress', addressLocality: job.school.city, addressRegion: job.school.state, addressCountry: 'IN' },
    },
    baseSalary: {
      '@type': 'MonetaryAmount',
      currency: 'INR',
      value: { '@type': 'QuantitativeValue', minValue: job.salary.minMonthly, maxValue: job.salary.maxMonthly, unitText: 'MONTH' },
    },
    experienceRequirements: { '@type': 'OccupationalExperienceRequirements', monthsOfExperience: job.experience.minYears * 12 },
    ...(job.subject ? { occupationalCategory: job.subject } : {}),
    totalJobOpenings: job.openings,
    directApply: true,
    url: absolute(`/jobs/${job.slug}`),
  };
}

export function schoolJsonLd(school: School): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'School',
    name: school.name,
    url: absolute(`/schools/${school.slug}`),
    ...(school.founded === null ? {} : { foundingDate: String(school.founded) }),
    address: { '@type': 'PostalAddress', streetAddress: school.address, addressLocality: school.city, addressRegion: school.state, addressCountry: 'IN' },
  };
}

export function websiteJsonLd(): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName(),
    url: absolute('/'),
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absolute('/jobs')}?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function jobListJsonLd(jobs: JobSummary[]): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: jobs.map((j, i) => ({ '@type': 'ListItem', position: i + 1, url: absolute(`/jobs/${j.slug}`) })),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * JSON for a `<script type="application/ld+json">`. `<`, `>` and `&` are
 * escaped so a job titled "</script><script>..." stays data.
 */
export function jsonLdText(data: Json | Json[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/** A meta description: one line, at most 160 characters, cut at a word. */
export function describe(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:-]+$/, '')}…`;
}
