/**
 * Maps TNCLD's content model (`json/cms-data.json`, industry `dental`) onto
 * the portal CMS rows (`project_pages` / `page_sections` / `cms_entries`), and
 * back again (tncld#55).
 *
 * Why a mapping at all: the portal editor edits one standard section shape,
 * `{ heading, subheading, body, cta: { label, url }, items: [{ title,
 * description }] }` (brik-client-portal `src/components/content/page-sections-draft.ts`).
 * TNCLD's sections are typed unions with their own keys (`src/lib/content.ts`).
 * Seeding them unmapped would open in the editor with empty fields. The editor
 * spreads every key it does not author through untouched, so the keys TNCLD
 * needs and the editor does not know (`type`, `mediaSide`, `videoPlaybackId`…)
 * stay on the row as they are.
 *
 * `toPortal*` writes the seed. `fromPortal*` reads it back into TNCLD's shape,
 * which is what the Supabase read path (tncld#55 AC2) needs; the round-trip
 * test (`scripts/test-portal-cms-map.mjs`) proves the seed loses nothing.
 *
 * Proposed in https://github.com/brikdesigns/tncld/issues/55#issuecomment-7963401654.
 */

/** TNCLD's web-design setup project in the portal (`web-design-setup-e784ad7f`). */
export const PORTAL_PROJECT_ID = '53843536-0240-4f65-9b63-dc7740afbc54';

/**
 * Each listed section type keeps its list under `items`, with the editor's
 * `title` / `description` read from the type's own item keys.
 */
export const ITEM_LISTS = {
  cards: { list: 'items', title: 'title', description: 'body' },
  gallery: { list: 'items', title: 'alt' },
  payments: { list: 'methods', title: 'label' },
  principles: { list: 'items', title: 'lead', description: 'body' },
  steps: { list: 'steps', title: 'label', description: 'body' },
  tabs: { list: 'items', title: 'title', description: 'body' },
  testimonials: { list: 'stories', title: 'title', description: 'body' },
  values: { list: 'items', title: 'title' },
};

/** `mediaSplit` keeps its copy as `paragraphs`; the editor edits one `body`. */
const PARAGRAPH_SEP = '\n\n';

function ctaFromAction(action) {
  const { href, ...rest } = action;
  return { ...rest, url: href };
}

function actionFromCta(cta) {
  const { url, ...rest } = cta;
  return { ...rest, href: url };
}

/**
 * Only string fields move: the editor's `title` / `description` are text
 * inputs. A non-string value (`tabs` items keep `body` as a list of lines)
 * stays under its own key, which the editor passes through.
 */
function itemToPortal(item, spec) {
  const out = { ...item };
  for (const [editorKey, sourceKey] of [['title', spec.title], ['description', spec.description]]) {
    if (sourceKey && typeof item[sourceKey] === 'string') {
      delete out[sourceKey];
      out[editorKey] = item[sourceKey];
    }
  }
  return out;
}

function itemFromPortal(item, spec) {
  const out = { ...item };
  delete out.title;
  delete out.description;
  if (typeof item.title === 'string' && item.title !== '') out[spec.title] = item.title;
  if (spec.description && typeof item.description === 'string' && item.description !== '') {
    out[spec.description] = item.description;
  }
  return out;
}

/** Replace every `image` key into the page's `images` map with the path it names. */
export function resolveImages(value, images) {
  if (Array.isArray(value)) return value.map((v) => resolveImages(v, images));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = k === 'image' && typeof v === 'string' && v in images ? images[v] : resolveImages(v, images);
    }
    return out;
  }
  return value;
}

/** Every `image` value under `value` that names a key of `images`. */
export function imageKeysUsed(value, images, used = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => imageKeysUsed(v, images, used));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'image' && typeof v === 'string' && v in images) used.add(v);
      else imageKeysUsed(v, images, used);
    }
  }
  return used;
}

