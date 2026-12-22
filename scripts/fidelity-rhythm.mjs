// fidelity-rhythm.mjs — is the missing height whitespace or content? (tncld#107)
//
// fidelity-shot.mjs answers "is this band the right height". That is not the
// question that decides what to do about it: whitespace and content have
// OPPOSITE fixes, and guessing wrong wastes the session. For every band this
// splits the height difference into
//
//     shortBy = inkDelta + whiteDelta       (every delta is orig − rebuild)
//
// where "ink" is the merged y-extent of text runs and replaced elements.
//
// It runs on fidelity-shot's own capture and banding (lib/fidelity-capture.mjs),
// so band N is the same content on both sides by construction, and the drift
// manifest excises the same sections.
//
// STRICT BY DEFAULT. A card with a background is NOT ink: its box height includes
// its own padding, so counting it folds a spacing cause back into "content
// geometry" and defeats the measurement. The first version counted backgrounds
// and reported 34% of the #102 deficit as content, which was false.
// `--backgrounds` adds background/border painters back, and is labelled in the
// output because it is the misleading mode.
//
// Two traps this script is built around (both from tncld#102):
//
// 1. TEMPLATE-LITERAL ESCAPES. In-page code passed as a template literal turns
//    `/\s+/` into `/s+/` — a regex matching the letter s. It split class names on
//    "s" and produced labels like `bd.-button`; the numbers were fine, which is
//    why it went unnoticed for several runs. Every in-page function below is a
//    real function reference, never a string.
// 2. WRONG SERVER, PLAUSIBLE NUMBERS. Two stale `python3 -m http.server`
//    processes were still bound to 8898/8899, one serving a worktree that had been
//    deleted. This script asserts what it measured: the export is compared to the
//    file on disk in THIS checkout, and both origins, URLs and content fingerprints
//    are printed and written to the report.
//
// Usage:
//   node scripts/fidelity-rhythm.mjs --route /about --width 1440
//   node scripts/fidelity-rhythm.mjs --route / --gap 64 --backgrounds
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUTES, DEFAULTS, capture, originUrl, buildBands, loadDriftKeys } from './lib/fidelity-capture.mjs';
import {
  mergeIntervals,
  clipIntervals,
  subtractRanges,
  inkPx,
  gapRuns,
  decomposeBand,
  classify,
} from './lib/ink-intervals.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const flag = (name) => process.argv.includes(`--${name}`);

const route = arg('route', '/');
const width = Number(arg('width', 1440));
const origin = arg('orig-origin', DEFAULTS.origin);
const rebuildOrigin = arg('rebuild-origin', DEFAULTS.rebuildOrigin);
const imageTimeoutMs = Number(arg('image-timeout', DEFAULTS.imageTimeoutMs));
const driftPath = arg('drift', join('.fidelity', 'export-drift.json'));
const minGap = Number(arg('gap', 48));
const strict = !flag('backgrounds');
const outDir = arg('out', join('.fidelity', route === '/' ? 'home' : route.slice(1), String(width)));

const target = ROUTES[route];
if (!target) {
  console.error(`fidelity-rhythm: unknown route ${route}. Known: ${Object.keys(ROUTES).join(', ')}`);
  process.exit(2);
}
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha8 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 8);

const driftKeys = loadDriftKeys(driftPath, route, 'fidelity-rhythm');
if (driftKeys === null) {
  console.error(
    `\n!! fidelity-rhythm: no drift manifest at ${driftPath} — figures are RAW; a section the\n` +
      `   live site has and the export lacks will read as a layout defect (tncld#151/#164).\n` +
      `     node scripts/check-export-drift.mjs --out ${driftPath}\n`,
  );
}

// ─── In-page measurement ────────────────────────────────────────────────────
// Real functions, not strings (trap 1). Each is serialised by Playwright and runs
// in the page, so it may not close over anything from this module.

/** Absolute-y intervals of everything that paints content. */
function collectInk(includeBackgrounds) {
  const sy = window.scrollY;
  const out = [];
  const cache = new Map();

  // An element whose content cannot be seen: fixed chrome (a sticky nav sits at
  // the top of both renders and is not part of any band's flow) or a box clipped
  // to nothing (a collapsed accordion panel still lays its text out).
  const suppressed = (el) => {
    if (!el || el === document.documentElement) return false;
    if (cache.has(el)) return cache.get(el);
    const cs = getComputedStyle(el);
    let hide = cs.visibility === 'hidden' || cs.display === 'none' || cs.position === 'fixed';
    if (!hide && cs.overflow !== 'visible') {
      const r = el.getBoundingClientRect();
      if (r.height < 1 || r.width < 1) hide = true;
    }
    if (!hide) hide = suppressed(el.parentElement);
    cache.set(el, hide);
    return hide;
  };

  const push = (r) => {
    if (r.width > 0 && r.height > 0) out.push([Math.round(r.top + sy), Math.round(r.bottom + sy)]);
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!/\S/.test(n.nodeValue ?? '')) continue;
    if (suppressed(n.parentElement)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) push(r);
  }

  const REPLACED = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'svg']);
  for (const el of document.body.querySelectorAll('*')) {
    const tag = el.tagName;
    if (REPLACED.has(tag)) {
      // Nested SVG parts are one icon, not many.
      if (tag === 'svg' && el.parentElement?.closest('svg')) continue;
      if (suppressed(el)) continue;
      push(el.getBoundingClientRect());
      continue;
    }
    if (!includeBackgrounds) continue;
    if (suppressed(el)) continue;
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor;
    const painted =
      (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) ||
      cs.backgroundImage !== 'none' ||
      (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none');
    if (painted) push(el.getBoundingClientRect());
  }
  return out;
}

