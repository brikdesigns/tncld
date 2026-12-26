import { contentFromPortal, DETAIL_COLLECTIONS, PORTAL_PROJECT_ID } from '../../scripts/lib/portal-cms-map.mjs';
import { createPublicClient } from './supabase/server';

/**
 * Reads TNCLD's content from the portal CMS (tncld#55 AC2), through the
 * portal's versioned public views (`cms_public_v1_*`, brik-client-portal
 * migration 00348) and the anon key only. The views return rows only while
 * the project's `public_cms_read` is on, and only approved, unhidden content
 * of public pages; RLS enforces that, not this code.
 *
 * The rows go back into the `json/cms-data.json` shape through
 * scripts/lib/portal-cms-map.mjs, the same map that wrote the seed, so the
 * templates render either source unchanged.
 */

/** A capped read is not the whole page tree: refuse it rather than render a partial site. */
async function readAll<T>(
  view: string,
  columns: string,
  filter: Record<string, string> = {},
): Promise<T[]> {
  let query = createPublicClient()
    .from(view)
    .select(columns, { count: 'exact' })
    .eq('project_id', PORTAL_PROJECT_ID);
  for (const [column, value] of Object.entries(filter)) query = query.eq(column, value);
  const { data, error, count } = await query.range(0, 9999);
  if (error) throw new Error(`content: ${view}: ${error.message}`);
  if (!data || data.length !== count) {
    throw new Error(`content: ${view} returned ${data?.length ?? 0} of ${count} rows`);
  }
  return data as T[];
}

export async function loadPortalContent(): Promise<unknown> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error(
      'content: TNCLD_CONTENT_SOURCE=portal needs NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY',
    );
  }
  type DetailEntry = { title: string; slug: string; data: unknown; sort_order: number };
  const detailEntries = Promise.all(
    DETAIL_COLLECTIONS.map(({ slug }) =>
      readAll<DetailEntry>('cms_public_v1_entries', 'title, slug, data, sort_order', { collection_slug: slug }),
    ),
  );
  const [pages, sections, footer, header, details] = await Promise.all([
    readAll<{ path: string; sort_order: number }>('cms_public_v1_pages', 'path, sort_order'),
    readAll<{ page_path: string; section_type: string; content: unknown; sort_order: number }>(
      'cms_public_v1_sections',
      'page_path, section_type, content, sort_order',
    ),
    readAll<{ data: unknown }>('cms_public_v1_entries', 'data', {
      collection_slug: 'site-settings',
      slug: 'footer',
    }),
    readAll<{ data: unknown }>('cms_public_v1_entries', 'data', {
      collection_slug: 'site-settings',
      slug: 'header',
    }),
    detailEntries,
  ]);
  return contentFromPortal({
    pages,
    sections,
    footer: footer[0]?.data ?? null,
    header: header[0]?.data ?? null,
    details: Object.fromEntries(DETAIL_COLLECTIONS.map(({ key }, i) => [key, details[i]])),
  });
}
