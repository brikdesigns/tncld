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
 * A markdown page (`pages`, `serviceDetails`, `technologyDetails`):
 * `{ title, lede, sections: [{ title?, body, href? }] }`. The page's own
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
