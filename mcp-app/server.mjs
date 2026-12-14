import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_BASE = (process.env.KURONEKO_API_BASE || 'https://manga-for-me.vercel.app').replace(/\/+$/, '');
const APP_URI = 'ui://kuroneko/app.html';
const RESOURCE_MIME = 'text/html;profile=mcp-app';

function parseDataDir() {
  const arg = process.argv.find((a) => a.startsWith('--data_dir='));
  if (arg) {
    const dir = arg.slice('--data_dir='.length).trim();
    if (dir && !dir.includes('${')) return dir;
  }
  return path.join(os.homedir(), '.kuroneko-mcp-data');
}

const DATA_DIR = parseDataDir();
const STATE_FILE = path.join(DATA_DIR, 'library-state.json');

function ensureState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return {
        bookmarks: parsed?.bookmarks && typeof parsed.bookmarks === 'object' ? parsed.bookmarks : {},
        history: Array.isArray(parsed?.history) ? parsed.history : [],
      };
    }
  } catch {}
  return { bookmarks: {}, history: [] };
}

function writeState(nextState) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(nextState, null, 2), 'utf8');
  } catch {}
  return nextState;
}

function isSafeRemoteUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h)) {
      return false;
    }
    if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return false;
    return true;
  } catch {
    return false;
  }
}

function inferImageReferer(targetUrl) {
  try {
    const u = new URL(targetUrl);
    const h = u.hostname.toLowerCase();
    if (h.includes('mangakatana') || h.includes('katcdn')) return 'https://mangakatana.com/';
    if (h.includes('weebcentral') || h.includes('lowee.us') || h.includes('compsci88') || h.includes('planeptune') || h.includes('lastation')) return 'https://weebcentral.com/';
    if (h.includes('mangadex')) return 'https://mangadex.org/';
    if (h.includes('mangapill') || h.includes('readdetectiveconan')) return 'https://mangapill.com/';
    if (h.includes('2xstorage') || h.includes('mangagoku') || h.includes('kakamanga')) return 'https://www.mangagoku.com/';
    if (h.includes('flamecomics')) return 'https://flamecomics.xyz/';
    if (h.includes('asura')) return 'https://asuracomic.net/';
    return `${u.protocol}//${u.host}/`;
  } catch {
    return '';
  }
}

function normalizeUrl(u) {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/')) return `${API_BASE}${u}`;
  return u;
}

function normalizeMangaItem(item) {
  if (!item || typeof item !== 'object') return item;
  return {
    ...item,
    coverUrl: normalizeUrl(item.coverUrl),
    rawCoverUrl: normalizeUrl(item.rawCoverUrl || item.coverUrl),
  };
}

async function fetchBackendJson(apiPath, timeoutMs = 12000) {
  const res = await fetch(`${API_BASE}${apiPath}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'KuroNeko-MCP-App/2.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Backend HTTP ${res.status}`);
  return await res.json();
}

function readAppHtml() {
  const overridePath = process.env.KURONEKO_APP_HTML;
  const htmlPath = overridePath ? path.resolve(overridePath) : path.join(__dirname, 'dist', 'index.html');
  return fs.readFileSync(htmlPath, 'utf8');
}

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'KuroNeko', hideFloatingComposer: true },
      { type: 'global', title: 'KuroNeko' },
    ],
  },
};