/** The keys the editor authors; read back separately, never passed through. */
const EDITOR_KEYS = ['heading', 'subheading', 'cta', 'items', 'visualNotes'];

function withoutEditorKeys(content) {
  const out = { ...content };
  for (const k of EDITOR_KEYS) delete out[k];
  return out;
}

/** A typed TNCLD section (home, about, section pages) → `page_sections.content`. */
export function typedSectionToPortal(section) {
  const { title, eyebrow, action, actions, ...rest } = section;
  const out = { ...rest };
  if (title !== undefined) out.heading = title;
  if (eyebrow !== undefined) out.subheading = eyebrow;
  if (action !== undefined) out.cta = ctaFromAction(action);
  if (actions !== undefined) {
    out.cta = ctaFromAction(actions[0]);
    out.actions = actions.slice(1);
  }
  const spec = ITEM_LISTS[section.type];
  if (spec) {
    delete out[spec.list];
    out.items = section[spec.list].map((item) => itemToPortal(item, spec));
  }
  if (section.type === 'mediaSplit') {
    delete out.paragraphs;
    out.body = section.paragraphs.join(PARAGRAPH_SEP);
  }
  return out;
}

/** `page_sections.content` → a typed TNCLD section. */
export function typedSectionFromPortal(content) {
  const { heading, subheading, cta, actions, items } = content;
  const out = withoutEditorKeys(content);
  delete out.actions;
  if (typeof heading === 'string' && heading !== '') out.title = heading;
  if (typeof subheading === 'string' && subheading !== '') out.eyebrow = subheading;
  if (out.body === null) delete out.body;
  if (actions !== undefined) {
    out.actions = cta ? [actionFromCta(cta), ...actions] : actions;
  } else if (cta) {
    out.action = actionFromCta(cta);
  }
  const spec = ITEM_LISTS[content.type];
  if (spec) out[spec.list] = (items ?? []).map((item) => itemFromPortal(item, spec));
  if (content.type === 'mediaSplit') {
    out.paragraphs = typeof out.body === 'string' ? out.body.split(PARAGRAPH_SEP) : [];
    delete out.body;
  }
  return out;
}

/**
 * A markdown page (`pages`): `{ title, lede, sections: [{ title?, body,
 * href? }] }`. The page's own
 * title and lede become an `intro` section so the editor can edit the h1.
 */
export function markdownPageToPortal(page) {
  return [
    { section_type: 'intro', content: { heading: page.title, body: page.lede } },
    ...page.sections.map((s) => {
      const { title, ...rest } = s;
      const content = { ...rest };
      if (title !== undefined) content.heading = title;
      return { section_type: 'content', content };
    }),
  ];
}

export function markdownPageFromPortal(sections) {
  const [intro, ...body] = sections;
  return {
    title: intro.content.heading,
    lede: intro.content.body,
    sections: body.map(({ content }) => {
      const out = withoutEditorKeys(content);
      if (typeof content.heading === 'string' && content.heading !== '') out.title = content.heading;
      return out;
    }),
  };
}

/**
 * The collections TNCLD's Webflow site keeps, carried over as portal
 * collections (tncld#317): one entry per detail page, rendered through one
 * route template each. `key` is the group in `dental`; `route` is its URL base.
 */
export const DETAIL_COLLECTIONS = [
  {
    key: 'serviceDetails',
    slug: 'services',
    name: 'Services',
    singular: 'Service',
    type: 'services',
    route: '/services',
    description: 'One entry per service detail page (/services/<slug>).',
  },
  {
    key: 'technologyDetails',
    slug: 'technologies',
    name: 'Technologies',
    singular: 'Technology',
    type: 'generic',
    route: '/technology',
    description: 'One entry per technology detail page (/technology/<slug>).',
  },
];

/**
 * The fields the portal's entry editor shows. It edits string values only
 * (brik-client-portal `src/components/content/cms-entry-draft.ts`), so the
 * `sections` list rides in `data` untouched until brik-client-portal#8848.
 */
