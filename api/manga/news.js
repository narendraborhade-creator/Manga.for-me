import { getMangaNews } from '../../server/mangaProvider.js';
import { firstParam, parseBoundedLimit } from '../../server/htmlUtils.js';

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
    const title = firstParam(req.query?.title ?? urlObj.searchParams.get('title')).slice(0, 200);
    const limit = parseBoundedLimit(req.query?.limit ?? urlObj.searchParams.get('limit'), 12, 1, 30);

    const news = await getMangaNews(title, limit);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200');
    res.status(200).json(Array.isArray(news) ? news : []);
  } catch (err) {
    console.warn('Vercel API handled error (/api/manga/news):', err.message);
    res.setHeader('Content-Type', 'application/json');
    res.status(200).json([]);
  }
}
