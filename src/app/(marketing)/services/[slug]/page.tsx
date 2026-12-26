import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ResourcePage } from '@/components/content/ResourcePage';
import { getServiceDetail, getServiceDetailSlugs } from '@/lib/content';

// Only the known service slugs exist; anything else 404s.
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getServiceDetailSlugs()).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await getServiceDetail(slug);
  if (!page) return {};
  return { title: page.title, description: page.lede };
}

/**
 * Service detail (tncld#61 route, tncld#68 content) — one dynamic route per
 * service, its section-structured copy migrated from the Notion "TNCLD Website"
 * DB (tncld#56) and rendered through the shared resource template.
 */
export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await getServiceDetail(slug);
  if (!page) notFound();
  return <ResourcePage page={page} />;
}
