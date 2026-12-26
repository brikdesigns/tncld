#!/usr/bin/env node
/**
 * Proves the portal seed (tncld#55 AC1) loses nothing: every section of
 * `json/cms-data.json` mapped to the portal shape reads back to the source,
 * both straight from the seed and after an unchanged save through the portal
 * editor (which writes `heading`, `subheading: null`, `body: null`, `cta: null`
 * and `items: []` onto every row it saves).
 *
 *   node scripts/test-portal-cms-map.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlan, buildSql } from './build-portal-seed.mjs';
import {
  contentFromPortal,
  markdownPageFromPortal,
  markdownPageToPortal,
  resolveImages,
  typedSectionFromPortal,
  typedSectionToPortal,
} from './lib/portal-cms-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dental = JSON.parse(readFileSync(path.join(ROOT, 'json/cms-data.json'), 'utf8')).dental;

const str = (v) => (typeof v === 'string' ? v : '');
const rec = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/**
 * An unchanged save through the portal editor: `sectionDraftFrom` then
 * `contentFromDraft`, brik-client-portal src/components/content/page-sections-draft.ts:104-155.
 */
function editorSave(c) {
  const items = Array.isArray(c.items) ? c.items : [];
  const cta = rec(c.cta);
  const draft = {
    heading: str(c.heading),
    subheading: str(c.subheading),
    body: str(c.body),
    ctaLabel: str(cta?.label),
    ctaUrl: str(cta?.url),
    items: items.map((it) => (rec(it) ? { title: str(it.title), description: str(it.description) } : { title: str(it), description: '' })),
  };
  return {
    ...c,
    heading: draft.heading,
    subheading: draft.subheading || null,
    body: draft.body || null,
    cta: draft.ctaLabel || draft.ctaUrl ? { ...(cta ?? {}), label: draft.ctaLabel, url: draft.ctaUrl } : null,
    items: draft.items.map((it, i) => ({ ...(rec(items[i]) ?? {}), title: it.title, description: it.description })),
  };
}

let checked = 0;
const typedGroups = [
  ['home', dental.home],
  ['about', dental.about],
  ...Object.entries(dental.sectionPages).map(([k, v]) => [`sectionPages.${k}`, v]),
];
for (const [name, group] of typedGroups) {
  const source = resolveImages(group.sections, group.images ?? {});
  source.forEach((s, i) => {
    const seeded = typedSectionToPortal(s);
    assert.deepStrictEqual(typedSectionFromPortal(seeded), s, `${name}[${i}] (${s.type}) seed read-back`);
    assert.deepStrictEqual(typedSectionFromPortal(editorSave(seeded)), s, `${name}[${i}] (${s.type}) after editor save`);
    if (s.title !== undefined) assert.equal(seeded.heading, s.title, `${name}[${i}] heading opens filled in the editor`);
    checked++;
  });
}

for (const group of ['pages', 'serviceDetails', 'technologyDetails']) {
  for (const [k, page] of Object.entries(dental[group])) {
    const seeded = markdownPageToPortal(page);
    assert.deepStrictEqual(markdownPageFromPortal(seeded), page, `${group}.${k} seed read-back`);
    const saved = seeded.map((s) => ({ ...s, content: editorSave(s.content) }));
    assert.deepStrictEqual(markdownPageFromPortal(saved), page, `${group}.${k} after editor save`);
    checked += seeded.length;
  }
}

