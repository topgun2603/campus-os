/**
 * The apex, which is not a school.
 *
 * `campus-sites.lurasoftwaresolutions.com` with no subdomain reaches this. It is deliberately not a
 * school page and deliberately not an error: somebody typing the bare
 * domain is looking for us, not for one of our customers, and a 404 here
 * would be the platform telling its own visitors they do not exist.
 *
 * What eventually belongs here is the marketing site. Until somebody
 * builds it, this says what the domain is for rather than rendering an
 * empty page that looks like a deployment that failed.
 */
export default function Apex() {
  return (
    <main className="apex">
      <h1>
        <img className="apex-logo" src="/brand/realtime-schools-logo.svg" alt="Realtime Schools" width={281} height={202} />
      </h1>
      <p className="apex-line">Learn. Grow. Lead.</p>
      <p>
        Every school on Realtime Schools has its own address. If you are looking for a particular
        school, its web address is the one on their prospectus — something like{' '}
        <code>greenwood.campus-sites.lurasoftwaresolutions.com</code>.
      </p>
      <p className="apex-note">
        The marketing site is not built yet. Schools&rsquo; own pages are, and are served from
        this same deployment.
      </p>
    </main>
  );
}
