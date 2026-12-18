// fidelity-shot.mjs — the fidelity-verification harness for tncld#95 AC2,
// reused by #92 for the interior pages.
//
// Captures the original and the rebuild side by side, sliced into the same
// content bands, so a visual gap is a diff between two images rather than a
// judgement call.
//
// WHY THE ORIGINAL IS A LOCAL SERVER, NOT tncld.com
// tncld.com and tncld.webflow.io are both egress-blocked from an agent sandbox
// (ADR-036). The checked-in Webflow export renders faithfully on localhost,
// which IS allow-listed. Run `scripts/check-export-drift.mjs` first — it proves
// the export's copy still matches the live site, which is what makes it a
// legitimate stand-in.
//
// WHY BANDS ARE ANCHORED ON HEADINGS, NOT ON <section> ELEMENTS
// The original groups its 12 content sections into 8 <section> elements; the
// rebuild renders 12. Slicing by element would compare mismatched regions. Each
// band is instead anchored on the y-offset of a heading that appears in both
// renders, so band N is the same content in both images by construction.
//
// WHY A REBUILD-ONLY HEADING IS NOT AUTOMATICALLY A DEFECT (tncld#164)
// A heading present in one render only used to be reported and then silently
// swallowed into the band above it, whose height then carried a whole section
// the other side never had. That cost tncld#151 its premise: the ticket was
// filed on a "+526px overshoot on one split" where the split measures 858px
// against 861px, and the overshoot is `Beyond Traditional Procedures` — a
// section the LIVE Webflow site has and the 2026-02-11 export does not.
//
// The two directions are not symmetric, so they are not handled symmetrically:
//
//   rebuild-only, and check-export-drift confirms the string is live-but-absent
//     -> the EXPORT is stale here. Excise the section's own box from the band
//        and from the page total; it cannot count against the rebuild.
//   rebuild-only, unconfirmed
//     -> reported, never trimmed. The rebuild's footer group titles are h2 where
//        the original's are h4, which is a heading-level difference in matching
//        chrome, not extra content — trimming those invented a 65% band.
//   original-only
//     -> a section the rebuild is MISSING. Never trimmed; that is a real defect
//        and the deficit has to keep showing.
//   one-sided on BOTH sides inside the same band
//     -> a renamed heading (the export's `Technology That Elevates Your Care`
//        against the live `Where Comfort Meets Precision`). The content
//        corresponds, so neither side is trimmed.
//
// Confirmation comes from a manifest, not from this script guessing:
//   node scripts/check-export-drift.mjs --out .fidelity/export-drift.json
// With no manifest nothing is trimmed and every one-sided heading is reported
// `unconfirmed` — the safe default, and visibly not the useful one.
//
// Usage:
//   node scripts/fidelity-shot.mjs --route /
//   node scripts/fidelity-shot.mjs --route /about --width 767
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { key } from './lib/pair-headings.mjs';
import { ROUTES, DEFAULTS, capture, originUrl, buildBands, loadDriftKeys } from './lib/fidelity-capture.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

// ROUTES, the capture mechanics and the banding live in lib/fidelity-capture.mjs
// so fidelity-rhythm.mjs (tncld#107) measures the SAME bands. The reasoning for
// each of them (tncld#118, #142, #164, #169) is documented there.
const route = arg('route', '/');
const width = Number(arg('width', 1440));
const origin = arg('orig-origin', DEFAULTS.origin);
const rebuildOrigin = arg('rebuild-origin', DEFAULTS.rebuildOrigin);
const outDir = arg('out', join('.fidelity', route === '/' ? 'home' : route.slice(1), String(width)));
const imageTimeoutMs = Number(arg('image-timeout', DEFAULTS.imageTimeoutMs));
const driftPath = arg('drift', join('.fidelity', 'export-drift.json'));

// `key` (lib/pair-headings.mjs) is the one normalisation on both sides of every
// comparison in this file: heading to heading, and heading to drifted string.

