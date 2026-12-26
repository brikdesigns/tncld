import type { Metadata } from 'next';
import { getSectionPage } from '@/lib/content';
import { PageSections } from '@/components/sections/PageSections';

// Live's own title and description, read from tncld.webflow.io.
export const metadata: Metadata = {
  title: 'Tour Our Dental Office in Franklin, TN',
  description:
    'Take a virtual look inside our modern, state-of-the-art dental office in Franklin, TN designed for comfort and efficiency.',
};

/**
 * "Tour Our Office" (tncld#137), at `/about/tour-our-office` — the live URL,
 * under the Webflow `about` folder. Until this page landed the URL was a
 * temporary redirect to /about.
 *
 * Built from the live page, not the export: an interior hero, the office
 * Street View, a nine-photo gallery, the practice's reviews widget and the
 * closing "Still Have Questions?" band. Live also ships a hidden
 * `modal-gallery` section holding stray doctor-bio copy; it never renders and
 * is not carried over.
 */
export default async function TourOurOfficePage() {
  const page = await getSectionPage('tour-our-office');
  return <PageSections sections={page.sections} images={page.images} />;
}
