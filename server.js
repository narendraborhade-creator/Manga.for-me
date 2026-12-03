import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { firstParam, parseBoundedLimit } from './server/htmlUtils.js';
import { isAllowedRepoHost, safeFetchWithRedirectGuard } from './server/ssrfGuard.js';
import { 
  getPopularManga, 
  searchManga, 
  getMangaDetails, 
  getChapterPages, 
  proxyImage,
  isValidProxyTarget,
  getMangaRecommendations,
  getMangaNews,
  getSourceListings,
  getSourceListingsDetailed
} from './server/mangaProvider.js';
import {
  getToonilyListingsDetailed,
  getToonilyDetails,
  getToonilyChapterPages
} from './server/toonilyProvider.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = parseInt(process.env.PORT || '3000', 10);

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer(async (req, res) => {
  // Enterprise Security Headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const urlObj = new URL(req.url, 'http://localhost');
    const pathname = urlObj.pathname;

    // API Routes
    if (pathname === '/api/manga/popular') {
      const list = await getPopularManga();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(list));
      return;
    }

    if (pathname === '/api/manga/search') {
      const q = firstParam(urlObj.searchParams.get('q')).slice(0, 200);
      const list = await searchManga(q);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(list));
      return;
    }

    if (pathname === '/api/manga/news') {
      const title = firstParam(urlObj.searchParams.get('title')).slice(0, 200);
      const limit = parseBoundedLimit(urlObj.searchParams.get('limit'), 12, 1, 30);
      const news = await getMangaNews(title, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(news));
      return;
    }

    if (pathname === '/api/manga/recommendations') {
      const id = firstParam(urlObj.searchParams.get('id')).slice(0, 150);
      const genresRaw = firstParam(urlObj.searchParams.get('genres')).slice(0, 200);
      const genres = genresRaw ? genresRaw.split(',').map(g => g.trim()).filter(Boolean) : [];
      const limit = parseBoundedLimit(urlObj.searchParams.get('limit'), 8, 1, 30);
      const recommendations = await getMangaRecommendations(id, genres, limit);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ recommendations }));
      return;
    }

    if (pathname === '/api/manga/details') {
      const id = (urlObj.searchParams.get('id') || '').slice(0, 600);
      const refresh = urlObj.searchParams.get('refresh') === 'true';
      const details = await getMangaDetails(id, refresh);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(details));
      return;
    }

    if (pathname === '/api/manga/read') {
      const chapterId = (urlObj.searchParams.get('chapterId') || '').slice(0, 600);
      const mangaId = (urlObj.searchParams.get('mangaId') || '').slice(0, 600);
      const ch = (urlObj.searchParams.get('ch') || '').slice(0, 50);
      const title = (urlObj.searchParams.get('title') || '').slice(0, 300);
      const result = await getChapterPages(chapterId, mangaId, ch, title);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(result));
      return;
    }

    // Mihon Extension Repository Proxy & Cache (Protected against SSRF & redirect bypass)
    if (pathname === '/api/extensions/repo') {
      const repoUrl = urlObj.searchParams.get('url');
      if (!repoUrl || !isValidProxyTarget(repoUrl)) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid repository destination' }));
        return;
      }
      if (!isAllowedRepoHost(repoUrl)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Forbidden: Repository host is not allowlisted' }));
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
        res.setHeader('Cache-Control', 'public, max-age=900'); // 15 mins
        res.end(JSON.stringify(data));
      } catch {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Failed to retrieve repository index' }));
      }
      return;
    }

    // Mihon Source Listings (Popular, Latest, Search per source)
    if (pathname === '/api/extensions/source') {
      const sourceId = urlObj.searchParams.get('id') || '';
      const type = urlObj.searchParams.get('type') || 'popular';
      const q = urlObj.searchParams.get('q') || '';
      const homeUrl = urlObj.searchParams.get('homeUrl') || '';
      const detailed = urlObj.searchParams.get('detailed') === '1';
      const payload = detailed
        ? await getSourceListingsDetailed(sourceId, type, q, homeUrl)
        : await getSourceListings(sourceId, type, q, homeUrl);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(payload));
      return;
    }

    if (pathname === '/api/toonily' || pathname === '/.netlify/functions/toonily') {
      const action = (urlObj.searchParams.get('action') || urlObj.searchParams.get('type') || 'popular').toLowerCase().trim();
      let payload;
      if (action === 'details') {
        const target = (urlObj.searchParams.get('id') || urlObj.searchParams.get('url') || '').slice(0, 300);
        const refresh = urlObj.searchParams.get('refresh') === 'true';
        payload = target ? await getToonilyDetails(target, refresh) : { error: 'Missing id or url' };
      } else if (action === 'read' || action === 'pages') {
        const chapterId = (urlObj.searchParams.get('chapterId') || urlObj.searchParams.get('url') || '').slice(0, 400);
        const mangaId = (urlObj.searchParams.get('mangaId') || '').slice(0, 250);
        const ch = (urlObj.searchParams.get('ch') || '1').slice(0, 40);
        payload = await getToonilyChapterPages(chapterId, mangaId, ch);
      } else {
        const q = (urlObj.searchParams.get('q') || '').slice(0, 200);
        const page = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
        payload = await getToonilyListingsDetailed(action === 'latest' ? 'latest' : (action === 'search' || q ? 'search' : 'popular'), q, page);
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(payload || { items: [] }));
      return;
    }

    if (pathname === '/api/image-proxy') {
      const targetUrl = urlObj.searchParams.get('url');
      if (!targetUrl) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Missing image url parameter' }));
        return;
      }
      if (!isValidProxyTarget(targetUrl)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Forbidden: Invalid proxy destination' }));
        return;
      }
      await proxyImage(targetUrl, res);
      return;
    }

    // Safe Static Asset Resolution (Prevents Path Traversal CWE-22)
    const normalized = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const candidatePath = path.resolve(DIST_DIR, '.' + path.sep + normalized);

    // Strict boundary containment check
    if (!candidatePath.startsWith(DIST_DIR + path.sep) && candidatePath !== DIST_DIR) {
      res.statusCode = 403;
      res.end('Forbidden: Invalid file path');
      return;
    }

    let filePath = candidatePath;
    // If file doesn't exist or is a directory, fallback to dist/index.html (SPA routing)
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      if (ext !== '.html') {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', (streamErr) => {
        console.error('File stream error:', streamErr);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end();
        }
      });
      stream.pipe(res);
      return;
    }

    res.statusCode = 404;
    res.end('Not Found');
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
    }
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`KuroNeko Production Server running on http://localhost:${PORT}`);
});
