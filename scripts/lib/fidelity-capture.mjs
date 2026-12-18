// fidelity-capture.mjs — the capture + banding half of the fidelity harness,
// shared by scripts/fidelity-shot.mjs and scripts/fidelity-rhythm.mjs (tncld#107).
//
// Extracted so the two scripts cannot disagree about what "band N" is. The rhythm
// script's whole value is attributing a band's missing height to whitespace or to
// content, and that is meaningless if its band N is not fidelity-shot's band N.
// One `buildBands` and one `capture` make the bands identical by construction.
//
// Moved verbatim from fidelity-shot.mjs; the reasoning in the comments below
// (tncld#118, #142, #164, #169) is that script's history and travels with the code.
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { assertIsRebuild } from './assert-rebuild.mjs';
import { key, pairHeadings, assertBandsNonNegative } from './pair-headings.mjs';

// The rebuild route → the export file that renders the same page. The three
// `/about/*` entries are nested because that is where the ORIGINAL serves them
// (Webflow `about` folder, parentId 697648d22cb71ab803455a08) — tncld#92 moved
// the rebuild's routes to match, so the two sides line up on both ends.
export const ROUTES = {
  '/': { orig: 'index.html', rebuild: '/' },
  '/about': { orig: 'about.html', rebuild: '/about' },
  '/services': { orig: 'services.html', rebuild: '/services' },
  '/patient-resources': { orig: 'patient-resources.html', rebuild: '/patient-resources' },
  '/about/technology': { orig: 'about/technology.html', rebuild: '/about/technology' },
  '/about/meet-the-doctors': {
    orig: 'about/meet-the-doctors.html',
    rebuild: '/about/meet-the-doctors',
  },
  '/about/why-laser-dentistry': {
    orig: 'about/why-laser-dentistry.html',
    rebuild: '/about/why-laser-dentistry',
  },
};

export const DEFAULTS = {
  origin: 'http://127.0.0.1:8899',
  // `localhost`, NOT `127.0.0.1` (tncld#118). Next 16's dev server answers 403 on
  // every /_next/static/chunks/* for a non-localhost origin, so the rebuild
  // renders UNHYDRATED — and the harness used to screenshot and measure that,
  // reporting a normal-looking band table. The export server on :8899 is plain
  // static files and has no such rule, so it keeps its address.
  rebuildOrigin: 'http://localhost:3000',
  // Generous because the export's story posters are 2.7MB animated GIFs served
  // from image.mux.com; they decode in ~8s on a warm connection (tncld#142).
  imageTimeoutMs: 60000,
};

// The original's reveals hold ~4 sections at opacity 0 until they scroll into
// view, so a full-page screenshot catches them blank. For a STATIC comparison
// the reveals must simply be off in both renders, so force every element
// visible after load.
//
// They are driven by Webflow IX2, NOT by GSAP — this comment used to say
// "GSAP/ScrollTrigger gate the original's reveals", which tncld#96 measured as
// false: `ScrollTrigger.getAll()` returns 0 on the rendered export. ScrollSmoother
// does 404 from cdnjs (Club GreenSock plugin), but nothing on the page uses it.
// Motion fidelity belongs to scripts/motion-shot.mjs; see
// markdown/fidelity-method.md § Step 5.
const REVEAL = `
  for (const el of document.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.opacity === '0') el.style.setProperty('opacity', '1', 'important');
    if (cs.visibility === 'hidden') el.style.setProperty('visibility', 'visible', 'important');
  }
`;

/**
 * Force every image to decode, and refuse to measure a page where one did not
 * (tncld#142).
 *
 * The scroll walk used to be the whole mechanism, and it does not work
 * for a slow lazy image: it dwells 80ms per 800px step and then returns to the
 * top, which CANCELS a fetch that has not committed. The original's three
 * patient-story posters are 2.7MB animated GIFs from image.mux.com and never
 * survived it, so `/`'s story band was measured with all three collapsed to a
 * 20px line-box — 236px per card against the 576px they actually render at
 * 991. That is 1,286px of the original's height on `/` alone, and every band-7
 * number on tncld#102, #106, #131 and #133 was recorded against it.
 *
 * More time does not fix it. Measured at 991 on the export, three sequences:
 *
 *   walk 800px/80ms -> scrollTo(0,0) -> 600ms   card 236.0px  poster 0x0
 *   same walk, 10s settle at top                card 236.0px  poster 0x0
 *   parked in view, 600ms                       card 576.0px  poster 640x360
 *
 * So the gate cannot be a longer wait, and it cannot be "scroll each one into
 * view" either — 32 of the export's 43 images sit inside collapsed tab panels
 * and modals, where `scrollIntoView` is a no-op and the loop never converges.
 *
 * Flipping `loading` to `eager` is the mechanism that does work: per the HTML
 * spec's lazy-loading model the change starts the load immediately, with no
 * dependence on where the viewport happens to be. All 43 decode.
 *
 * A timeout here is a HARD FAILURE, the same shape as the wrong-page and
 * never-hydrated guards in lib/assert-rebuild.mjs, and for the same reason: a
 * partial capture still prints a plausible band table, and a wrong number that
 * looks right is worse than a crash.
 *
 * @returns {Promise<number>} always 0 — a non-zero count throws
 */
