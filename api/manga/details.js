import { getMangaDetails } from '../../server/mangaProvider.js';
import { cleanTitle, getFallbackCover, isMachineId, firstParam } from '../../server/htmlUtils.js';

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

  const urlObj = new URL(req.url, 'http://localhost');
  const id = firstParam(req.query?.id ?? urlObj.searchParams.get('id')).slice(0, 600);
  try {
    const refresh = firstParam(req.query?.refresh ?? urlObj.searchParams.get('refresh')) === 'true';

    if (!id) {
      res.status(400).json({ error: 'Missing manga id parameter' });
      return;
    }

    const details = await getMangaDetails(id, refresh);
    let safeTitle = cleanTitle(id.split('/')[1] || id);
    if (isMachineId(safeTitle)) {
      safeTitle = 'Manga Series';
    }
    const hasChapters = Array.isArray(details?.chapters) && details.chapters.length > 0;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', (refresh || !hasChapters || details?.error || details?.cloudflareBlocked) ? 'no-cache, no-store, must-revalidate' : 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json(details || {
      id,
      title: safeTitle,
      englishTitle: safeTitle,
      coverUrl: getFallbackCover(safeTitle),
      description: `${safeTitle} information and chapters are being refreshed.`,
      status: 'Ongoing',
      author: 'Top Artist',
      tags: ['Manga', 'Ongoing'],
      chapters: [],
      totalChapters: 0,
    });
  } catch (err) {
    console.warn('Vercel API handled error (/api/manga/details):', err.message);
    const safeId = id || 'manga';
    let safeTitle = cleanTitle(safeId.split('/')[1] || safeId);
    if (isMachineId(safeTitle)) {
      safeTitle = 'Manga Series';
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      id: safeId,
      title: safeTitle,
      englishTitle: safeTitle,
      coverUrl: getFallbackCover(safeTitle),
      description: `${safeTitle} information and chapters are being refreshed.`,
      status: 'Ongoing',
      author: 'Top Artist',
      tags: ['Manga', 'Ongoing'],
      chapters: [],
      totalChapters: 0,
    });
  }
}