/**
 * Walk UP from a band's anchor heading to the section that owns it and read the
 * spacing it computes. A y-range filter cannot do this: it cannot tell "the
 * section this band is in" from "a taller section overlapping the range", and
 * picked the wrong element for six of nine bands when tried that way (tncld#102).
 */
function sectionOf({ text, y }) {
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const want = norm(text);
  let best = null;
  for (const el of document.querySelectorAll('h1, h2')) {
    if (norm(el.textContent ?? '') !== want) continue;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const d = Math.abs(top - y);
    if (d <= 2 && (!best || d < best.d)) best = { el, d };
  }
  if (!best) return null;
  let box = best.el.closest('section, footer, header');
  if (!box) {
    box = best.el;
    while (box.parentElement && box.parentElement !== document.body && box.parentElement.tagName !== 'MAIN') {
      box = box.parentElement;
    }
  }
  const cs = getComputedStyle(box);
  const r = box.getBoundingClientRect();
  return {
    tag: box.tagName.toLowerCase(),
    class: (typeof box.className === 'string' ? box.className : '').trim().split(/\s+/).slice(0, 3).join(' '),
    y: Math.round(r.top + window.scrollY),
    h: Math.round(r.height),
    paddingTop: cs.paddingTop,
    paddingBottom: cs.paddingBottom,
    rowGap: cs.rowGap,
    marginTop: cs.marginTop,
    marginBottom: cs.marginBottom,
  };
}

/** Content fingerprint of what the page rendered, for the "what did I measure" line. */
function fingerprint() {
  return {
    title: document.title,
    headings: document.querySelectorAll('h1, h2').length,
    text: document.body.innerText.replace(/\s+/g, ' ').trim(),
  };
}

// ─── Capture ────────────────────────────────────────────────────────────────
const captureOpts = { width, imageTimeoutMs, outDir: null };
const origUrl = originUrl(origin, target);
const rebuildUrl = `${rebuildOrigin}${target.rebuild}`;
const a = await capture(origUrl, 'orig', [], captureOpts);
const b = await capture(rebuildUrl, 'rebuild', driftKeys ?? [], captureOpts);

// Trap 2: say what was measured, and refuse a stale export server.
const provenance = {};
for (const [label, side, url] of [
  ['orig', a, origUrl],
  ['rebuild', b, rebuildUrl],
]) {
  const fp = await side.page.evaluate(fingerprint);
  provenance[label] = {
    url,
    status: side.response?.status() ?? null,
    title: fp.title,
    headings: fp.headings,
    textSha8: sha8(fp.text),
  };
}
const origIsLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(origin);
if (origIsLoopback) {
  const onDisk = join(repoRoot, target.orig);
  if (!existsSync(onDisk)) {
    throw new Error(`fidelity-rhythm: ${onDisk} does not exist, so the export server at ${origin} cannot be this checkout's.`);
  }
  const served = await a.response?.body();
  const diskSha = sha8(readFileSync(onDisk));
  provenance.orig.servedSha8 = served ? sha8(served) : null;
  provenance.orig.diskSha8 = diskSha;
  if (!served || sha8(served) !== diskSha) {
    throw new Error(
      `fidelity-rhythm: ${origUrl} is NOT the file at ${onDisk} (served ${provenance.orig.servedSha8}, disk ${diskSha}).\n` +
        `  Something else is bound to that port — a stale http.server from another worktree is the known cause (tncld#107).\n` +
        `  Find it:  lsof -nP -iTCP:${new URL(origin).port} -sTCP:LISTEN   then restart it from ${repoRoot}\n` +
        `  A run against the wrong root prints plausible numbers; refusing to produce them.`,
    );
  }
}
console.error(
  `fidelity-rhythm: measuring\n` +
    `  orig    ${provenance.orig.url}  [${provenance.orig.status}]  "${provenance.orig.title}"  h1/h2=${provenance.orig.headings}  text#${provenance.orig.textSha8}` +
    (provenance.orig.diskSha8 ? `  file#${provenance.orig.diskSha8} ✓ matches disk` : '  (live origin — not compared to disk)') +
    `\n  rebuild ${provenance.rebuild.url}  [${provenance.rebuild.status}]  "${provenance.rebuild.title}"  h1/h2=${provenance.rebuild.headings}  text#${provenance.rebuild.textSha8}\n`,
);

