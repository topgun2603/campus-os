import type { Metadata } from 'next';
import { schoolFromSlug } from '../../../../src/school';
import { EnquiryForm } from './EnquiryForm';

/**
 * The admissions page, which is the top of the entire funnel.
 *
 * Statically generated and cached, with the form as the only client
 * component on it. That split is the point: the words a parent arrives
 * on from Google are in the HTML, and the interactive part hydrates
 * afterwards. A page whose content only exists after JavaScript runs is
 * a page a crawler does not index and a parent on a slow connection
 * waits for - and this is the one page where that costs a school an
 * enrolment.
 */
export const revalidate = 300;

export function generateStaticParams(): { school: string }[] {
  // Nothing at build time, everything on demand. Schools sign up after
  // the deployment exists; see the note on the school's home page.
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ school: string }>;
}): Promise<Metadata> {
  const { school: slug } = await params;
  const school = schoolFromSlug(slug);
  return {
    title: 'Admissions',
    description: `Enquire about a place at ${school.provisionalName}.`,
  };
}

export default async function Admissions({
  params,
}: {
  params: Promise<{ school: string }>;
}) {
  const { school: slug } = await params;
  const school = schoolFromSlug(slug);

  return (
    <>
      <section className="hero">
        <h1>Admissions</h1>
        <p className="hero-lead">
          Tell us about your child and {school.provisionalName} will call you back. It takes a
          minute, and it is not an application — nobody is committed to anything.
        </p>
      </section>

      {/*
        The school's name is passed in rather than read inside the form,
        because the form is a client component and the name is a server
        fact. Fetching it again on the client would be a second request
        for something already on the page.
      */}
      <EnquiryForm schoolName={school.provisionalName} />
    </>
  );
}
