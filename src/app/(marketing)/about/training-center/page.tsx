import type { Metadata } from 'next';
import { getSectionPage } from '@/lib/content';
import { PageSections } from '@/components/sections/PageSections';

// Live's own title and description, read from tncld.webflow.io.
export const metadata: Metadata = {
  title: 'Dental Training Center in Franklin, TN',
  description:
    'Advanced dental education and laser training in Franklin, TN. A professional space for continuing education and hands-on learning.',
};

/**
 * "Training Center" (tncld#137), at `/about/training-center` — the live URL,
 * under the Webflow `about` folder. Until this page landed the URL was a
 * temporary redirect to /about.
 *
 * Built from the live page, not the export: the export still carries a third
 * split and a one-column band that live has folded into the second split.
 * Live's rental form posts to Webflow behind a reCAPTCHA; here it is the
 * FormPage mailto path, so there is no form handler to protect and no captcha.
 */
export default async function TrainingCenterPage() {
  const page = await getSectionPage('training-center');
  return <PageSections sections={page.sections} images={page.images} />;
}