// ─── Bands ──────────────────────────────────────────────────────────────────
const { bands } = buildBands(a, b, driftKeys);
const inkA = mergeIntervals(await a.page.evaluate(collectInk, !strict));
const inkB = mergeIntervals(await b.page.evaluate(collectInk, !strict));

const rows = [];
for (const band of bands) {
  const aFrom = band.a.y;
  const aTo = aFrom + band.a.h;
  const bFrom = band.b.y;
  const bTo = bFrom + band.b.h;

  // The rebuild's confirmed-drift sections come out of its ink as well as its
  // height, exactly as fidelity-shot excises them, or the identity would break.
  const cuts = band.b.excised.map((r) => [r.y, r.y + r.h]);
  const clippedA = mergeIntervals(clipIntervals(inkA, aFrom, aTo));
  const clippedB = mergeIntervals(subtractRanges(clipIntervals(inkB, bFrom, bTo), cuts));

  const d = decomposeBand({
    origH: band.a.h,
    rebuildH: band.b.h - band.b.excisedPx,
    origInk: inkPx(clippedA),
    rebuildInk: inkPx(clippedB),
  });

  const [secA, secB] = await Promise.all([
    a.page.evaluate(sectionOf, { text: band.heading, y: aFrom }),
    b.page.evaluate(sectionOf, { text: band.heading, y: bFrom }),
  ]);

  rows.push({
    n: band.n,
    heading: band.heading,
    ...d,
    verdict: classify(d),
    excisedPx: band.b.excisedPx,
    renamed: band.renamed,
    missingInRebuild: band.missingInRebuild,
    ranges: { orig: [aFrom, aTo], rebuild: [bFrom, bTo] },
    section: { orig: secA, rebuild: secB },
    whitespaceRuns: {
      orig: gapRuns(clippedA, aFrom, aTo, minGap),
      rebuild: gapRuns(clippedB, bFrom, bTo, minGap),
    },
  });
}

await a.browser.close();
await b.browser.close();

// ─── Output ─────────────────────────────────────────────────────────────────
const total = rows.reduce(
  (t, r) => ({
    shortBy: t.shortBy + r.shortBy,
    inkDelta: t.inkDelta + r.inkDelta,
    whiteDelta: t.whiteDelta + r.whiteDelta,
  }),
  { shortBy: 0, inkDelta: 0, whiteDelta: 0 },
);
const pad = (v, n) => String(v).padStart(n);
const fit = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
const lines = [
  `${route} @ ${width}   orig ${a.height}  rebuild ${b.height}  (${((b.height / a.height) * 100).toFixed(1)}%)   ink: ${
    strict ? 'strict (text + replaced elements)' : 'WITH BACKGROUNDS — a card box counts its own padding as ink; do not trust whiteΔ'
  }`,
  `  deltas are orig − rebuild: positive = the rebuild is short.   shortBy = inkΔ + whiteΔ`,
  `  ${pad('#', 2)}  ${fit('band', 40)} ${pad('short', 6)} ${pad('ink Δ', 7)} ${pad('white Δ', 8)}  verdict`,
];
for (const r of rows) {
  lines.push(
    `  ${pad(r.n, 2)}  ${fit(r.heading, 40)} ${pad(r.shortBy, 6)} ${pad(r.inkDelta, 7)} ${pad(r.whiteDelta, 8)}  ${r.verdict}`,
  );
}
lines.push(`     ${fit('TOTAL', 40)} ${pad(total.shortBy, 6)} ${pad(total.inkDelta, 7)} ${pad(total.whiteDelta, 8)}`);
console.log(lines.join('\n'));

const report = {
  route,
  width,
  mode: strict ? 'strict' : 'backgrounds',
  minGapPx: minGap,
  provenance,
  driftManifest: driftKeys === null ? { path: driftPath, present: false } : { path: driftPath, present: true },
  fullHeight: { orig: a.height, rebuild: b.height },
  total,
  bands: rows,
};
mkdirSync(outDir, { recursive: true });
// `rhythm.json`, NOT `report.json`: fidelity-shot.mjs already writes report.json
// into this directory and a shared name would have one run overwrite the other.
writeFileSync(join(outDir, 'rhythm.json'), JSON.stringify(report, null, 2));
console.error(`\nfidelity-rhythm: wrote ${join(outDir, 'rhythm.json')}`);