// The plan: one row per route, unique paths and section keys, parents first.
const plan = buildPlan(dental);
const paths = plan.pages.map((p) => p.path);
assert.equal(new Set(paths).size, paths.length, 'page paths are unique');
for (const p of plan.pages) {
  if (p.parent) assert.ok(paths.indexOf(p.parent) < paths.indexOf(p.path), `${p.path}: parent ${p.parent} is inserted first`);
  const keys = p.sections.map((s) => s.section_key);
  assert.equal(new Set(keys).size, keys.length, `${p.path}: section keys are unique`);
}
const expectedRoutes = [
  '/', '/about', '/services', '/patient-resources',
  ...['meet-the-doctors', 'technology', 'tour-our-office', 'training-center', 'why-laser-dentistry'].map((k) => `/about/${k}`),
  ...Object.keys(dental.serviceDetails).map((k) => `/services/${k}`),
  ...Object.keys(dental.pages).map((k) => `/patient-resources/${k}`),
  ...Object.keys(dental.technologyDetails).map((k) => `/technology/${k}`),
];
assert.deepStrictEqual([...paths].sort(), [...expectedRoutes].sort(), 'every content route is seeded, and nothing else');
assert.deepStrictEqual(plan.footer, dental.footer, 'footer is seeded as it is');
assert.deepStrictEqual(plan.header, dental.header, 'header is seeded as it is');
const sql = buildSql(plan, { stem: '2026-01-01_test' });
assert.match(sql, /-- @expect production: 0/);
assert.equal(plan.pages.reduce((n, p) => n + p.sections.length, 0), checked, 'every checked section is in the plan');

// The read path (AC2): the seeded rows, as the public views return them,
// assemble back into the content the file-based read gives every route.
/**
 * Each `image` replaced by the path the renderer ends up with: PageSections and
 * Inquiry look a key up in `images`; TreatmentTabs uses a tab's `image` as the
 * path it already is. Every keyed lookup in the source resolves, so a value
 * that is not a key is one of those paths.
 */
function asRendered(value, images) {
  if (Array.isArray(value)) return value.map((v) => asRendered(v, images));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = k === 'image' && typeof v === 'string' ? (images[v] ?? v) : asRendered(v, images);
    }
    return out;
  }
  return value;
}
const renderedGroup = (g) => asRendered(g.sections, g.images ?? {});

function viewRows(save) {
  const rows = {
    pages: plan.pages.map((p) => ({ path: p.path, sort_order: p.order })).reverse(),
    sections: plan.pages
      .flatMap((p) => p.sections.map((s) => ({ page_path: p.path, section_type: s.section_type, content: save(s.content), sort_order: s.sort_order })))
      .reverse(),
    footer: plan.footer,
    header: plan.header,
  };
  return JSON.parse(JSON.stringify(rows)); // jsonb drops `undefined`, as the views do
}
for (const [label, save] of [['raw', (c) => c], ['after editor save', editorSave]]) {
  const read = contentFromPortal(viewRows(save));
  assert.deepStrictEqual(renderedGroup(read.home), renderedGroup(dental.home), `home reads back (${label})`);
  assert.deepStrictEqual(renderedGroup(read.about), renderedGroup(dental.about), `about reads back (${label})`);
  assert.deepStrictEqual(Object.keys(read.sectionPages).sort(), Object.keys(dental.sectionPages).sort(), `sectionPages keys (${label})`);
  for (const [k, v] of Object.entries(dental.sectionPages)) {
    assert.deepStrictEqual(renderedGroup(read.sectionPages[k]), renderedGroup(v), `sectionPages.${k} reads back (${label})`);
  }
  for (const group of ['pages', 'serviceDetails', 'technologyDetails']) {
    assert.deepStrictEqual(read[group], dental[group], `${group} reads back (${label})`);
    assert.deepStrictEqual(Object.keys(read[group]), Object.keys(dental[group]), `${group} keep their order (${label})`);
  }
  assert.deepStrictEqual(read.footer, dental.footer, `footer reads back (${label})`);
  assert.deepStrictEqual(read.header, dental.header, `header reads back (${label})`);
  assert.deepStrictEqual(read.contact, dental.contact ?? {}, `contact reads back (${label})`);
}
assert.throws(
  () => contentFromPortal({ pages: [], sections: [], footer: null }),
  /public_cms_read/,
  'an empty read (project not public) fails loudly instead of rendering empty pages',
);

console.log(`ok — ${checked} sections across ${plan.pages.length} pages read back unchanged, raw and after an editor save; the read path assembles every route`);