async function settleImages(page, label, imageTimeoutMs) {
  const list = () =>
    page.evaluate(() =>
      [...document.images]
        .filter((i) => !(i.complete && i.naturalWidth > 0))
        .map((i) => i.currentSrc || i.src || '(no src)'),
    );

  await page.evaluate(() => {
    for (const img of document.images) {
      img.loading = 'eager';
      img.fetchPriority = 'high';
    }
  });
  await page
    .waitForFunction(
      () => [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      null,
      { timeout: imageTimeoutMs },
    )
    .catch(async () => {
      const stuck = await list();
      throw new Error(
        `${label}: ${stuck.length} image(s) never decoded within ` +
          `${imageTimeoutMs}ms, so this page's height is not the ` +
          `height it renders at. Measuring it would report a collapsed image ` +
          `box as a fidelity delta (tncld#142). Undecoded:\n  ` +
          stuck.slice(0, 10).join('\n  ') +
          (stuck.length > 10 ? `\n  …and ${stuck.length - 10} more` : ''),
      );
    });
  return 0;
}

/**
 * Load one render, settle it, and read its heading anchors and height.
 *
 * @param {string} url
 * @param {'orig'|'rebuild'} label
 * @param {string[]} keys normalised drifted strings to find section boxes for
 * @param {{width: number, imageTimeoutMs: number, outDir?: string|null}} opts
 *   `outDir: null` skips the full-page screenshot (fidelity-rhythm measures
 *   geometry and writes no images).
 */
export async function capture(url, label, keys, { width, imageTimeoutMs, outDir }) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  const failed = new Set();
  page.on('requestfailed', (r) => failed.add(new URL(r.url()).host));

  // The rebuild cannot wait on `networkidle`: its hero is an autoplaying HLS
  // loop since tncld#97, so segments keep arriving and the network is never
  // idle — the wait just burns the full timeout. The export on :8899 is static
  // files, does go idle, and its screenshots depend on that, so it keeps it.
  const settle = label === 'rebuild' ? 'load' : 'networkidle';
  const response = await page
    .goto(url, { waitUntil: settle, timeout: 90000 })
    .catch((e) => console.error(`${label} nav: ${e.message}`));
  if (label === 'rebuild') await assertIsRebuild(page, label);
  // Lazy images only decode once scrolled into view; walk the page so anything
  // viewport-driven that is not an <img> has been through the fold.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 800) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 80));
    }
    window.scrollTo(0, 0);
  });
  const undecoded = await settleImages(page, label, imageTimeoutMs);
  await page.evaluate(REVEAL);
  await page.waitForTimeout(600);

  // Heading text -> absolute y. Only h1/h2 so a card subtitle cannot become a
  // band boundary; both renders are keyed by the same normalised strings.
  const headings = await page.evaluate(() =>
    [...document.querySelectorAll('h1, h2')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
          y: Math.round(r.top + window.scrollY),
          h: Math.round(r.height),
        };
      })
      .filter((x) => x.text && x.h > 0),
  );
  // A confirmed-drifted heading's SECTION box, not a heading-to-heading slice.
  // The slice is wrong here: it would run from the drifted heading to the next
  // shared one, so it swallows the following section's lead-in padding and
  // leaves the drifted section's own. On /about/why-laser-dentistry at 991 that
  // is the difference between band 4 reading 84.3% and 104.8%.
  const driftRegions = keys.length
    ? await page.evaluate((wanted) => {
        const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const out = [];
        for (const el of document.querySelectorAll('h1, h2')) {
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
          if (!wanted.includes(norm(text))) continue;
          const box = el.closest('section') ?? el;
          const r = box.getBoundingClientRect();
          out.push({
            text,
            y: Math.round(r.top + window.scrollY),
            h: Math.round(r.height),
            // Recorded so a reader can see WHAT was excised. `heading` means no
            // <section> wrapped it and only the heading's own box came out,
            // which understates the excision rather than overstating it.
            from: box === el ? 'heading' : `section.${box.className || '(unclassed)'}`,
          });
        }
        return out;
      }, keys)
    : [];

  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  if (outDir) await page.screenshot({ path: join(outDir, `${label}-full.png`), fullPage: true });
  return { page, browser, response, headings, height, failed: [...failed], undecoded, driftRegions };
}

