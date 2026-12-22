/*
 * Unit test for the arithmetic behind scripts/fidelity-rhythm.mjs (tncld#107).
 * No browser: the in-page ink collection is covered by running the script itself.
 *
 * Run: npm run test:fidelity-rhythm
 */
import {
  mergeIntervals,
  clipIntervals,
  subtractRanges,
  inkPx,
  gapRuns,
  decomposeBand,
  classify,
} from './lib/ink-intervals.mjs';

const fail = (msg) => {
  console.error(`FAIL — ${msg}`);
  process.exit(1);
};
const eq = (got, want, label) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    fail(`${label}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
};

// Merging: overlap and touching collapse; empties and NaN are dropped.
eq(mergeIntervals([[10, 20], [0, 5], [15, 30], [30, 40], [50, 50], [NaN, 3]]), [[0, 5], [10, 40]], 'merge');
// Clipping to a band.
eq(clipIntervals([[0, 10], [8, 30], [40, 50]], 5, 35), [[5, 10], [8, 30]], 'clip');
// Excising a drifted section from ink, including one that splits an interval.
eq(subtractRanges([[0, 100]], [[20, 30], [60, 70]]), [[0, 20], [30, 60], [70, 100]], 'subtract');
eq(subtractRanges([[0, 10]], [[0, 10]]), [], 'subtract-all');
eq(subtractRanges([[0, 10]], [[20, 30]]), [[0, 10]], 'subtract-disjoint');

// Whitespace runs: lead-in, inner gap, tail; a gap under the threshold is not reported.
const ink = mergeIntervals([[100, 200], [220, 300], [500, 600]]);
eq(inkPx(ink), 100 + 80 + 100, 'ink px');
eq(
  gapRuns(ink, 0, 700, 48),
  [
    { from: 0, to: 100, h: 100 },
    { from: 300, to: 500, h: 200 },
    { from: 600, to: 700, h: 100 },
  ],
  'gap runs (the 20px gap at 200-220 is below the 48px floor)',
);

// The identity, on the #102 first band (tncld#107): short 317 = inkΔ −388 + whiteΔ 705.
const d = decomposeBand({ origH: 1000, rebuildH: 683, origInk: 400, rebuildInk: 788 });
eq([d.shortBy, d.inkDelta, d.whiteDelta], [317, -388, 705], '#102 band 1');
for (const [oh, rh, oi, ri] of [[900, 1200, 300, 310], [1, 1, 0, 0], [500, 20, 400, 5], [0, 90, 0, 90]]) {
  const x = decomposeBand({ origH: oh, rebuildH: rh, origInk: oi, rebuildInk: ri });
  eq(x.shortBy, x.inkDelta + x.whiteDelta, `identity ${oh}/${rh}/${oi}/${ri}`);
}

// Verdicts: the two opposite fixes must not be confused.
eq(classify({ shortBy: 2612, inkDelta: -81, whiteDelta: 2693 }, 100), 'whitespace', 'pure whitespace');
eq(classify({ shortBy: 400, inkDelta: 400, whiteDelta: 0 }), 'content-missing', 'omitted CTA');
eq(classify({ shortBy: -5, inkDelta: 0, whiteDelta: -5 }), 'match', 'within tolerance');
eq(classify({ shortBy: -300, inkDelta: 0, whiteDelta: -300 }), 'whitespace-surplus', 'surplus whitespace');

console.log('PASS — fidelity-rhythm arithmetic');
