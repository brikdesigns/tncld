'use client';

import { useRef, useState } from 'react';
import type { StreetViewSection } from '@/lib/content';

/**
 * The office Street View on /about/tour-our-office (tncld#137).
 *
 * Reproduces live's `section-tour` embed: the frame starts with
 * `pointer-events: none` so a visitor scrolling the page is never caught by the
 * map, and a full-cover button sits over it. Activating the button hands the
 * frame its pointer events, moves focus into it and removes itself — the same
 * three steps live's inline `onclick` runs. Live's button already carries an
 * accessible name; the rebuild keeps it rather than relying on the hint chip.
 */
export function StreetView({ section }: { section: StreetViewSection }) {
  const [active, setActive] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

  return (
    <section className="section-street-view" aria-label={section.title}>
      <div className="section-street-view__frame">
        <iframe
          ref={frameRef}
          className={`section-street-view__map${
            active ? ' section-street-view__map--active' : ''
          }`}
          title={section.title}
          src={section.src}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
        />
        {active ? null : (
          <button
            type="button"
            className="section-street-view__activate"
            aria-label={section.activateLabel}
            onClick={() => {
              setActive(true);
              frameRef.current?.focus();
            }}
          >
            <span className="section-street-view__hint">{section.hint}</span>
          </button>
        )}
      </div>
    </section>
  );
}
