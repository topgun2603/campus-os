import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brandApi } from '../../../src/brand';
import { loadCourse } from '../../../src/load';
import { describe } from '../../../src/seo';
import { CourseView } from '../../../src/views';
import { requestBrand } from '../../brand';
import { requestStrings } from '../../strings';

type Params = Promise<{ slug: string }>;

/** Another seller's course is not on a white-label host at all (S4-PUB-24). */
const load = async (slug: string) => loadCourse(slug, brandApi(await requestBrand()));

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const { course } = await load(slug);
  if (course.kind !== 'ok') return { robots: { index: false, follow: true } };
  const c = course.data;
  const description = describe(c.summary ?? `${c.title}, a course by ${c.seller.name}. ${c.lessonCount} lessons.`);
  const url = `/courses/${c.slug}`;
  return {
    title: c.title,
    description,
    alternates: { canonical: url },
    openGraph: { type: 'website', url, title: c.title, description },
    twitter: { title: c.title, description },
  };
}

/** A course: what it is, who teaches it, what it costs. 404 when not on sale. */
export default async function CoursePage({ params }: { params: Params }) {
  const { slug } = await params;
  const [{ t, locale }, data] = await Promise.all([requestStrings(), load(slug)]);
  if (data.course.kind === 'notFound') notFound();
  return <CourseView data={data} t={t} locale={locale} />;
}
