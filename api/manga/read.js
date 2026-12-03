import { getChapterPages } from '../../server/mangaProvider.js';
import { firstParam } from '../../server/htmlUtils.js';

export default async function handler(req, res) {
  // Global CORS Headers so GitHub Pages can call Vercel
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
  const chapterId = firstParam(req.query?.chapterId ?? urlObj.searchParams.get('chapterId')).slice(0, 600);
  try {
    const mangaId = firstParam(req.query?.mangaId ?? urlObj.searchParams.get('mangaId')).slice(0, 600);
    const chapterNumber = firstParam(req.query?.ch ?? req.query?.chapterNumber ?? urlObj.searchParams.get('ch')).slice(0, 50);
    const title = firstParam(req.query?.title ?? urlObj.searchParams.get('title')).slice(0, 300);

    if (!chapterId && (!mangaId || !chapterNumber)) {
      res.status(400).json({ error: 'Missing chapterId parameter' });
      return;
    }

    const result = await getChapterPages(chapterId, mangaId, chapterNumber, title);
    const hasPages = Array.isArray(result?.pages) && result.pages.length > 0;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', (hasPages && !result?.cloudflareBlocked) ? 's-maxage=600, stale-while-revalidate=1200' : 'no-store');
    res.status(200).json(result || {
      chapterId: chapterId || '',
      totalPages: 0,
      pages: [],
      warning: 'Chapter images are being synchronized.',
    });
  } catch (err) {
    console.warn('Vercel API handled error (/api/manga/read):', err.message);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      chapterId: chapterId || '',
      totalPages: 0,
      pages: [],
      warning: 'Chapter images are being synchronized.',
    });
  }
}
