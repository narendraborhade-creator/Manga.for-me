import {
  getToonilyListingsDetailed,
  getToonilyDetails,
  getToonilyChapterPages,
} from '../server/toonilyProvider.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    const action = (req.query?.action || req.query?.type || urlObj.searchParams.get('action') || urlObj.searchParams.get('type') || 'popular').toLowerCase().trim();

    if (action === 'details') {
      const target = (req.query?.id || req.query?.url || urlObj.searchParams.get('id') || urlObj.searchParams.get('url') || '').slice(0, 300);
      const refresh = (req.query?.refresh || urlObj.searchParams.get('refresh')) === 'true';
      if (!target) {
        res.status(400).json({ error: 'Missing id or url parameter' });
        return;
      }
      const details = await getToonilyDetails(target, refresh);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', !details || details.cloudflareBlocked || refresh ? 'no-store' : 's-maxage=300, stale-while-revalidate=600');
      res.status(200).json(details || { id: target, chapters: [], error: 'Toonily series not found' });
      return;
    }

    if (action === 'read' || action === 'pages') {
      const chapterTarget = (req.query?.chapterId || req.query?.url || urlObj.searchParams.get('chapterId') || urlObj.searchParams.get('url') || '').slice(0, 400);
      const mangaId = (req.query?.mangaId || urlObj.searchParams.get('mangaId') || '').slice(0, 250);
      const ch = (req.query?.ch || urlObj.searchParams.get('ch') || '1').slice(0, 40);
      const result = await getToonilyChapterPages(chapterTarget, mangaId, ch);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', result?.cloudflareBlocked ? 'no-store' : 's-maxage=600, stale-while-revalidate=1200');
      res.status(200).json(result || { chapterId: chapterTarget, totalPages: 0, pages: [] });
      return;
    }

    const q = (req.query?.q || urlObj.searchParams.get('q') || '').slice(0, 200);
    const page = Math.max(1, parseInt(String(req.query?.page || urlObj.searchParams.get('page') || '1'), 10) || 1);
    const listingType = action === 'latest' ? 'latest' : (action === 'search' || q ? 'search' : 'popular');
    const listing = await getToonilyListingsDetailed(listingType, q, page);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', listing.cloudflareBlocked || listing.items.length === 0 ? 'no-store' : 's-maxage=120, stale-while-revalidate=240');
    res.status(200).json(listing);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Internal Toonily API Error', sourceId: 'toonily', items: [] });
  }
}
