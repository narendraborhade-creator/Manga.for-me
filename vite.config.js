import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath } from 'url'
import { parseBoundedLimit } from './server/htmlUtils.js'
import { isAllowedRepoHost, safeFetchWithRedirectGuard } from './server/ssrfGuard.js'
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
} from './server/mangaProvider.js'
import {
  getToonilyListingsDetailed,
  getToonilyDetails,
  getToonilyChapterPages
} from './server/toonilyProvider.js'

// Bounded in-memory sliding window rate limiter (120 requests per 10 seconds per socket IP)
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 10000;
const MAX_REQUESTS_PER_WINDOW = 120;
const MAX_RATE_LIMIT_KEYS = 2000;

function checkRateLimit(ip) {
  const now = Date.now();
  let timestamps = (rateLimitMap.get(ip) || []).filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    rateLimitMap.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  if (rateLimitMap.has(ip)) rateLimitMap.delete(ip);
  while (rateLimitMap.size >= MAX_RATE_LIMIT_KEYS) {
    const oldestIp = rateLimitMap.keys().next().value;
    if (!oldestIp) break;
    rateLimitMap.delete(oldestIp);
  }
  rateLimitMap.set(ip, timestamps);
  return true;
}

function mangaApiPlugin() {
  const handler = async (req, res, next) => {
    // 1. Enterprise Security Headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https: http:; connect-src 'self' https: http: ws: wss:;"
    );

    try {
      const urlObj = new URL(req.url, 'http://localhost');
      const pathname = urlObj.pathname;

      if (pathname.startsWith('/api/')) {
        // 2. Input Sanitization & Injection Defense
        if (req.url.includes('\0') || req.url.includes('%00') || req.url.includes('../')) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Bad Request: Malformed input detected' }));
          return;
        }

        // 3. Sliding Window Rate Limiting (key by socket address, not spoofable X-Forwarded-For)
        const clientIp = req.socket?.remoteAddress || '127.0.0.1';
        if (!checkRateLimit(clientIp)) {
          res.statusCode = 429;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Retry-After', '5');
          res.end(JSON.stringify({ error: 'Too Many Requests. Please slow down.' }));
          return;
        }
      }

      if (pathname === '/api/manga/popular') {
        const list = await getPopularManga();
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(list));
        return;
      }

      if (pathname === '/api/manga/search') {
        const q = (urlObj.searchParams.get('q') || '').slice(0, 200);
        const list = await searchManga(q);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(list));
        return;
      }

      if (pathname === '/api/manga/news') {
        const title = (urlObj.searchParams.get('title') || '').slice(0, 200);
        const limit = parseBoundedLimit(urlObj.searchParams.get('limit'), 12, 1, 30);
        const news = await getMangaNews(title, limit);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(news));
        return;
      }

      if (pathname === '/api/manga/recommendations') {
        const id = (urlObj.searchParams.get('id') || '').slice(0, 150);
        const genresRaw = (urlObj.searchParams.get('genres') || '').slice(0, 200);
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
          res.setHeader('Cache-Control', 'public, max-age=900');
          res.end(JSON.stringify(data));
        } catch {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Failed to retrieve repository index' }));
        }
        return;
      }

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

      next();
    } catch (err) {
      console.error('API Error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Internal Server Error' }));
      }
    }
  };

  return {
    name: 'manga-api-plugin',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    mangaApiPlugin(),
  ],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
        }
      }
    }
  }
})
