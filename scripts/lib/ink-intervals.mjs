// ink-intervals.mjs — the arithmetic behind scripts/fidelity-rhythm.mjs (tncld#107).
//
// "Ink" is the merged y-extent of text runs and replaced elements. A band's
// height is ink + whitespace, so a band that is short on the rebuild is short by
//
//     shortBy = inkDelta + whiteDelta        (every delta is orig − rebuild)
//
// and the two terms have OPPOSITE fixes: whitespace is a spacing problem,
// ink is missing or surplus content. Everything here is pure so that identity is
// testable without a browser (scripts/test-fidelity-rhythm.mjs).

/** Sort and merge overlapping or touching [from, to] intervals. Drops empties. */
export function mergeIntervals(list) {
  const sorted = list
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .map(([a, b]) => [a, b])
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Keep only the part of each interval inside [from, to]. */
export function clipIntervals(list, from, to) {
  return list
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => b > a);
}

/** Remove every `cuts` range from every interval (a section excised from a band). */
export function subtractRanges(list, cuts) {
  let cur = list.map(([a, b]) => [a, b]);
  for (const [ca, cb] of cuts) {
    const next = [];
    for (const [a, b] of cur) {
      if (cb <= a || ca >= b) {
        next.push([a, b]);
        continue;
      }
      if (ca > a) next.push([a, ca]);
      if (cb < b) next.push([cb, b]);
    }
    cur = next;
  }
  return cur;
}

/** Total length of already-merged intervals. */
export const inkPx = (merged) => merged.reduce((n, [a, b]) => n + (b - a), 0);

/**
 * Whitespace runs of at least `minGap` px between ink, including the lead-in from
 * the band's top edge and the tail to its bottom edge. This is what localises a
 * deficit INSIDE a band, where the band total only says one exists.
 *
 * @param {number[][]} merged merged, clipped ink intervals
 * @returns {{from: number, to: number, h: number}[]}
 */
export function gapRuns(merged, from, to, minGap) {
  const out = [];
  let cursor = from;
  for (const [a, b] of merged) {
    if (a - cursor >= minGap) out.push({ from: cursor, to: a, h: a - cursor });
    cursor = Math.max(cursor, b);
  }
  if (to - cursor >= minGap) out.push({ from: cursor, to, h: to - cursor });
  return out;
}

/**
 * Decompose one band. Heights are the band's own (the rebuild's already
 * net of any excised section), ink is merged and clipped to the band.
 *
 * Deltas are orig − rebuild, so a positive number means "the rebuild is short
 * by this much", and `shortBy === inkDelta + whiteDelta` exactly.
 */
export function decomposeBand({ origH, rebuildH, origInk, rebuildInk }) {
  const origWhite = origH - origInk;
  const rebuildWhite = rebuildH - rebuildInk;
  return {
    origH,
    rebuildH,
    shortBy: origH - rebuildH,
    origInk,
    rebuildInk,
    origWhite,
    rebuildWhite,
    inkDelta: origInk - rebuildInk,
    whiteDelta: origWhite - rebuildWhite,
  };
}

/** What the deficit in a band IS, from which term carries it. */
export function classify({ shortBy, inkDelta, whiteDelta }, tolerance = 24) {
  if (Math.abs(shortBy) <= tolerance && Math.abs(inkDelta) <= tolerance) return 'match';
  if (Math.abs(inkDelta) <= tolerance) return shortBy > 0 ? 'whitespace' : 'whitespace-surplus';
  if (Math.abs(whiteDelta) <= tolerance) return inkDelta > 0 ? 'content-missing' : 'content-surplus';
  return inkDelta > 0 ? 'mixed (content missing + whitespace)' : 'mixed (content surplus + whitespace)';
}