export const DETAIL_FIELD_SCHEMA = [{ key: 'lede', label: 'Lede', type: 'text' }];

/** A detail page `{ title, lede, sections }` → a `cms_entries` row. */
export function detailEntryToPortal(slug, page, sortOrder) {
  const { title, ...data } = page;
  return { title, slug, data, sort_order: sortOrder };
}

/** A `cms_public_v1_entries` row → the detail page it was seeded from. */
export function detailEntryFromPortal(entry) {
  return { title: entry.title, ...entry.data };
}

/**
 * The seed stores every `image` as the path it named, so a page read back has
 * no `images` map. The renderer looks each one up as `images[image]`; mapping
 * every path to itself gives it the same value the file-based read gives.
 */
function imagesByPath(value, images = {}) {
  if (Array.isArray(value)) value.forEach((v) => imagesByPath(v, images));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'image' && typeof v === 'string') images[v] = v;
      else imagesByPath(v, images);
    }
  }
  return images;
}

const bySortOrder = (a, b) => a.sort_order - b.sort_order;

/**
 * The portal's public rows → TNCLD's `dental` content shape (tncld#55 AC2):
 * the inverse of scripts/build-portal-seed.mjs's page plan.
 *
 * `pages` are `cms_public_v1_pages` rows (`path`, `sort_order`), `sections`
 * are `cms_public_v1_sections` rows (`page_path`, `section_type`, `content`,
 * `sort_order`), `footer` and `header` are the `site-settings/footer` and
 * `site-settings/header` entries' `data`, and `details` holds each detail
 * collection's `cms_public_v1_entries` rows (`title`, `slug`, `data`,
 * `sort_order`) under its group key.
 * A page whose path has no TNCLD route is skipped: the site cannot render it.
 */
export function contentFromPortal({ pages, sections, footer, header, details = {} }) {
  const rowsByPath = new Map();
  for (const s of [...sections].sort(bySortOrder)) {
    if (!rowsByPath.has(s.page_path)) rowsByPath.set(s.page_path, []);
    rowsByPath.get(s.page_path).push(s);
  }
  const typed = (path) => {
    const out = (rowsByPath.get(path) ?? []).map((r) => typedSectionFromPortal(r.content));
    return { images: imagesByPath(out), sections: out };
  };
  const markdown = (path) => {
    const rows = rowsByPath.get(path) ?? [];
    if (rows[0]?.section_type !== 'intro') {
      throw new Error(`content: ${path} has no public intro section, so the page has no title`);
    }
    return markdownPageFromPortal(rows);
  };

  for (const path of ['/', '/about']) {
    if (!rowsByPath.has(path)) {
      throw new Error(`content: no public sections for ${path} — is the portal project's public_cms_read on?`);
    }
  }
  const dental = {
    home: typed('/'),
    about: typed('/about'),
    contact: {},
    footer: footer ?? undefined,
    header: header ?? undefined,
    sectionPages: {},
    pages: {},
    serviceDetails: {},
    technologyDetails: {},
  };
  for (const { path } of [...pages].sort(bySortOrder)) {
    if (!rowsByPath.has(path)) continue;
    const [, top, child, extra] = path.split('/');
    if (extra !== undefined) continue;
    if (child === undefined) {
      if (top === 'services' || top === 'patient-resources') dental.sectionPages[top] = typed(path);
    } else if (top === 'about') dental.sectionPages[child] = typed(path);
    else if (top === 'patient-resources') dental.pages[child] = markdown(path);
  }
  for (const { key, slug } of DETAIL_COLLECTIONS) {
    const entries = details[key] ?? [];
    if (!entries.length) throw new Error(`content: no published entries in the ${slug} collection`);
    for (const entry of [...entries].sort(bySortOrder)) dental[key][entry.slug] = detailEntryFromPortal(entry);
  }
  return dental;
}
