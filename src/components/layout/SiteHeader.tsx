import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@brikdesigns/bds';
import { getHeaderContent, type HeaderUtilityLink } from '@/lib/content';
import { PRIMARY_NAV, APPOINTMENT_CTA, PRACTICE_NAME } from './site-nav';
import './site-header.css';

/**
 * Utility-bar glyphs, from Phosphor's fill set (MIT, in the tree through
 * @iconify-json/ph) — the same source Inquiry.tsx uses. Live draws these with
 * Font Awesome Pro, which is licensed to the Webflow site, not this codebase.
 */
const UTILITY_ICON_PATHS: Record<HeaderUtilityLink['icon'], string> = {
  phone:
    'M231.88 175.08A56.26 56.26 0 0 1 176 224C96.6 224 32 159.4 32 80a56.26 56.26 0 0 1 48.92-55.88a16 16 0 0 1 16.62 9.52l21.12 47.15v.12A16 16 0 0 1 117.39 96c-.18.27-.37.52-.57.77L96 121.45c7.49 15.22 23.41 31 38.83 38.51l24.34-20.71a8 8 0 0 1 .75-.56a16 16 0 0 1 15.17-1.4l.13.06l47.11 21.11a16 16 0 0 1 9.55 16.62',
  address:
    'M128 16a88.1 88.1 0 0 0-88 88c0 75.3 80 132.17 83.41 134.55a8 8 0 0 0 9.18 0C136 236.17 216 179.3 216 104a88.1 88.1 0 0 0-88-88m0 56a32 32 0 1 1-32 32a32 32 0 0 1 32-32',
  message:
    'M232 64v128a16 16 0 0 1-16 16H83l-32.6 28.16l-.09.07A15.9 15.9 0 0 1 40 240a16.05 16.05 0 0 1-6.79-1.52A15.84 15.84 0 0 1 24 224V64a16 16 0 0 1 16-16h176a16 16 0 0 1 16 16',
};

function UtilityLink({ link }: { link: HeaderUtilityLink }) {
  const body = (
    <>
      <svg className="site-header__utility-icon" viewBox="0 0 256 256" aria-hidden="true" focusable="false">
        <path fill="currentColor" d={UTILITY_ICON_PATHS[link.icon]} />
      </svg>
      <span>{link.label}</span>
    </>
  );
  // Internal routes go through Link; `tel:` and the map URL are plain anchors.
  if (link.href.startsWith('/')) {
    return (
      <Link href={link.href} className="site-header__utility-link">
        {body}
      </Link>
    );
  }
  return (
    <a
      href={link.href}
      className="site-header__utility-link"
      {...(link.external
        ? { target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${link.label} (opens in a new tab)` }
        : {})}
    >
      {body}
    </a>
  );
}

/**
 * Global marketing header: the utility bar (phone, address, Contact Us —
 * tncld#304), brand home link, primary nav, and the appointment CTA. Native
 * semantic markup only — a real <header> banner landmark and <nav>s with
 * accessible names — mirroring the legal shell's approach (no runtime a11y
 * JS). The mega-menu behavior in the Figma spec (tncld#39, `top-navigation`)
 * is deferred; a flat accessible nav ships first.
 */
export async function SiteHeader() {
  const { utility } = await getHeaderContent();

  return (
    <header className="site-header">
      <nav className="site-header__utility" aria-label="Contact">
        <ul className="site-header__utility-list">
          {utility.map((link) => (
            <li key={link.href}>
              <UtilityLink link={link} />
            </li>
          ))}
        </ul>
      </nav>
      <div className="site-header__inner">
        {/* The client's own mark, as the original header shows it (tncld#94).
            This rendered PRACTICE_NAME as plain text, so the rebuild shipped a
            client marketing site with no client logo. The asset is the export's
            `images/tndlc-logo.svg` — a white-fill lockup, corrected here to the
            practice's actual initials — localised into public/ rather than
            hotlinked. The link is the accessible name, so alt carries it. */}
        <Link href="/" className="site-header__brand">
          <Image
            src="/images/tncld-logo.svg"
            alt={`${PRACTICE_NAME} — home`}
            width={204}
            height={62}
            priority
          />
        </Link>
        <nav className="site-header__nav" aria-label="Primary">
          <ul className="site-header__nav-list">
            {PRIMARY_NAV.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="site-header__nav-link">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Button href={APPOINTMENT_CTA.href} variant="primary">
          {APPOINTMENT_CTA.label}
        </Button>
      </div>
    </header>
  );
}