// The export is a FILE tree (`about/why-laser-dentistry.html`); the live Webflow
// site serves ROUTES (`/about/why-laser-dentistry`). Appending the export
// filename to a live origin 404s, so the path is chosen from the origin rather
// than assumed. Loopback means the export server, anything else means the live
// site — the only non-loopback origin that is allow-listed is tncld.webflow.io
// (brik-llm#3080), and tncld.com is deliberately not (tncld#44 makes it the
// rebuild). Reach for the live origin to settle ONE band, not for a sweep: the
// export's footer is ~950px shorter than the live one, which contaminates the
// last band and the page total on every route (tncld#166).
export function originUrl(origin, target) {
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(origin);
  return `${origin}${isLoopback ? `/${target.orig}` : (target.live ?? target.rebuild)}`;
}

/**
 * Pair the two renders' headings and slice both into the same bands.
 *
 * A band boundary must exist in BOTH renders, else the slices drift apart.
 * Paired in document order (tncld#169): a text-keyed Map kept the LAST repeat, so
 * the rebuild's footer h2 `About` captured the page's own `About` band.
 * Footer/nav chrome is deliberately NOT excluded from banding here — tncld#170
 * needs the footer's own box, and excluding it would hide the deficit it measures.
 *
 * @param {{headings: object[], height: number}} a original capture
 * @param {{headings: object[], height: number, driftRegions: object[]}} b rebuild capture
 * @param {string[]|null} driftKeys null = no manifest
 */
export function buildBands(a, b, driftKeys) {
  const { shared, onlyAHeads, onlyBHeads } = pairHeadings(a.headings, b.headings);
  assertBandsNonNegative(shared, a.height, b.height);

  const driftKeySet = new Set(driftKeys ?? []);
  const overlap = (y, h, from, to) => Math.max(0, Math.min(y + h, to) - Math.max(y, from));

  const bands = [];
  for (let i = 0; i < shared.length; i++) {
    const start = shared[i];
    const next = shared[i + 1];
    const aFrom = start.aY;
    const aTo = next ? next.aY : a.height;
    const bFrom = start.bY;
    const bTo = next ? next.bY : b.height;

    const strandedA = onlyAHeads.filter((h) => h.y > aFrom && h.y < aTo);
    const strandedB = onlyBHeads.filter((h) => h.y > bFrom && h.y < bTo);

    // A rename shows up as a one-sided heading on BOTH sides of the same band.
    // The content corresponds, so nothing is excised — trimming the rebuild while
    // the original keeps its full height would invent a deficit the size of the
    // renamed section.
    const renamed = strandedA.length > 0 && strandedB.length > 0;

    // Only the portion of a drifted section that actually lies in this band, so a
    // section straddling a boundary is not double-counted.
    const excised = renamed
      ? []
      : b.driftRegions
          .map((r) => ({ ...r, clipped: overlap(r.y, r.h, bFrom, bTo) }))
          .filter((r) => r.clipped > 0);
    const excisedPx = excised.reduce((n, r) => n + r.clipped, 0);

    bands.push({
      n: i + 1,
      heading: start.text,
      a: { y: aFrom, h: aTo - aFrom },
      b: { y: bFrom, h: bTo - bFrom, excisedPx, excised },
      renamed: renamed
        ? { inOriginal: strandedA.map((h) => h.text), inRebuild: strandedB.map((h) => h.text) }
        : null,
      // Reported, never acted on. A one-sided heading with no drift confirmation
      // is as likely to be a heading-LEVEL difference in matching content (the
      // rebuild's footer group titles are h2, the original's h4) as extra copy.
      unconfirmed: strandedB.filter((h) => !driftKeySet.has(key(h.text))).map((h) => h.text),
      // A section the rebuild does not render. Never excised — the deficit it
      // creates is the whole point of measuring.
      missingInRebuild: renamed ? [] : strandedA.map((h) => h.text),
    });
  }
  return {
    bands,
    onlyA: onlyAHeads.map((h) => h.text),
    onlyB: onlyBHeads.map((h) => h.text),
  };
}

/**
 * Strings check-export-drift found on the live page and not in the export, for
 * `route`. `null` means no manifest — a different state from "none drifted", and
 * callers report which.
 */
export function loadDriftKeys(driftPath, route, who) {
  if (!existsSync(driftPath)) return null;
  try {
    const manifest = JSON.parse(readFileSync(driftPath, 'utf8'));
    return (manifest.routes?.[route] ?? []).map(key);
  } catch (e) {
    console.error(`${who}: ${driftPath} is unreadable (${e.message}); continuing without it.`);
    return null;
  }
}
