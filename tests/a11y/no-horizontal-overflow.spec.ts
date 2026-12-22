import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * No horizontal scroll on the REBUILD — tncld#139.
 *
 * `scripts/test-review-widget-width.js` measures `tncld.com`, the legacy Webflow
 * site, so it cannot see a regression in the Next.js rebuild. `/` (+2px) and
 * `/patient-resources` (+41px) overflowed at 479 and nothing noticed either
 * when they appeared or when they went away.
 *
 * This sits beside the axe sweep so it runs where that does: the `staging` ->
 * `main` promotion PR, against the deploy-preview, via `npm run test:a11y`
 * (the shared `site-a11y` workflow runs the whole `tests/a11y` directory).
 * It is also WCAG 1.4.10 Reflow evidence: a page that scrolls sideways at a
 * narrow width fails it.
 *
 * Routes are read from `public-routes.spec.ts`, the list
 * `scripts/assert-a11y-routes.mjs` already keeps equal to `src/app/`, so a new
 * page is covered the moment it is added there. The spec is not imported
 * because importing it would register its axe tests a second time.
 */

/** The four Webflow breakpoints the fidelity harness uses, plus a common handset. */
const WIDTHS = [1440, 991, 767, 479, 360] as const;

/** Sub-pixel layout can round `scrollWidth` up by one; the defects this guards were 2px and 41px. */
const TOLERANCE_PX = 1;

const ROUTES = [
  ...new Set(
    [...readFileSync(join(__dirname, 'public-routes.spec.ts'), 'utf8').matchAll(/path:\s*'([^']+)'/g)].map(
      (m) => m[1],
    ),
  ),
];

for (const path of ROUTES) {
  for (const width of WIDTHS) {
    test(`${path} @${width}: no horizontal overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);

      const { scrollWidth, clientWidth, offenders } = await page.evaluate(() => {
        const root = document.documentElement;
        const clientWidth = root.clientWidth;
        const wide: { el: string; right: number }[] = [];
        for (const el of document.body.querySelectorAll('*')) {
          const right = Math.round(el.getBoundingClientRect().right);
          if (right > clientWidth) {
            const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/)[0] : '';
            wide.push({ el: el.tagName + (cls ? `.${cls}` : ''), right });
          }
        }
        return {
          scrollWidth: root.scrollWidth,
          clientWidth,
          offenders: wide.sort((a, b) => b.right - a.right).slice(0, 6),
        };
      });

      // The widest elements go in the message so a failure names its cause
      // instead of just a number.
      expect(
        scrollWidth,
        `scrollWidth ${scrollWidth} > clientWidth ${clientWidth}. Widest: ${JSON.stringify(offenders)}`,
      ).toBeLessThanOrEqual(clientWidth + TOLERANCE_PX);
    });
  }
}
