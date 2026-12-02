import type { Context } from '@netlify/functions';
import {
  getToonilyListingsDetailed,
  getToonilyDetails,
  getToonilyChapterPages,
} from '../../server/toonilyProvider.js';

function getConfiguredBaseUrl(): string {
  try {
    return Netlify.env.get('TOONILY_BASE_URL') || '';
  } catch {
    return '';
  }
}

function buildJsonResponse(payload: unknown, status = 200, cacheControl = 's-maxage=120, stale-while-revalidate=240') {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default async (req: Request, _context: Context) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return buildJsonResponse({ error: 'Method Not Allowed' }, 405, 'no-store');
  }

  const urlObj = new URL(req.url);
  const action = (urlObj.searchParams.get('action') || urlObj.searchParams.get('type') || 'popular').toLowerCase().trim();
  const baseOverride = getConfiguredBaseUrl();

  try {
    if (action === 'details') {
      const target = (urlObj.searchParams.get('id') || urlObj.searchParams.get('url') || '').slice(0, 300);
      const refresh = urlObj.searchParams.get('refresh') === 'true';
      if (!target) {
        return buildJsonResponse({ error: 'Missing id or url parameter' }, 400, 'no-store');
      }
      const details = await getToonilyDetails(target, refresh, baseOverride);
      const noStore = !details || Boolean(details.cloudflareBlocked) || (details.chapters?.length || 0) === 0;
      return buildJsonResponse(
        details || { id: target, chapters: [], error: 'Toonily series not found' },
        200,
        noStore || refresh ? 'no-store' : 's-maxage=300, stale-while-revalidate=600'
      );
    }

    if (action === 'read' || action === 'pages') {
      const chapterTarget = (urlObj.searchParams.get('chapterId') || urlObj.searchParams.get('url') || '').slice(0, 400);
      const mangaId = (urlObj.searchParams.get('mangaId') || '').slice(0, 250);
      const ch = (urlObj.searchParams.get('ch') || '1').slice(0, 40);
      if (!chapterTarget && !mangaId) {
        return buildJsonResponse({ error: 'Missing chapterId or url parameter' }, 400, 'no-store');
      }
      const result = await getToonilyChapterPages(chapterTarget, mangaId, ch, baseOverride);
      const noStore = Boolean(result?.cloudflareBlocked) || (result?.pages?.length || 0) === 0;
      return buildJsonResponse(
        result || { chapterId: chapterTarget, totalPages: 0, pages: [] },
        200,
        noStore ? 'no-store' : 's-maxage=600, stale-while-revalidate=1200'
      );
    }

    const q = (urlObj.searchParams.get('q') || '').slice(0, 200);
    const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
    const listingType = action === 'latest' ? 'latest' : (action === 'search' || q ? 'search' : 'popular');
    const listing = await getToonilyListingsDetailed(listingType, q, page, baseOverride);
    const noStore = Boolean(listing.cloudflareBlocked) || listing.items.length === 0;
    return buildJsonResponse(
      listing,
      200,
      noStore ? 'no-store' : 's-maxage=120, stale-while-revalidate=240'
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal Toonily Function Error';
    return buildJsonResponse({ error: msg, sourceId: 'toonily', items: [] }, 500, 'no-store');
  }
};
