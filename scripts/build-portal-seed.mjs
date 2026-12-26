#!/usr/bin/env node
/**
 * Builds the portal data-op that seeds TNCLD's content into the portal CMS
 * (tncld#55 AC1): `json/cms-data.json` (industry `dental`) → one
 * `supabase/data-ops/<stem>.sql` file for brik-client-portal.
 *
 *   node scripts/build-portal-seed.mjs --out <path>.sql

 *   node scripts/build-portal-seed.mjs --out <path>.sql --resync   # replace rows a first seed wrote
 *   node scripts/build-portal-seed.mjs --plan            # print the page plan only
 *
 * Section shapes go through scripts/lib/portal-cms-map.mjs. The op writes
 * client rows, so it runs on prod only, through the portal's data-op lane
 * (brik-client-portal `.claude/skills/migrations/data-ops.md`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DETAIL_COLLECTIONS,
  DETAIL_FIELD_SCHEMA,
  detailEntryToPortal,
  imageKeysUsed,
  markdownPageToPortal,
  PORTAL_PROJECT_ID,
  resolveImages,
  typedSectionToPortal,
} from './lib/portal-cms-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** TNCLD's web-design setup project on prod; the read path uses the same id. */
export const PROJECT_ID = PORTAL_PROJECT_ID;
export const COMPANY_SLUG = 'tennessee-centers-for-laser-dentistry';

/** Keys of `dental` the seed reads, and the ones it leaves, with the reason. */
const SEEDED = ['home', 'about', 'sectionPages', 'pages', 'serviceDetails', 'technologyDetails', 'footer', 'header'];
const NOT_SEEDED = {
  slug: 'industry id, not content',
  name: 'industry name, not content',
  services: 'legacy hero + serviceList; no route reads it (/services renders sectionPages.services)',
  contact: 'empty in the source',
  audience: 'empty in the source',
};

const ABOUT_CHILDREN = ['meet-the-doctors', 'technology', 'tour-our-office', 'training-center', 'why-laser-dentistry'];
const NAME_OVERRIDES = { faqs: 'FAQs', cerec: 'CEREC' };
const SMALL_WORDS = new Set(['and', 'the', 'of', 'to', 'a']);

