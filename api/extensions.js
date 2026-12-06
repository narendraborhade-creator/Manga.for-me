import {
  getSourceListings,
  getSourceListingsDetailed,
  isValidProxyTarget,
} from '../server/mangaProvider.js';
import { firstParam } from '../server/htmlUtils.js';
import { isAllowedRepoHost, safeFetchWithRedirectGuard } from '../server/ssrfGuard.js';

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
  const action = firstParam(req.query?.action ?? urlObj.searchParams.get('action'), '').toLowerCase().trim()
    || (urlObj.pathname.endsWith('/repo') ? 'repo' : 'source');

  if (action === 'repo') {
    const repoUrl = firstParam(req.query?.url ?? urlObj.searchParams.get('url')).slice(0, 600);
    if (!repoUrl || !isValidProxyTarget(repoUrl)) {
      res.status(400).json({ error: 'Invalid repository destination' });
      return;
    }
    if (!isAllowedRepoHost(repoUrl)) {
      res.status(403).json({ error: 'Forbidden: Repository host is not allowlisted' });
      return;
    }
    try {
      const repoRes = await safeFetchWithRedirectGuard(
        repoUrl,
        { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } },
        { timeoutMs: 9000, maxRedirects: 3, allowHostFn: isAllowedRepoHost }
      );
      if (!repoRes.ok) throw new Error(`HTTP ${repoRes.status}`);
      const data = await repoRes.json();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
      res.status(200).json(data);
    } catch {
      res.status(502).json({ error: 'Failed to retrieve repository index' });
    }
    return;
  }

  const sourceId = firstParam(req.query?.id ?? urlObj.searchParams.get('id')).slice(0, 120);
  const rawType = firstParam(req.query?.type ?? urlObj.searchParams.get('type'), 'popular').toLowerCase().trim();
  const type = (rawType === 'latest' || rawType === 'search') ? rawType : 'popular';
  const q = firstParam(req.query?.q ?? urlObj.searchParams.get('q')).slice(0, 200);
  const homeUrl = firstParam(req.query?.homeUrl ?? urlObj.searchParams.get('homeUrl')).slice(0, 300);
  const detailed = firstParam(req.query?.detailed ?? urlObj.searchParams.get('detailed')) === '1';

  if (homeUrl && !isValidProxyTarget(homeUrl)) {
    res.status(400).json({ error: 'Invalid source homeUrl destination' });
    return;
  }

  try {
    const payload = detailed
      ? await getSourceListingsDetailed(sourceId, type, q, homeUrl)
      : await getSourceListings(sourceId, type, q, homeUrl);
    const items = Array.isArray(payload) ? payload : (payload?.items || []);
    const blocked = Boolean(!Array.isArray(payload) && payload?.cloudflareBlocked);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', (items.length > 0 && !blocked) ? 's-maxage=120, stale-while-revalidate=300' : 'no-store');
    res.status(200).json(payload);
  } catch (err) {
    console.warn('Vercel API handled error (/api/extensions):', err.message);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(detailed
      ? { items: [], sourceId, sourceUrl: homeUrl || '', cloudflareBlocked: false, error: 'Source temporarily unavailable', code: 'error' }
      : []);
  }
}
