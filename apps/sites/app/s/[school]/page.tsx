import Link from 'next/link';
import { schoolFromSlug } from '../../../src/school';

/**
 * A school's front page.
 *
 * Statically generated on first request and rebuilt every five minutes -
 * incremental static regeneration, which is what the item asks for and
 * what this page is the right shape for. It is read far more often than
 * it is edited, and it is the top of the admissions funnel: rendering it
 * per request would put our API between a crawler and a page that has
 * not changed since March.
 *
 * `dynamicParams` is left at its default of true, which is the whole
 * point here. There is no list of schools to enumerate at build time -
 * schools sign up after the deployment exists - so a page is built the
 * first time somebody asks for that subdomain and cached from then on.
 * `generateStaticParams` returning a fixed list would mean redeploying
 * to onboard a school.
 *
 * Five minutes, written as a literal because Next reads route segment
 * config statically - an imported constant is not a constant it can see,
 * and it fails the build rather than quietly using a default. Five rather
 * than an hour because a head of school who fixes a typo and sees it an
 * hour later concludes the software is broken.
 */
export const revalidate = 300;

/**
 * No schools at build time, and that is the declaration rather than the
 * absence of one.
 *
 * Returning an empty list is how App Router is told "this route is
 * static, and every parameter arrives later". Without it the route is
 * marked dynamic and rendered per request - the build output says so,
 * `ƒ` rather than `●`, which is how this was caught - and the ISR the
 * item asks for never happens.
 *
 * A fixed list here would be worse than none: schools sign up after the
 * deployment exists, and enumerating them would mean redeploying to
 * onboard one.
 */
export function generateStaticParams(): { school: string }[] {
  return [];
}

export default async function SchoolHome({
  params,
}: {
  params: Promise<{ school: string }>;
}) {
  const { school: slug } = await params;
  const school = schoolFromSlug(slug);

  return (
    <>
      <section className="hero">
        <h1>{school.provisionalName}</h1>
        <p className="hero-lead">
          Admissions for the coming year are open. Tell us about your child and we will call
          you back.
        </p>
        <Link className="cta" href="/admissions">
          Enquire about a place
        </Link>
      </section>

      {/*
        Said out loud rather than filled with plausible content.

        There is no public endpoint returning a school's name, crest,
        address or prospectus - the API's only open door is the enquiry
        write. The name above is derived from the subdomain and is a
        stand-in, which is also why this page is not indexed yet: putting
        a made-up name for a real school into search results is worse
        than not being there.
      */}
      <section className="unbuilt">
        <h2>What is missing here</h2>
        <p>
          This page is the scaffold, not the school&rsquo;s site. The name above is derived
          from the web address rather than read from their record, because nothing public
          returns one yet. Until it does, these pages are served with{' '}
          <code>robots: noindex</code>.
        </p>
        <p className="unbuilt-item">
          The enquiry form arrives with <code>S2-PUB-02</code>.
        </p>
      </section>
    </>
  );
}