const INLINE_META = {
  ui: { resourceUri: APP_URI },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

export function createKuroNekoMcpServer() {
  const server = new McpServer(
    { name: 'kuroneko-mcp-app', version: '2.0.0' },
    { capabilities: { resources: {}, tools: {} } }
  );

  server.registerResource(
    'KuroNeko Manga App UI',
    APP_URI,
    {
      description: 'Interactive KuroNeko Manga & Webtoon Reader, Live Search, and Library UI',
      mimeType: RESOURCE_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
          csp: {
            resourceDomains: [
              'https://s4.anilist.co',
              'https://*.anilist.co',
              'https://uploads.mangadex.org',
              'https://manga-for-me.vercel.app',
            ],
          },
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME,
          text: readAppHtml(),
        },
      ],
    })
  );

  server.registerTool(
    'open_kuroneko',
    {
      title: 'Open KuroNeko Manga Reader',
      description: 'Opens the interactive KuroNeko Manga & Webtoon Hub with trending manga, live multi-source search, library, and chapter reader.',
      inputSchema: {
        tab: z.enum(['discover', 'library', 'history']).optional(),
        query: z.string().optional(),
      },
      _meta: PANE_META,
    },
    async ({ tab, query } = {}) => {
      const state = ensureState();
      let items = [];
      let sourceMode = 'popular';
      try {
        if (query && query.trim()) {
          sourceMode = 'search';
          const raw = await fetchBackendJson(`/api/manga/search?q=${encodeURIComponent(query.trim())}`);
          items = (Array.isArray(raw) ? raw : []).slice(0, 36).map(normalizeMangaItem);
        } else {
          const raw = await fetchBackendJson('/api/manga/popular');
          items = (Array.isArray(raw) ? raw : []).slice(0, 36).map(normalizeMangaItem);
        }
      } catch {}

      return {
        content: [
          {
            type: 'text',
            text: `Opened KuroNeko (${sourceMode}, ${items.length} titles loaded, ${Object.keys(state.bookmarks).length} bookmarked).`,
          },
        ],
        structuredContent: {
          view: tab || 'discover',
          query: query || '',
          items,
          bookmarks: state.bookmarks,
          history: state.history,
        },
      };
    }
  );

  server.registerTool(
    'search_kuroneko',
    {
      title: 'Search Manga in KuroNeko',
      description: 'Searches live manga sources in KuroNeko and opens the interactive results grid inline or in the side pane.',
      inputSchema: {
        query: z.string().optional(),
      },
      _meta: INLINE_META,
    },
    async ({ query } = {}) => {
      const q = (query || '').trim();
      const state = ensureState();
      let items = [];
      try {
        const endpoint = q ? `/api/manga/search?q=${encodeURIComponent(q)}` : '/api/manga/popular';
        const raw = await fetchBackendJson(endpoint);
        items = (Array.isArray(raw) ? raw : []).slice(0, 36).map(normalizeMangaItem);
      } catch {}
      return {
        content: [
          {
            type: 'text',
            text: q
              ? `Found ${items.length} manga results for "${q}" in KuroNeko.`
              : `Loaded ${items.length} trending titles in KuroNeko.`,
          },
        ],
        structuredContent: {
          view: 'discover',
          query: q,
          items,
          bookmarks: state.bookmarks,
          history: state.history,
        },
      };
    }
  );

  server.registerTool(
    'app_search',
    {
      description: 'App-only live catalog and search endpoint.',
      inputSchema: {
        query: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ query } = {}) => {
      const q = (query || '').trim();
      const raw = await fetchBackendJson(q ? `/api/manga/search?q=${encodeURIComponent(q)}` : '/api/manga/popular');
      const items = (Array.isArray(raw) ? raw : []).slice(0, 40).map(normalizeMangaItem);
      return {
        content: [{ type: 'text', text: JSON.stringify({ count: items.length }) }],
        structuredContent: { items, query: q },
      };
    }
  );

  server.registerTool(
    'app_get_details',
    {
      description: 'App-only manga details & full chapter list fetcher.',
      inputSchema: {
        mangaId: z.string(),
        refresh: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ mangaId, refresh }) => {
      const details = await fetchBackendJson(
        `/api/manga/details?id=${encodeURIComponent(mangaId)}${refresh ? '&refresh=true' : ''}`,
        14000
      );
      if (details?.coverUrl) details.coverUrl = normalizeUrl(details.coverUrl);
      if (details?.rawCoverUrl) details.rawCoverUrl = normalizeUrl(details.rawCoverUrl);
      return {
        content: [{ type: 'text', text: `${details?.title || mangaId} (${details?.chapters?.length || 0} chapters)` }],
        structuredContent: { details },
      };
    }
  );

  server.registerTool(
    'app_get_chapter_pages',
    {
      description: 'App-only chapter page resolver.',
      inputSchema: {
        chapterId: z.string(),
        mangaId: z.string().optional(),
        ch: z.string().optional(),
        title: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ chapterId, mangaId, ch, title }) => {
      const qs = new URLSearchParams({
        chapterId: chapterId || '',
        mangaId: mangaId || '',
        ch: ch || '',
        title: title || '',
      });
      const data = await fetchBackendJson(`/api/manga/read?${qs.toString()}`, 18000);
      const pages = (data?.pages || []).map((p) => ({
        ...p,
        url: normalizeUrl(p.url),
        originalUrl: normalizeUrl(p.originalUrl || p.url),
      }));
      return {
        content: [{ type: 'text', text: `Loaded ${pages.length} pages.` }],
        structuredContent: {
          chapterId,
          totalPages: pages.length,
          pages,
          sourceUrl: data?.sourceUrl || '',
          warning: data?.warning || '',
        },
      };
    }
  );

  server.registerTool(
    'app_fetch_image',
    {
      description: 'App-only image fetcher returning base64 data URI for CSP-isolated iframe rendering.',
      inputSchema: {
        url: z.string(),
        referer: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ url, referer }) => {
      const resolved = normalizeUrl(url);
      if (!isSafeRemoteUrl(resolved)) {
        return {
          content: [{ type: 'text', text: 'Invalid image URL' }],
          structuredContent: { dataUrl: '' },
        };
      }
      try {
        const res = await fetch(resolved, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
            Referer: referer || inferImageReferer(resolved),
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
          },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0 || buf.length > 8 * 1024 * 1024) {
          return { content: [{ type: 'text', text: 'Empty or oversized image' }], structuredContent: { dataUrl: '' } };
        }
        const ct = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
        const mime = ct.startsWith('image/') ? ct : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
        return {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: { dataUrl },
        };
      } catch (err) {
        return {
          content: [{ type: 'text', text: err?.message || 'Fetch error' }],
          structuredContent: { dataUrl: '' },
        };
      }
    }
  );

  server.registerTool(
    'app_save_state',
    {
      description: 'App-only persistent state saver for bookmarks and reading history.',
      inputSchema: {
        action: z.enum(['get_state', 'toggle_bookmark', 'record_progress']),
        manga: z.record(z.any()).optional(),
        progress: z.record(z.any()).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async ({ action, manga, progress }) => {
      const state = ensureState();
      if (action === 'toggle_bookmark' && manga?.id) {
        if (state.bookmarks[manga.id]) {
          delete state.bookmarks[manga.id];
        } else {
          state.bookmarks[manga.id] = {
            id: manga.id,
            title: manga.englishTitle || manga.title || 'Manga',
            coverUrl: normalizeUrl(manga.coverUrl || ''),
            latestChapter: manga.latestChapter || manga.totalChapters || '?',
            sourceName: manga.sourceName || 'KuroNeko',
            updatedAt: new Date().toISOString(),
          };
        }
        writeState(state);
      } else if (action === 'record_progress' && progress?.mangaId) {
        const entry = {
          mangaId: progress.mangaId,
          mangaTitle: progress.mangaTitle || 'Manga',
          coverUrl: normalizeUrl(progress.coverUrl || ''),
          chapterId: progress.chapterId || '',
          chapterNumber: progress.chapterNumber || '1',
          updatedAt: new Date().toISOString(),
        };
        state.history = [entry, ...state.history.filter((h) => h.mangaId !== entry.mangaId)].slice(0, 40);
        if (state.bookmarks[entry.mangaId] && progress.latestChapter) {
          state.bookmarks[entry.mangaId].latestChapter = String(progress.latestChapter);
        }
        writeState(state);
      }
      return {
        content: [{ type: 'text', text: `State updated (${Object.keys(state.bookmarks).length} bookmarks, ${state.history.length} history).` }],
        structuredContent: { bookmarks: state.bookmarks, history: state.history },
      };
    }
  );

  return server;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const server = createKuroNekoMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
