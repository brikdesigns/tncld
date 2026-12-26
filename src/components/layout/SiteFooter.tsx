import Image from 'next/image';
import Link from 'next/link';
import { LEGAL_PAGES } from '@/lib/legal';
import { getFooterContent } from '@/lib/content';
import { PRACTICE_NAME } from './site-nav';
import './site-footer.css';

/**
 * Global marketing footer, rebuilt against the original's own `.nav_footer`
 * (tncld#129). It previously carried an "Explore" column mirroring the primary
 * nav and a "Legal" column, which was neither what the original renders nor
 * enough of it: the original has a brand blurb, three link groups — About,
 * Services, Patient Resources — and the practice's opening hours, and the
 * hours appeared nowhere in the rebuild at all.
 *
 * Heights are measured against the LIVE site, not the Webflow export, whose
 * footer is 456px against live's 1382 inner / 1848 total at 991 (tncld#170):
 * the original has FIVE groups — Legal is one of them, not a bottom-bar row —
 * and stacks to a single column at 991, not 767.
 *
 * Content comes from `dental.footer` via getFooterContent() — no copy is
 * hardcoded here, and the hours are the export's own, not invented.
 *
 * Native semantic markup: a <footer> contentinfo landmark and text-labelled
 * <nav>s, no runtime a11y JS. Hours are a <dl>, not a <nav>, because they are
 * name/value content rather than navigation.
 */
export async function SiteFooter() {
  const { blurb, groups, social, hours } = await getFooterContent();

  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          {/* Matches the original's footer, which repeats the header lockup
              (tncld#94). Decorative here: PRACTICE_NAME already names the
              practice in the copyright line below, so alt is empty rather than
              announcing the same words twice. */}
          <Image
            className="site-footer__brand-mark"
            src="/images/tncld-logo.svg"
            alt=""
            width={204}
            height={62}
          />
          <p className="site-footer__blurb">{blurb}</p>
          <ul className="site-footer__social" aria-label="Social media">
            {social.map((item) => (
              <li key={item.href}>
                <a href={item.href} target="_blank" rel="noopener noreferrer" aria-label={item.label}>
                  <Image src={item.icon} alt="" width={20} height={20} unoptimized />
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="site-footer__cols">
          {groups.map((group) => (
            <nav className="site-footer__col" key={group.title} aria-label={group.title}>
              <h2 className="site-footer__heading">
                <Link href={group.href}>{group.title}</Link>
              </h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <nav className="site-footer__col site-footer__legal" aria-label="Legal">
            <h2 className="site-footer__heading">Legal</h2>
            <ul>
              {LEGAL_PAGES.map((page) => (
                <li key={page.slug}>
                  <Link href={`/legal/${page.slug}`}>{page.title}</Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* A description list, not a nav — these are name/value pairs. The
              original renders the same seven rows as plain divs. */}
          <div className="site-footer__col site-footer__hours">
            <h2 className="site-footer__heading">{hours.title}</h2>
            <dl>
              {hours.days.map((row) => (
                <div className="site-footer__hours-row" key={row.day}>
                  <dt>{row.day}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      {/* The original's bottom bar: the copyright and the build credit. Its
          legal links are a fifth group in the columns, not part of this row
          (tncld#170, measured on tncld.webflow.io). The group lists the
          rebuild's five legal pages against the original's six links; the
          Notice of Privacy Practices and the Accessibility &
          Non-Discrimination Statement are required by this site's Compliance
          Profile (HIPAA 45 CFR § 164.520, ADA Title III), so a difference in
          titles is on purpose. */}
      <div className="site-footer__bar">
        <p className="site-footer__copyright">
          &copy; {PRACTICE_NAME}. All rights reserved.
        </p>
        <a
          className="site-footer__credit"
          href="https://brikdesigns.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          Built by Brik Designs
        </a>
      </div>
    </footer>
  );
}
