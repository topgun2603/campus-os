import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { schoolFromSlug } from '../../../src/school';

/**
 * One school's pages.
 *
 * Everything under here arrived through the middleware's rewrite, so the
 * address bar still says `greenwood.campus-sites.lurasoftwaresolutions.com/admissions` while the
 * router sees `/s/greenwood/admissions`. Links are therefore written
 * without the prefix - `/admissions`, not `/s/greenwood/admissions` -
 * because the reader's address bar never had it, and a link that put it
 * there would be the platform's URL structure leaking onto a school's
 * banner.
 *
 * The caching lives on the page rather than here. A layout's revalidate
 * would apply to every route below it, including the enquiry form
 * S2-PUB-02 adds - and a cached POST target is a form that submits to a
 * stale page.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ school: string }>;
}): Promise<Metadata> {
  const { school: slug } = await params;
  const school = schoolFromSlug(slug);

  return {
    title: {
      // The school's name leads and ours does not appear at all. This is
      // their page on their address; a platform name in the tab title is
      // an advertisement on somebody else's prospectus.
      default: school.provisionalName,
      template: `%s · ${school.provisionalName}`,
    },
    description: `Admissions and school information for ${school.provisionalName}.`,
    /*
     * Not indexed yet, and that is deliberate.
     *
     * These pages currently render a placeholder name derived from the
     * subdomain rather than the school's own. Letting a crawler index
     * that would put a made-up name for a real school into search
     * results, and the page that eventually replaces it would inherit
     * the ranking of the wrong title. The flag comes off with the
     * endpoint that returns real content.
     */
    robots: { index: false, follow: false },
  };
}

export default async function SchoolLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ school: string }>;
}) {
  const { school: slug } = await params;
  const school = schoolFromSlug(slug);

  return (
    <div className="site">
      <header className="site-head">
        <Link className="site-name" href="/">
          {school.provisionalName}
        </Link>
        <nav className="site-nav" aria-label="School">
          <Link href="/admissions">Admissions</Link>
        </nav>
      </header>

      <main className="site-main">{children}</main>

      <footer className="site-foot">
        <p>
          {school.provisionalName} · powered by Realtime Schools — Learn. Grow. Lead.
        </p>
      </footer>
    </div>
  );
}