// Strings check-export-drift found on the live page and not in the export, for
// THIS route. `null` means no manifest — a different state from "none drifted",
// and the report says which.
const driftKeys = loadDriftKeys(driftPath, route, 'fidelity-shot');
// The gate on the failure this whole mechanism exists to stop. Absent a
// manifest the numbers below are RAW, and a raw number on a drifted route reads
// as a layout defect — which is exactly how tncld#151 was filed. It has to be
// loud at the point of use, because `driftManifest.present: false` sitting in
// report.json is only found by someone who already suspects the problem.
if (driftKeys === null) {
  console.error(
    `\n!! fidelity-shot: no drift manifest at ${driftPath} — figures below are RAW.\n` +
      `   A section the live site has and the export lacks will read as a layout\n` +
      `   defect on this route (tncld#151/#164). Generate it first:\n` +
      `     export WEBFLOW_API_TOKEN="$(op read 'op://Development/v7yjeqrzuqolnt7boicclvheb4/credential')"\n` +
      `     node scripts/check-export-drift.mjs --out ${driftPath}\n`,
  );
}

const target = ROUTES[route];
if (!target) {
  console.error(`fidelity-shot: unknown route ${route}. Known: ${Object.keys(ROUTES).join(', ')}`);
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const captureOpts = { width, imageTimeoutMs, outDir };
const a = await capture(originUrl(origin, target), 'orig', [], captureOpts);
// Only the rebuild side is excised. A drifted string is one the LIVE site has
// and the export lacks, so by construction it can only be found in the rebuild.
const b = await capture(`${rebuildOrigin}${target.rebuild}`, 'rebuild', driftKeys ?? [], captureOpts);

const { bands, onlyA, onlyB } = buildBands(a, b, driftKeys);

const slug = (t) => key(t).replace(/ /g, '-').slice(0, 40) || 'band';

// `clip` alone is bounded by the viewport, so a band below the fold throws
// "Clipped area is … outside the resulting image". Pair it with fullPage so the
// clip is taken against the whole document.
const bandShot = (page, path, y, h, docHeight) =>
  page.screenshot({
    path,
    fullPage: true,
    clip: { x: 0, y: Math.max(0, y), width, height: Math.max(1, Math.min(h, docHeight - y)) },
  });

for (const band of bands) {
  const name = `${String(band.n).padStart(2, '0')}-${slug(band.heading)}`;
  await bandShot(a.page, join(outDir, `${name}--orig.png`), band.a.y, band.a.h, a.height);
  await bandShot(b.page, join(outDir, `${name}--rebuild.png`), band.b.y, band.b.h, b.height);
}

// Page total on the same basis as the bands. `rebuild` stays the raw document
// height — it is never overwritten, so the adjustment is always auditable
// against it.
const excisedTotal = bands.reduce((n, x) => n + x.b.excisedPx, 0);

const report = {
  route,
  width,
  outDir,
  fullHeight: {
    orig: a.height,
    rebuild: b.height,
    deltaPx: b.height - a.height,
    // The comparable figure: the rebuild with sections the export is stale for
    // taken out. Equal to `rebuild` when nothing was confirmed.
    rebuildAdjusted: b.height - excisedTotal,
    deltaAdjustedPx: b.height - excisedTotal - a.height,
  },
  // `driftManifest` says which of the three states this run is in, because a
  // clean report means something different in each: "no manifest" is untested,
  // "no drifted strings for this route" is tested and clean.
  driftManifest: driftKeys === null
    ? { path: driftPath, present: false, note: 'no manifest — nothing excised, one-sided headings reported unconfirmed' }
    : { path: driftPath, present: true, driftedStrings: driftKeys.length, excisedPx: excisedTotal },
  bands: bands.map((x) => ({
    n: x.n,
    heading: x.heading,
    origH: x.a.h,
    // Adjusted, so a band table reads directly. The raw slice is beside it.
    rebuildH: x.b.h - x.b.excisedPx,
    rebuildHRaw: x.b.h,
    excisedPx: x.b.excisedPx,
    excised: x.b.excised.map((r) => ({ heading: r.text, boxPx: r.h, inBandPx: r.clipped, from: r.from })),
    renamed: x.renamed,
    unconfirmedRebuildOnly: x.unconfirmed,
    missingInRebuild: x.missingInRebuild,
  })),
  headingsOnlyInOriginal: onlyA,
  headingsOnlyInRebuild: onlyB,
  requestsFailed: { orig: a.failed, rebuild: b.failed },
  // Always zero on a run that produced a report — `settleImages` throws
  // otherwise (tncld#142). Recorded so a reader can see the gate ran, rather
  // than having to infer it from the absence of a complaint.
  imagesUndecoded: { orig: a.undecoded, rebuild: b.undecoded },
};
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

await a.browser.close();
await b.browser.close();