function pageName(slug) {
  if (NAME_OVERRIDES[slug]) return NAME_OVERRIDES[slug];
  return slug
    .split('-')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function typedSections(group) {
  const images = group.images ?? {};
  const unused = Object.keys(images).filter((k) => !imageKeysUsed(group.sections, images).has(k));
  if (unused.length) throw new Error(`images not referenced by any section: ${unused.join(', ')}`);
  return resolveImages(group.sections, images).map((s) => ({
    section_type: s.type,
    content: typedSectionToPortal(s),
  }));
}

/**
 * The seed plan: one page per route TNCLD renders from its own sections, and
 * one collection entry per service and technology detail page.
 */
export function buildPlan(dental) {
  for (const k of Object.keys(dental)) {
    if (!SEEDED.includes(k) && !(k in NOT_SEEDED)) throw new Error(`dental.${k} is neither seeded nor listed as left out`);
  }
  for (const k of ['contact', 'audience']) {
    if (Object.keys(dental[k] ?? {}).length) throw new Error(`dental.${k} is no longer empty: seed it`);
  }
  const sp = dental.sectionPages;
  const spKeys = new Set(['services', 'patient-resources', ...ABOUT_CHILDREN]);
  const extra = Object.keys(sp).filter((k) => !spKeys.has(k));
  if (extra.length) throw new Error(`sectionPages without a route in the plan: ${extra.join(', ')}`);

  const pages = [];
  const add = (p) => pages.push({ parent: null, depth: 0, page_type: 'standard', in_nav: false, ...p });
  add({ path: '/', slug: 'home', title: 'Home', page_type: 'home', in_nav: true, sections: typedSections(dental.home) });
  add({ path: '/about', slug: 'about', title: 'About', in_nav: true, sections: typedSections(dental.about) });
  for (const k of ABOUT_CHILDREN) {
    add({ path: `/about/${k}`, slug: k, title: pageName(k), parent: '/about', depth: 1, sections: typedSections(sp[k]) });
  }
  add({ path: '/services', slug: 'services', title: 'Services', in_nav: true, sections: typedSections(sp.services) });
  add({ path: '/patient-resources', slug: 'patient-resources', title: 'Patient Resources', in_nav: true, sections: typedSections(sp['patient-resources']) });
  for (const [k, v] of Object.entries(dental.pages)) {
    add({ path: `/patient-resources/${k}`, slug: k, title: pageName(k), parent: '/patient-resources', depth: 1, sections: markdownPageToPortal(v) });
  }
  const siblings = new Map();
  for (const p of pages) {
    const n = siblings.get(p.parent) ?? 0;
    p.order = n;
    siblings.set(p.parent, n + 1);
    p.sections = p.sections.map((s, i) => ({
      ...s,
      section_key: `${String(i + 1).padStart(2, '0')}-${s.section_type}`,
      display_name: displayName(s),
      sort_order: i,
    }));
  }
  // Service and technology detail pages are collection entries, as they are
  // on the Webflow site (tncld#317); each renders through one route template.
  const collections = DETAIL_COLLECTIONS.map((c) => ({
    ...c,
    entries: Object.entries(dental[c.key]).map(([k, v], i) => detailEntryToPortal(k, v, i)),
  }));
  return { pages, collections, footer: dental.footer, header: dental.header };
}

function displayName(s) {
  const h = typeof s.content.heading === 'string' ? s.content.heading.replace(/\s+/g, ' ').trim() : '';
  const label = s.section_type[0].toUpperCase() + s.section_type.slice(1);
  if (!h) return label;
  return `${label}: ${h.length > 60 ? `${h.slice(0, 59)}…` : h}`;
}

const TAG = '$tncld_seed$';
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
function jsonLit(v) {
  const text = JSON.stringify(v);
  if (text.includes(TAG)) throw new Error(`content contains the dollar-quote tag ${TAG}`);
  return `${TAG}${text}${TAG}::jsonb`;
}

/** Rows a prod project holds before the resync: 27 pages + 1 collection (read 2026-12-26, tncld#55). */
export const RESYNC_PRECOUNT = 28;

export function buildSql(plan, { stem, resync = false }) {
  const P = lit(PROJECT_ID);
  const sectionCount = plan.pages.reduce((n, p) => n + p.sections.length, 0);
  const collectionCount = plan.collections.length + 1;
  const entryCount = plan.collections.reduce((n, c) => n + c.entries.length, 0) + 2;
  const out = [];
  out.push(`-- ${stem}.sql
-- Part of brikdesigns/tncld#55 (AC1) and brikdesigns/brik-client-portal#3538.
--
-- WHAT
--   Seed Tennessee Centers for Laser Dentistry's site content into the portal
--   CMS, on its web-design setup project (web-design-setup-e784ad7f):
--   ${plan.pages.length} project_pages, ${sectionCount} page_sections, and ${collectionCount} cms_collections:
${plan.collections.map((c) => `--   "${c.name}" (${c.entries.length} published cms_entries, one per ${c.route}/<slug> page),`).join('\n')}
--   "Site Settings" (the footer and the header's utility bar, 2 entries).
--   Every page and section is content_status 'approved'. Nothing is public:
--   the project's public_cms_read stays false, so the anon views return none
--   of it until that flag is turned on.
--
-- SOURCE
--   GENERATED — do not hand-edit. Built by brikdesigns/tncld
--   scripts/build-portal-seed.mjs from json/cms-data.json (industry 'dental'),
--   the content the TNCLD rebuild renders today. Section shapes are mapped to
--   the portal editor's standard shape by scripts/lib/portal-cms-map.mjs;
--   scripts/test-portal-cms-map.mjs proves the mapping reads back to the
--   source with nothing lost.
--
-- NOT SEEDED
${Object.entries(NOT_SEEDED).map(([k, v]) => `--   dental.${k}: ${v}`).join('\n')}
--   the five /legal/* pages: markdown/legal-drafts/*.md, filled with HIPAA
--     contact constants at render time; they stay file-based.
--
-- GUARD
--   The first DO block raises unless the project belongs to
--   ${COMPANY_SLUG}. The last raises unless exactly
--   ${plan.pages.length} pages, ${sectionCount} sections, ${collectionCount} collections and ${entryCount} entries exist on it.
--   Either one rolls the whole op back.
--
-- PRE-COUNT = CMS rows already on the project (pages + collections).
--   ${resync ? `${RESYNC_PRECOUNT} before (27 pages + 1 collection); a re-run refuses on the count instead of writing.` : '0 before; a re-run refuses on the count instead of writing.'}
--   Client data: prod only; the staging line is the parser's, never run.
--
-- @expect staging: 0
-- @expect production: ${resync ? RESYNC_PRECOUNT : 0}
-- @precount
SELECT (SELECT count(*) FROM public.project_pages WHERE project_id = ${P})
     + (SELECT count(*) FROM public.cms_collections WHERE project_id = ${P})
-- @apply
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.projects p JOIN public.companies c ON c.id = p.company_id
     WHERE p.id = ${P} AND c.slug = ${lit(COMPANY_SLUG)}
  ) THEN
    RAISE EXCEPTION 'project ${PROJECT_ID} is not ${COMPANY_SLUG}';
  END IF;
END $guard$;
`);

  if (resync) {
    out.push(`-- RESYNC: replace the project's CMS rows with the plan below. Refuses when any
-- row was edited after it was seeded, so a portal-side edit is never overwritten.
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.page_sections WHERE project_id = ${P} AND updated_at > created_at + interval '1 minute')
  OR EXISTS (SELECT 1 FROM public.project_pages WHERE project_id = ${P} AND updated_at > created_at + interval '1 minute')
  OR EXISTS (SELECT 1 FROM public.cms_entries WHERE project_id = ${P} AND updated_at > created_at + interval '1 minute')
  OR EXISTS (SELECT 1 FROM public.cms_collections WHERE project_id = ${P} AND updated_at > created_at + interval '1 minute')
  THEN
    RAISE EXCEPTION 'project ${PROJECT_ID} has CMS rows edited since the seed; resync would overwrite them';
  END IF;
END $guard$;
DELETE FROM public.cms_collections WHERE project_id = ${P};  -- cascades to cms_entries
DELETE FROM public.project_pages WHERE project_id = ${P};    -- cascades to page_sections, content_versions
`);
  }

  for (const p of plan.pages) {
    const parent = p.parent
      ? `(SELECT id FROM public.project_pages WHERE project_id = ${P} AND path = ${lit(p.parent)})`
      : 'NULL';
    out.push(`-- ${p.path}
INSERT INTO public.project_pages
  (project_id, company_id, parent_id, depth, title, slug, path, page_type, in_nav, nav_order, sort_order, content_status)
SELECT p.id, p.company_id, ${parent}, ${p.depth}, ${lit(p.title)}, ${lit(p.slug)}, ${lit(p.path)}, ${lit(p.page_type)}, ${p.in_nav}, ${p.order}, ${p.order}, 'approved'
  FROM public.projects p WHERE p.id = ${P};
INSERT INTO public.page_sections
  (page_id, project_id, company_id, section_key, section_type, display_name, content, content_status, sort_order)
SELECT pg.id, pg.project_id, pg.company_id, v.section_key, v.section_type, v.display_name, v.content, 'approved', v.sort_order
  FROM public.project_pages pg,
  (VALUES
${p.sections
  .map((s) => `    (${lit(s.section_key)}, ${lit(s.section_type)}, ${lit(s.display_name)}, ${jsonLit(s.content)}, ${s.sort_order})`)
  .join(',\n')}
  ) AS v(section_key, section_type, display_name, content, sort_order)
 WHERE pg.project_id = ${P} AND pg.path = ${lit(p.path)};
`);
  }

  out.push(`-- Footer and header: site-wide, so they are collection entries, not pages.
INSERT INTO public.cms_collections (project_id, company_id, name, slug, singular_name, description, collection_type, max_entries)
SELECT p.id, p.company_id, 'Site Settings', 'site-settings', 'Site Setting',
       'Site-wide content that belongs to no page: the footer and the header''s utility bar.', 'generic', NULL
  FROM public.projects p WHERE p.id = ${P};
INSERT INTO public.cms_entries (collection_id, project_id, company_id, title, slug, data, status, published_at)
SELECT c.id, c.project_id, c.company_id, v.title, v.slug, v.data, 'published', now()
  FROM public.cms_collections c,
  (VALUES
    ('Footer', 'footer', ${jsonLit(plan.footer)}),
    ('Header', 'header', ${jsonLit(plan.header)})
  ) AS v(title, slug, data)
 WHERE c.project_id = ${P} AND c.slug = 'site-settings';
`);

  for (const c of plan.collections) {
    out.push(`-- ${c.name}: one entry per ${c.route}/<slug> page.
INSERT INTO public.cms_collections (project_id, company_id, name, slug, singular_name, description, collection_type, field_schema, max_entries)
SELECT p.id, p.company_id, ${lit(c.name)}, ${lit(c.slug)}, ${lit(c.singular)}, ${lit(c.description)}, ${lit(c.type)}, ${jsonLit(DETAIL_FIELD_SCHEMA)}, NULL
  FROM public.projects p WHERE p.id = ${P};
INSERT INTO public.cms_entries (collection_id, project_id, company_id, title, slug, data, sort_order, status, published_at)
SELECT c.id, c.project_id, c.company_id, v.title, v.slug, v.data, v.sort_order, 'published', now()
  FROM public.cms_collections c,
  (VALUES
${c.entries.map((e) => `    (${lit(e.title)}, ${lit(e.slug)}, ${jsonLit(e.data)}, ${e.sort_order})`).join(',\n')}
  ) AS v(title, slug, data, sort_order)
 WHERE c.project_id = ${P} AND c.slug = ${lit(c.slug)};
`);
  }

  out.push(`DO $guard$
DECLARE pages int; sections int; collections int; entries int;
BEGIN
  SELECT count(*) INTO pages FROM public.project_pages WHERE project_id = ${P};
  SELECT count(*) INTO sections FROM public.page_sections WHERE project_id = ${P};
  SELECT count(*) INTO collections FROM public.cms_collections WHERE project_id = ${P};
  SELECT count(*) INTO entries FROM public.cms_entries WHERE project_id = ${P};
  IF pages <> ${plan.pages.length} OR sections <> ${sectionCount} OR collections <> ${collectionCount} OR entries <> ${entryCount} THEN
    RAISE EXCEPTION 'seed wrote % pages, % sections, % collections, % entries; expected ${plan.pages.length}, ${sectionCount}, ${collectionCount}, ${entryCount}',
      pages, sections, collections, entries;
  END IF;
END $guard$;
`);
  return out.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const dental = JSON.parse(readFileSync(path.join(ROOT, 'json/cms-data.json'), 'utf8')).dental;
  const plan = buildPlan(dental);
  if (args.includes('--plan')) {
    for (const p of plan.pages) console.log(`${p.path}\t${p.title}\t${p.sections.length} sections`);
    for (const c of plan.collections) console.log(`${c.name}\t${c.entries.length} entries\t${c.route}/<slug>`);
    console.log(`${plan.pages.length} pages, ${plan.pages.reduce((n, p) => n + p.sections.length, 0)} sections, footer + header entries`);
    return;
  }
  const i = args.indexOf('--out');
  if (i < 0 || !args[i + 1]) {
    console.error('usage: node scripts/build-portal-seed.mjs --out <dir>/<YYYY-MM-DD>_<slug>.sql [--resync] | --plan');
    process.exit(2);
  }
  const outPath = args[i + 1];
  const stem = path.basename(outPath, '.sql');
  writeFileSync(outPath, buildSql(plan, { stem, resync: args.includes('--resync') }));
  console.log(`wrote ${outPath}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
