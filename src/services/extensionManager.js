/**
 * Mihon / Tachiyomi Extension & Repository Management System
 * Handles Extension Repositories, Extension Store, Installed Sources & Source Browsing.
 */

import { 
  getApiBaseUrl, 
  resolveApiTargetBase,
  resolveBackendApiUrl,
  fetchClientHtml, 
  fetchClientPage,
  cleanTitle, 
  decodeHtml, 
  FALLBACK_MANGA_CATALOG, 
  toBase64Url,
  getFallbackCover
} from './mangaApi.js';
import { getNsfwSourceUrls, isSameSiteDomain, parseNsfwListingHtml } from '../../server/nsfwParsers.js';
import { sanitizeSafeUrl } from '../../server/htmlUtils.js';
import { idbKvGet, idbKvSet, idbKvDelete } from './downloadManager.js';

const STORAGE_KEYS = {
  REPOSITORIES: 'mihon_repositories_v1',
  INSTALLED_EXTENSIONS: 'mihon_installed_extensions_v1',
  PINNED_SOURCES: 'mihon_pinned_sources_v1',
  ACTIVE_EXTENSIONS: 'mihon_active_extensions_v1',
  DISABLED_SUBSOURCES: 'mihon_disabled_subsources_v1',
  CACHE_PREFIX: 'mihon_repo_cache_',
  LAST_SYNC: 'mihon_last_sync_timestamp'
};

function withSourceError(items, errorMeta = null) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0 && errorMeta && typeof errorMeta === 'object') {
    list.sourceError = {
      sourceId: errorMeta.sourceId || '',
      sourceName: errorMeta.sourceName || errorMeta.sourceId || 'Source',
      sourceUrl: errorMeta.sourceUrl || '',
      cloudflareBlocked: Boolean(errorMeta.cloudflareBlocked),
      error: errorMeta.error || (errorMeta.cloudflareBlocked ? 'Cloudflare verification required' : 'No titles returned by source.'),
    };
  }
  return list;
}

async function fetchBackendSourceCatalog(sourceId, mode, q, homeParam = '', timeoutMs = 5500, { allowHybridFallback = true } = {}) {
  const baseUrl = resolveApiTargetBase(allowHybridFallback);
  if (baseUrl === null) return null;
  const normalizeItems = (list) => (Array.isArray(list) ? list : []).map((item) => (
    item && typeof item === 'object' && item.coverUrl
      ? { ...item, coverUrl: resolveBackendApiUrl(item.coverUrl, baseUrl) }
      : item
  ));
  const url = baseUrl
    ? `${baseUrl}/api/extensions/source?id=${encodeURIComponent(sourceId)}&type=${mode}${q ? `&q=${encodeURIComponent(q)}` : ''}${homeParam}&detailed=1`
    : `/api/extensions/source?id=${encodeURIComponent(sourceId)}&type=${mode}${q ? `&q=${encodeURIComponent(q)}` : ''}${homeParam}&detailed=1`;
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) return null;
  const payload = await res.json();
  if (Array.isArray(payload)) {
    return { items: normalizeItems(payload), cloudflareBlocked: false, error: null, sourceUrl: '' };
  }
  if (payload && typeof payload === 'object') {
    return {
      items: normalizeItems(payload.items),
      cloudflareBlocked: Boolean(payload.cloudflareBlocked),
      error: payload.error || null,
      sourceUrl: payload.sourceUrl || '',
    };
  }
  return null;
}

// Official Keiyoushi Extension Repository (the gold standard for Mihon & Tachiyomi)
export const DEFAULT_REPOSITORIES = [
  {
    id: 'keiyoushi',
    name: 'Keiyoushi Repository (Official)',
    url: 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.json',
    fallbackUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions@repo/index.json',
    website: 'https://keiyoushi.github.io',
    isOfficial: true,
    enabled: true,
    lastSynced: null,
    extensionsCount: 1692
  }
];

// Default pre-installed sources for instant out-of-the-box reading
export const DEFAULT_PREINSTALLED_EXTENSIONS = [
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.mangakatana',
    name: 'MangaKatana',
    versionName: '1.4.38',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/mangakatana/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: true,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'mangakatana', name: 'MangaKatana', language: 'en', homeUrl: 'https://mangakatana.com', badge: '30k+ HQ' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.weebcentral',
    name: 'WeebCentral',
    versionName: '1.4.15',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/weebcentral/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: true,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'weebcentral', name: 'WeebCentral', language: 'en', homeUrl: 'https://weebcentral.com', badge: '15k+ Clean' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.mangadex',
    name: 'MangaDex',
    versionName: '1.4.210',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/mangadex/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: true,
    contentWarning: 'CONTENT_WARNING_MIXED',
    sources: [
      { id: 'mangadex', name: 'MangaDex', language: 'all', homeUrl: 'https://mangadex.org', badge: 'Official Multi' },
      { id: 'mangadex_nsfw', name: 'MangaDex (18+)', language: 'all', homeUrl: 'https://mangadex.org', badge: '18+ Erotica', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.asurascans',
    name: 'Asura Scans',
    versionName: '1.4.62',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/asurascans/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'asura', name: 'Asura Scans', language: 'en', homeUrl: 'https://asuracomic.net', badge: 'Fast Manhwa' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.flamecomics',
    name: 'Flame Comics',
    versionName: '1.4.28',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/flamecomics/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'flame', name: 'Flame Comics', language: 'en', homeUrl: 'https://flamecomics.xyz', badge: 'Weekly Action' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.thunderscans',
    name: 'Thunder Scans',
    versionName: '1.4.19',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/thunderscans/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'thunder', name: 'Thunder Scans', language: 'en', homeUrl: 'https://en-thunderscans.com', badge: 'New Drops' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.webtoons',
    name: 'Webtoons',
    versionName: '1.4.45',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/webtoons/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'webtoon', name: 'Webtoons', language: 'all', homeUrl: 'https://webtoons.com', badge: 'Full-Color' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.mangapill',
    name: 'MangaPill',
    versionName: '1.4.20',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/mangapill/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_SAFE',
    sources: [
      { id: 'mangapill', name: 'MangaPill', language: 'en', homeUrl: 'https://mangapill.com', badge: 'Mirror CDN' }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.manga18fx',
    name: 'Manga18fx',
    versionName: '1.4.12',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/manga18fx/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'manga18fx', name: 'Manga18fx', language: 'en', homeUrl: 'https://manga18fx.com', badge: '18+ Adult', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.nhentai',
    name: 'NHentai',
    versionName: '1.4.40',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/nhentai/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'nhentai', name: 'NHentai', language: 'all', homeUrl: 'https://nhentai.net', badge: '18+ Doujin', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.doujindesu',
    name: 'DoujinDesu',
    versionName: '1.4.15',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/doujindesu/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'doujindesu', name: 'DoujinDesu', language: 'all', homeUrl: 'https://doujindesu.tv', badge: '18+ Color', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.toonily',
    name: 'Toonily',
    versionName: '1.4.30',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/toonily/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'toonily', name: 'Toonily', language: 'en', homeUrl: 'https://toonily.com', badge: '18+ Webtoon', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.manhwa18',
    name: 'Manhwa18',
    versionName: '1.4.18',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/manhwa18/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'manhwa18', name: 'Manhwa18', language: 'en', homeUrl: 'https://manhwa18.com', badge: '18+ Manhwa', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.manhwa18net',
    name: 'Manhwa18.net',
    versionName: '1.4.20',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/manhwa18/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'manhwa18net', name: 'Manhwa18.net', language: 'en', homeUrl: 'https://manhwa18.net', badge: '18+ Webtoon', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.manhwa18cc',
    name: 'Manhwa18.cc',
    versionName: '1.4.14',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/manhwa18cc/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'manhwa18cc', name: 'Manhwa18.cc', language: 'en', homeUrl: 'https://manhwa18.cc', badge: '18+ Raw/En', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.hentairead',
    name: 'HentaiRead',
    versionName: '1.4.16',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/hentairead/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'hentairead', name: 'HentaiRead', language: 'en', homeUrl: 'https://hentairead.com', badge: '18+ English', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.asmhentai',
    name: 'AsmHentai',
    versionName: '1.4.11',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/asmhentai/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'asmhentai', name: 'AsmHentai', language: 'all', homeUrl: 'https://asmhentai.com', badge: '18+ Gallery', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.ehentai',
    name: 'E-Hentai',
    versionName: '1.4.29',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/ehentai/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'ehentai', name: 'E-Hentai', language: 'all', homeUrl: 'https://e-hentai.org', badge: '18+ Archive', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.en.allporncomic',
    name: 'AllPornComic',
    versionName: '1.4.10',
    lang: 'en',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/en/allporncomic/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'allporncomic', name: 'AllPornComic', language: 'en', homeUrl: 'https://allporncomic.com', badge: '18+ Comics', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.hentaifox',
    name: 'HentaiFox',
    versionName: '1.4.14',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/hentaifox/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'hentaifox', name: 'HentaiFox', language: 'all', homeUrl: 'https://hentaifox.com', badge: '18+ Doujin', isNsfw: true }
    ]
  },
  {
    pkg: 'eu.kanade.tachiyomi.extension.all.imhentai',
    name: 'IMHentai',
    versionName: '1.4.12',
    lang: 'all',
    iconUrl: 'https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/all/imhentai/res/mipmap-xhdpi/ic_launcher.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'imhentai', name: 'IMHentai', language: 'all', homeUrl: 'https://imhentai.xxx', badge: '18+ Gallery', isNsfw: true }
    ]
  },
  {
    pkg: 'builtin.anilist.nsfw',
    name: 'AniList (18+)',
    versionName: '1.0.0',
    lang: 'all',
    iconUrl: 'https://anilist.co/img/icons/android-chrome-512x512.png',
    repoId: 'keiyoushi',
    installedAt: Date.now(),
    enabled: true,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    sources: [
      { id: 'anilist_nsfw', name: 'AniList (18+)', language: 'all', homeUrl: 'https://anilist.co', badge: '18+ Catalog', isNsfw: true }
    ]
  }
];

export function isNsfwAllowed() {
  try {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('kuroneko_show_nsfw') === 'true';
  } catch {
    return false;
  }
}

export function setNsfwAllowed(allowed) {
  try {
    if (typeof window !== 'undefined') {
      localStorage.setItem('kuroneko_show_nsfw', allowed ? 'true' : 'false');
      notifyExtensionUpdate('nsfw_toggled', { allowed });
    }
  } catch {}
}

const memoryStorageFallback = new Map();

// Helper: Safely get/set localStorage with JSON (falls back to in-memory map in non-browser Node/SSR runs)
function getStorageJSON(key, defaultValue) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return memoryStorageFallback.has(key) ? JSON.parse(memoryStorageFallback.get(key)) : defaultValue;
    }
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : defaultValue;
  } catch {
    return defaultValue;
  }
}

function setStorageJSON(key, val) {
  try {
    const serialized = JSON.stringify(val);
    if (typeof window === 'undefined' || !window.localStorage) {
      memoryStorageFallback.set(key, serialized);
      return;
    }
    window.localStorage.setItem(key, serialized);
  } catch (err) {
    console.warn(`Error writing to ${key}:`, err);
  }
}

// Event dispatcher for reactive UI updates
function notifyExtensionUpdate(type, data) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mihon:extension_update', { detail: { type, data } }));
  }
}

/**
 * Get all connected repositories
 */
export function getRepositories() {
  const saved = getStorageJSON(STORAGE_KEYS.REPOSITORIES, null);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    setStorageJSON(STORAGE_KEYS.REPOSITORIES, DEFAULT_REPOSITORIES);
    return DEFAULT_REPOSITORIES;
  }
  return saved;
}

/**
 * Add a new repository by URL
 */
export async function addRepository(repoUrl, customName = '') {
  if (!repoUrl || !repoUrl.trim()) throw new Error('Repository URL is required');
  const cleanUrl = sanitizeSafeUrl(repoUrl.trim(), { allowHttp: true });
  if (!cleanUrl) throw new Error('Repository URL must be a valid https:// or http:// URL');
  const repos = getRepositories();

  if (repos.some(r => r.url.toLowerCase() === cleanUrl.toLowerCase())) {
    throw new Error('This repository URL is already added');
  }

  // Validate and fetch manifest
  let hostFallback = 'Custom Extension Repo';
  try { hostFallback = new URL(cleanUrl).pathname.split('/').filter(Boolean)[0] || hostFallback; } catch {}
  const newRepo = {
    id: `repo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: customName?.trim() || hostFallback,
    url: cleanUrl,
    fallbackUrl: cleanUrl.includes('raw.githubusercontent.com')
      ? cleanUrl.replace('https://raw.githubusercontent.com/', 'https://cdn.jsdelivr.net/gh/').replace('/repo/', '@repo/')
      : null,
    isOfficial: false,
    enabled: true,
    lastSynced: null,
    extensionsCount: 0
  };

  // Test fetch the repo index
  const extensions = await fetchRepositoryIndex(newRepo);
  newRepo.extensionsCount = extensions.length;
  newRepo.lastSynced = Date.now();

  const updated = [...repos, newRepo];
  setStorageJSON(STORAGE_KEYS.REPOSITORIES, updated);
  notifyExtensionUpdate('repo_added', newRepo);
  return newRepo;
}

/**
 * Remove a repository
 */
export function removeRepository(repoId) {
  const repos = getRepositories();
  const updated = repos.filter(r => r.id !== repoId);
  setStorageJSON(STORAGE_KEYS.REPOSITORIES, updated);
  const cacheKey = `${STORAGE_KEYS.CACHE_PREFIX}${repoId}`;
  try {
    localStorage.removeItem(cacheKey);
  } catch {}
  idbKvDelete(cacheKey).catch(() => {});
  notifyExtensionUpdate('repo_removed', { repoId });
  return updated;
}

/**
 * Fetch and parse a repository index (JSON or proxy).
 * Caches normalized extensions in IndexedDB KV (avoiding 5MB localStorage quota exhaustion).
 */
export async function fetchRepositoryIndex(repo) {
  const cacheKey = `${STORAGE_KEYS.CACHE_PREFIX}${repo.id}`;
  const validRepoUrl = sanitizeSafeUrl(repo.url, { allowHttp: true });
  const validFallbackUrl = sanitizeSafeUrl(repo.fallbackUrl, { allowHttp: true });

  const baseUrl = getApiBaseUrl();
  // Try endpoints in order: direct repo.url, fallbackUrl, or backend proxy
  const endpoints = [
    validRepoUrl,
    validFallbackUrl,
    validRepoUrl ? resolveBackendApiUrl(`/api/extensions/repo?url=${encodeURIComponent(validRepoUrl)}`, baseUrl) : null
  ].filter(Boolean);

  let lastError = null;

  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(endpoint, {
        headers: { 'Accept': 'application/json' },
        signal: controller.signal
      });

      if (!res.ok) continue;

      const data = await res.json();
      const rawList = Array.isArray(data) 
        ? data 
        : (data.extensionList?.extensions || data.extensions || []);

      if (Array.isArray(rawList) && rawList.length > 0) {
        const repoBaseUrl = String(endpoint || validRepoUrl || '').replace(/\/[^/]+$/, '');
        const normalized = rawList.map(ext => normalizeExtension(ext, repo.id, repoBaseUrl));
        // Store large catalog in IndexedDB instead of crowding 5MB localStorage
        await idbKvSet(cacheKey, {
          timestamp: Date.now(),
          count: normalized.length,
          extensions: normalized
        });
        try { localStorage.removeItem(cacheKey); } catch {}
        return normalized;
      }
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  // Check IndexedDB cache first, then legacy localStorage fallback
  const idbCached = await idbKvGet(cacheKey);
  if (idbCached && Array.isArray(idbCached.extensions)) {
    return idbCached.extensions;
  }
  const legacyCached = getStorageJSON(cacheKey, null);
  if (legacyCached && Array.isArray(legacyCached.extensions)) {
    return legacyCached.extensions;
  }

  // Fallback to pre-installed catalog if it was the Keiyoushi repo
  if (repo.id === 'keiyoushi') {
    return DEFAULT_PREINSTALLED_EXTENSIONS;
  }

  throw new Error(`Failed to load repository index: ${lastError?.message || 'Network error'}`);
}

function sanitizeHttpUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {}
  return null;
}

/**
 * Normalize diverse extension schemas into unified Mihon Extension model
 */
function normalizeExtension(raw, repoId, repoBaseUrl = '') {
  const pkg = raw.pkg || raw.packageName || `ext.${raw.name?.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  const name = raw.name || 'Unnamed Source';
  const versionName = raw.version || raw.versionName || '1.4.0';
  const versionCode = raw.versionCode || raw.code || raw.version || null;
  const rawApk = raw.resources?.apkUrl || raw.apkUrl || (
    raw.apk
      ? (String(raw.apk).startsWith('http') ? raw.apk : (repoBaseUrl ? `${repoBaseUrl}/apk/${raw.apk}` : null))
      : null
  );
  const apkUrl = sanitizeHttpUrl(rawApk);
  const jarUrl = sanitizeHttpUrl(raw.resources?.jarUrl || raw.jarUrl || null);
  const iconUrl = sanitizeSafeUrl(
    raw.resources?.iconUrl || raw.icon || raw.iconUrl ||
      (repoBaseUrl && raw.pkg
        ? `${repoBaseUrl}/icon/${pkg}.png`
        : `https://cdn.jsdelivr.net/gh/keiyoushi/extensions-source@main/src/${raw.lang || 'all'}/${pkg.split('.').pop()}/res/mipmap-xhdpi/ic_launcher.png`),
    { allowHttp: true, allowSafeImageData: true }
  ) || null;

  // Content rating: preserve NSFW, MIXED, and SAFE
  let contentWarning = 'CONTENT_WARNING_SAFE';
  if (raw.contentWarning === 'CONTENT_WARNING_NSFW' || raw.nsfw === 1 || raw.nsfw === true || raw.isNsfw === true) {
    contentWarning = 'CONTENT_WARNING_NSFW';
  } else if (raw.contentWarning === 'CONTENT_WARNING_MIXED') {
    contentWarning = 'CONTENT_WARNING_MIXED';
  } else if (raw.contentWarning === 'CONTENT_WARNING_SAFE') {
    contentWarning = 'CONTENT_WARNING_SAFE';
  }

  // Normalize every sub-source inside extension
  const rawSources = Array.isArray(raw.sources) && raw.sources.length > 0
    ? raw.sources
    : [{
        id: name.toLowerCase().replace(/[^a-z0-9]/g, ''),
        name,
        language: raw.lang || 'all',
        homeUrl: raw.baseUrl || raw.homeUrl || ''
      }];

  const sources = rawSources.map(s => ({
    ...s,
    id: String(s.id || s.name?.toLowerCase().replace(/[^a-z0-9]/g, '') || name.toLowerCase().replace(/[^a-z0-9]/g, '')),
    name: s.name || name,
    language: s.lang || s.language || raw.lang || 'all',
    homeUrl: sanitizeSafeUrl(s.baseUrl || s.homeUrl || '', { allowHttp: true }) || '',
    isNsfw: contentWarning === 'CONTENT_WARNING_NSFW' || s.nsfw === 1 || s.nsfw === true || s.isNsfw === true
  }));

  if (!raw.contentWarning && raw.nsfw !== 1 && raw.nsfw !== true && raw.isNsfw !== true) {
    const hasNsfwSub = sources.some(s => s.isNsfw);
    const hasSafeSub = sources.some(s => !s.isNsfw);
    if (hasNsfwSub && hasSafeSub) {
      contentWarning = 'CONTENT_WARNING_MIXED';
    } else if (hasNsfwSub) {
      contentWarning = 'CONTENT_WARNING_NSFW';
    }
  }

  return {
    ...raw,
    pkg,
    name,
    versionName,
    versionCode,
    lang: raw.lang || sources[0]?.language || 'all',
    iconUrl,
    apkUrl,
    jarUrl,
    repoId,
    contentWarning,
    isMultiSource: sources.length > 1,
    sources
  };
}

function hydrateExtensionShape(ext) {
  if (!ext) return ext;
  const sources = (Array.isArray(ext.sources) && ext.sources.length > 0
    ? ext.sources
    : [{
        id: (ext.name || ext.pkg || 'source').toLowerCase().replace(/[^a-z0-9]/g, ''),
        name: ext.name || 'Unnamed Source',
        language: ext.lang || 'all',
        homeUrl: ext.baseUrl || ext.homeUrl || ''
      }]
  ).map(s => {
    const cleanHome = sanitizeSafeUrl(s.homeUrl || s.baseUrl || '', { allowHttp: true }) || '';
    const subName = s.name || ext.name || 'Unnamed Source';
    const subId = String(s.id || subName.toLowerCase().replace(/[^a-z0-9]/g, '') || '');
    const explicitSafe = ext.contentWarning === 'CONTENT_WARNING_SAFE' && s.isNsfw !== true && s.nsfw !== 1;
    const isNsfw = explicitSafe
      ? false
      : (typeof s.isNsfw === 'boolean'
          ? s.isNsfw
          : (ext.contentWarning === 'CONTENT_WARNING_NSFW' || s.nsfw === 1 || s.nsfw === true ||
              (ext.contentWarning === 'CONTENT_WARNING_MIXED' && (isNsfwSource(subName) || isNsfwSource(cleanHome)))));
    return {
      ...s,
      id: subId,
      name: subName,
      language: s.language || s.lang || ext.lang || 'all',
      homeUrl: cleanHome,
      isNsfw,
    };
  });

  return {
    ...ext,
    apkUrl: ext.apkUrl || ext.resources?.apkUrl || null,
    jarUrl: ext.jarUrl || ext.resources?.jarUrl || null,
    versionCode: ext.versionCode || ext.code || ext.version || null,
    contentWarning: ext.contentWarning || 'CONTENT_WARNING_SAFE',
    isMultiSource: sources.length > 1,
    sources
  };
}

export function isSubSourceEnabled(pkg, subId, extEnabled = true) {
  if (extEnabled === false) return false;
  const disabledMap = getStorageJSON(STORAGE_KEYS.DISABLED_SUBSOURCES, {});
  const p = String(pkg || '').toLowerCase().trim();
  const s = String(subId || '').toLowerCase().trim();
  if (!s) return true;
  return !disabledMap[`${p}::${s}`] && !disabledMap[s];
}

export function setSubSourceEnabled(pkg, subId, enabled) {
  const disabledMap = getStorageJSON(STORAGE_KEYS.DISABLED_SUBSOURCES, {});
  const p = String(pkg || '').toLowerCase().trim();
  const s = String(subId || '').toLowerCase().trim();
  if (s) {
    if (enabled) {
      delete disabledMap[`${p}::${s}`];
      delete disabledMap[s];
    } else {
      disabledMap[`${p}::${s}`] = true;
    }
    setStorageJSON(STORAGE_KEYS.DISABLED_SUBSOURCES, disabledMap);
  }
  const installed = getInstalledExtensions();
  const targetExt = installed.find(e => e.pkg === pkg);
  if (targetExt) {
    const subCount = Array.isArray(targetExt.sources) ? targetExt.sources.length : 1;
    if (subCount <= 1 || !targetExt.sources?.some(src => String(src.id).toLowerCase() !== s)) {
      return toggleExtensionState(pkg, enabled);
    }
    if (enabled && targetExt.enabled === false) {
      return toggleExtensionState(pkg, true);
    }
  }
  notifyExtensionUpdate('source_toggled', { pkg, subId, enabled });
  return installed;
}

export async function toggleNsfwSourceAccess(sourceItem, nextEnabled) {
  if (!sourceItem) return getInstalledExtensions();
  const pkg = sourceItem.extensionPkg || sourceItem.parentExtension?.pkg || `ext.${sourceItem.id}`;
  const subId = sourceItem.id || sourceItem.name;
  const installed = getInstalledExtensions();
  const exists = installed.some(e => e.pkg === pkg);

  if (!exists && nextEnabled) {
    const extObj = sourceItem.parentExtension || {
      pkg,
      name: sourceItem.extensionName || sourceItem.name || subId,
      versionName: '1.0.0',
      lang: sourceItem.language || 'all',
      iconUrl: sourceItem.iconUrl || null,
      apkUrl: sourceItem.apkUrl || null,
      contentWarning: 'CONTENT_WARNING_NSFW',
      sources: [{
        id: subId,
        name: sourceItem.name || subId,
        language: sourceItem.language || 'all',
        homeUrl: sourceItem.homeUrl || '',
        isNsfw: true,
      }],
    };
    await installExtension(extObj);
  }

  return setSubSourceEnabled(pkg, subId, nextEnabled);
}

/**
 * Flatten every individual sub-source across all enabled/installed extensions
 */
export function flattenExtensionSources(extensions, includeNsfw = true) {
  const list = Array.isArray(extensions) ? extensions : getInstalledExtensions();
  const flattened = [];

  for (const rawExt of list) {
    if (!rawExt || rawExt.enabled === false) continue;
    const ext = hydrateExtensionShape(rawExt);
    const extSources = ext.sources || [];

    for (const src of extSources) {
      const subId = String(src.id || src.name || ext.name || '').trim();
      if (!isSubSourceEnabled(ext.pkg, subId, ext.enabled !== false)) continue;
      const subIsNsfw = Boolean(
        src.isNsfw ||
        ext.contentWarning === 'CONTENT_WARNING_NSFW' ||
        isNsfwSource(src.id) ||
        isNsfwSource(src.name) ||
        isNsfwSource(src.homeUrl)
      );
      if (!includeNsfw && (subIsNsfw || ext.contentWarning === 'CONTENT_WARNING_NSFW')) {
        continue;
      }

      flattened.push({
        ...src,
        id: subId,
        name: src.name || ext.name || 'Unnamed Source',
        language: src.language || ext.lang || 'all',
        homeUrl: src.homeUrl || '',
        extensionPkg: ext.pkg,
        extensionName: ext.name,
        iconUrl: ext.iconUrl,
        apkUrl: sanitizeHttpUrl(ext.apkUrl) || null,
        contentWarning: ext.contentWarning,
        isNsfw: subIsNsfw,
        isPinned: Boolean(ext.isPinned),
        enabled: true,
        totalExtensionSources: extSources.length
      });
    }
  }

  return flattened;
}

/**
 * Get all installed extensions
 */
export function getInstalledExtensions() {
  const saved = getStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, null);
  if (!saved || !Array.isArray(saved) || saved.length === 0) {
    const initial = DEFAULT_PREINSTALLED_EXTENSIONS.map(hydrateExtensionShape);
    setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, initial);
    return initial;
  }
  const uninstalled = getStorageJSON('mihon_uninstalled_pkgs', []);
  let modified = false;
  const filteredSaved = saved.filter(existing => {
    if (!existing) return false;
    const isHijackedManytoon = existing.pkg === 'eu.kanade.tachiyomi.extension.en.manytoon'
      && (existing.sources || []).some(s => String(s?.homeUrl || '').toLowerCase().includes('manytoon.com'));
    if (isHijackedManytoon) {
      modified = true;
      return false;
    }
    return true;
  });
  const currentList = filteredSaved.map(existing => {
    const defMatch = DEFAULT_PREINSTALLED_EXTENSIONS.find(d => d.pkg === existing.pkg);
    if (!defMatch || !Array.isArray(defMatch.sources)) return existing;
    const existingIds = new Set((existing.sources || []).map(s => String(s.id || '').toLowerCase()));
    const missingSubs = defMatch.sources.filter(ds => !existingIds.has(String(ds.id || '').toLowerCase()));
    if (missingSubs.length === 0) return existing;
    modified = true;
    return { ...existing, sources: [...(existing.sources || []), ...missingSubs] };
  });
  DEFAULT_PREINSTALLED_EXTENSIONS.forEach(defExt => {
    if (!currentList.some(e => e.pkg === defExt.pkg) && !uninstalled.includes(defExt.pkg)) {
      currentList.push(defExt);
      modified = true;
    }
  });
  if (modified) {
    setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, currentList);
  }
  return currentList.map(hydrateExtensionShape);
}

/**
 * Check if a specific extension is installed
 */
export function isExtensionInstalled(pkg) {
  const installed = getInstalledExtensions();
  return installed.some(e => e.pkg === pkg);
}

/**
 * Install an extension
 */
export async function installExtension(ext) {
  const installed = getInstalledExtensions();
  if (installed.some(e => e.pkg === ext.pkg)) return installed;

  const itemToInstall = {
    ...ext,
    installedAt: Date.now(),
    enabled: true,
    isPinned: false
  };

  const updated = [...installed, itemToInstall];
  setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, updated);
  
  // Remove from uninstalled history if reinstalling
  const uninstalled = getStorageJSON('mihon_uninstalled_pkgs', []);
  if (uninstalled.includes(ext.pkg)) {
    setStorageJSON('mihon_uninstalled_pkgs', uninstalled.filter(p => p !== ext.pkg));
  }

  notifyExtensionUpdate('extension_installed', itemToInstall);
  return updated;
}

/**
 * Uninstall an extension
 */
export function uninstallExtension(pkg) {
  const installed = getInstalledExtensions();
  const updated = installed.filter(e => e.pkg !== pkg);
  setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, updated);
  const uninstalled = getStorageJSON('mihon_uninstalled_pkgs', []);
  if (!uninstalled.includes(pkg)) {
    setStorageJSON('mihon_uninstalled_pkgs', [...uninstalled, pkg]);
  }
  notifyExtensionUpdate('extension_uninstalled', { pkg });
  return updated;
}

/**
 * Toggle extension enabled / disabled state
 */
export function toggleExtensionState(pkg, enabled) {
  const installed = getInstalledExtensions();
  const updated = installed.map(e => e.pkg === pkg ? { ...e, enabled } : e);
  setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, updated);
  if (enabled) {
    const disabledMap = getStorageJSON(STORAGE_KEYS.DISABLED_SUBSOURCES, {});
    const pPrefix = `${String(pkg || '').toLowerCase().trim()}::`;
    Object.keys(disabledMap).forEach(k => {
      if (k.startsWith(pPrefix)) delete disabledMap[k];
    });
    setStorageJSON(STORAGE_KEYS.DISABLED_SUBSOURCES, disabledMap);
  }
  notifyExtensionUpdate('extension_toggled', { pkg, enabled });
  return updated;
}

/**
 * Toggle source pinning (pinned sources show at top in Mihon style)
 */
export function togglePinExtension(pkg) {
  const installed = getInstalledExtensions();
  const updated = installed.map(e => e.pkg === pkg ? { ...e, isPinned: !e.isPinned } : e);
  setStorageJSON(STORAGE_KEYS.INSTALLED_EXTENSIONS, updated);
  notifyExtensionUpdate('extension_pinned', { pkg });
  return updated;
}

// ----------------- CLIENT-SIDE EXTENSION SCRAPERS & RESOLVERS -----------------

function formatMangaDexItem(item) {
  if (!item) return null;
  const attrs = item.attributes || {};
  const rawTitle = attrs.title?.en 
    || attrs.title?.['ja-ro'] 
    || attrs.title?.['ko-ro'] 
    || Object.values(attrs.title || {})[0] 
    || 'Manga';
  const title = cleanTitle(rawTitle);
  const coverRel = (item.relationships || []).find(r => r.type === 'cover_art');
  const coverUrl = coverRel?.attributes?.fileName
    ? `https://uploads.mangadex.org/covers/${item.id}/${coverRel.attributes.fileName}.512.jpg`
    : `https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/default.jpg`;
  
  const lastCh = attrs.lastChapter;
  const numCh = lastCh && !isNaN(parseFloat(lastCh)) ? Math.floor(parseFloat(lastCh)) : null;

  return {
    id: `md:${item.id}`,
    rawId: item.id,
    title,
    englishTitle: title,
    coverUrl,
    description: decodeHtml(attrs.description?.en || Object.values(attrs.description || {})[0] || ''),
    sourceName: 'MangaDex',
    status: attrs.status ? attrs.status.toUpperCase() : 'ONGOING',
    score: '9.2',
    year: attrs.year || new Date().getFullYear(),
    tags: (attrs.tags || []).map(t => t.attributes?.name?.en).filter(Boolean).slice(0, 4),
    totalChapters: numCh,
    latestChapter: lastCh || (numCh ? String(numCh) : '1')
  };
}

async function fetchAniListNsfwSourceManga(mode = 'popular', query = '') {
  const cleanQ = String(query || '').trim();
  const sortMode = cleanQ ? 'SEARCH_MATCH' : (mode === 'latest' ? 'UPDATED_AT_DESC' : 'POPULARITY_DESC');
  const gqlQuery = cleanQ
    ? `query ($search: String, $sort: [MediaSort], $page: Int) {
        Page(page: $page, perPage: 50) {
          media(search: $search, type: MANGA, isAdult: true, sort: $sort) {
            id
            title { romaji english userPreferred }
            coverImage { extraLarge large medium }
            chapters
            status
            averageScore
            genres
            startDate { year }
          }
        }
      }`
    : `query ($sort: [MediaSort], $page: Int) {
        Page(page: $page, perPage: 50) {
          media(type: MANGA, isAdult: true, sort: $sort) {
            id
            title { romaji english userPreferred }
            coverImage { extraLarge large medium }
            chapters
            status
            averageScore
            genres
            startDate { year }
          }
        }
      }`;

  const mapAniMedia = (m) => {
    const title = cleanTitle(m.title?.english || m.title?.romaji || m.title?.userPreferred || 'Adult Manga');
    const totalCh = m.chapters || 24;
    return {
      id: `anilist:${m.id}`,
      rawId: String(m.id),
      title,
      englishTitle: m.title?.english ? cleanTitle(m.title.english) : title,
      coverUrl: m.coverImage?.extraLarge || m.coverImage?.large || m.coverImage?.medium || getFallbackCover(title),
      sourceName: 'AniList (18+)',
      status: m.status === 'FINISHED' ? 'Completed' : 'Ongoing',
      score: m.averageScore ? (m.averageScore / 10).toFixed(1) : '8.9',
      year: m.startDate?.year ? String(m.startDate.year) : '2024',
      tags: (m.genres && m.genres.length > 0) ? ['18+ Adult', ...m.genres.slice(0, 3)] : ['18+ Adult', 'Ecchi'],
      totalChapters: totalCh,
      latestChapter: String(totalCh),
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true
    };
  };

  try {
    const gqlPayload = JSON.stringify({
      query: gqlQuery,
      variables: cleanQ ? { search: cleanQ, sort: [sortMode], page: 1 } : { sort: [sortMode], page: 1 }
    });
    const hasNative = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);

    if (hasNative) {
      const page = await fetchClientPage('https://graphql.anilist.co', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        contentType: 'application/json',
        body: gqlPayload,
        timeoutMs: 8500,
      });
      if (page.ok && page.text?.trim().startsWith('{')) {
        const json = JSON.parse(page.text);
        return (json?.data?.Page?.media || []).map(mapAniMedia);
      }
      return [];
    }

    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: gqlPayload,
      signal: AbortSignal.timeout(7000)
    });
    if (res.ok) {
      const json = await res.json();
      const mapped = (json?.data?.Page?.media || []).map(mapAniMedia);
      if (mapped.length > 0) return mapped;
    }

    const srv = await fetchBackendSourceCatalog('anilist_nsfw', mode, cleanQ, '', 7000);
    return srv?.items || [];
  } catch (err) {
    console.warn('fetchAniListNsfwSourceManga error:', err);
    try {
      const srv = await fetchBackendSourceCatalog('anilist_nsfw', mode, cleanQ, '', 7000);
      return srv?.items || [];
    } catch {}
    return [];
  }
}

async function fetchMangaDexSourceManga(mode = 'popular', query = '', showNsfw = false, nsfwOnly = false) {
  const ratingParams = nsfwOnly
    ? '&contentRating[]=erotica&contentRating[]=pornographic'
    : showNsfw
      ? '&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic'
      : '&contentRating[]=safe&contentRating[]=suggestive';

  let url;
  if (query && query.trim()) {
    url = `https://api.mangadex.org/manga?title=${encodeURIComponent(query.trim())}&limit=48&order[relevance]=desc&includes[]=cover_art${ratingParams}`;
  } else if (mode === 'latest') {
    url = `https://api.mangadex.org/manga?limit=48&order[latestUploadedChapter]=desc&includes[]=cover_art${ratingParams}`;
  } else {
    url = `https://api.mangadex.org/manga?limit=48&order[followedCount]=desc&includes[]=cover_art${ratingParams}`;
  }

  try {
    let json = null;
    const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);
    if (hasNativeBridge) {
      try {
        const page = await fetchClientPage(url, {
          referer: 'https://mangadex.org/',
          headers: { Accept: 'application/json' },
          timeoutMs: 8000,
        });
        if (page.ok && page.text?.trim().startsWith('{')) {
          json = JSON.parse(page.text);
        }
      } catch {}
    }

    if (!json && !hasNativeBridge) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (res.ok) {
          json = await res.json();
        }
      } catch {}
    }

    if (!json && resolveApiTargetBase(true) !== null) {
      try {
        const srv = await fetchBackendSourceCatalog(nsfwOnly ? 'mangadex_nsfw' : 'mangadex', mode, query, '', 6500);
        if (srv && srv.items.length > 0) return srv.items;
      } catch {}
    }

    const mapped = (json?.data || []).map(item => {
      const formatted = formatMangaDexItem(item);
      if (formatted && (nsfwOnly || item.attributes?.contentRating === 'erotica' || item.attributes?.contentRating === 'pornographic')) {
        formatted.contentWarning = 'CONTENT_WARNING_NSFW';
        formatted.isNsfw = true;
      }
      return formatted;
    }).filter(Boolean);

    if (mapped.length > 0) return mapped;
    return withSourceError([], {
      sourceId: nsfwOnly ? 'mangadex_nsfw' : 'mangadex',
      sourceName: nsfwOnly ? 'MangaDex (18+)' : 'MangaDex',
      sourceUrl: url,
      error: query ? `No matching titles on ${nsfwOnly ? 'MangaDex (18+)' : 'MangaDex'}.` : 'MangaDex returned no results.',
    });
  } catch (err) {
    console.warn('fetchMangaDexSourceManga error:', err);
    return withSourceError([], {
      sourceId: nsfwOnly ? 'mangadex_nsfw' : 'mangadex',
      sourceName: nsfwOnly ? 'MangaDex (18+)' : 'MangaDex',
      sourceUrl: url,
      error: err?.message || 'Could not reach MangaDex.',
    });
  }
}

function parseToonilyListingHtmlClient(html = '', baseHome = 'https://toonily.com') {
  if (!html || typeof html !== 'string') return [];
  const items = [];
  const seenTokens = new Set();

  const pushCard = (rawHref, imgTag, rawTitleCandidate, blockHtml = '') => {
    if (items.length >= 28) return;
    const mangaUrl = resolveExtensionUrl(rawHref, baseHome);
    if (!mangaUrl) return;
    let uHost = '';
    try {
      uHost = new URL(mangaUrl).hostname.toLowerCase();
    } catch {
      return;
    }
    if (uHost !== 'toonily.com' && !uHost.endsWith('.toonily.com')) return;
    if (/\/chapter[-_0-9]/i.test(mangaUrl)) return;
    if (/\/(genre|tag|author|artist|login|register|wp-admin|wp-content|category|user|about|contact)\b/i.test(mangaUrl)) return;

    const refMatch = mangaUrl.match(/\/(webtoon|serie|manga)\/([^/?#]+)/i);
    if (!refMatch) return;
    const section = refMatch[1].toLowerCase();
    const slug = refMatch[2];
    const token = section === 'webtoon' ? slug : `${section}~${slug}`;
    if (!slug || seenTokens.has(token)) return;
    seenTokens.add(token);

    const coverUrl = extractImageFromTag(imgTag, baseHome);
    if (coverUrl && /logo|favicon|avatar|spinner|1x1/i.test(coverUrl)) return;

    const rawText = String(rawTitleCandidate || slug.replace(/[-_]+/g, ' ')).replace(/<[^>]+>/g, ' ').trim();
    const title = cleanTitle(decodeHtml(rawText));
    if (!title || title.length < 2) return;

    const chMatch = blockHtml.match(/class=["'][^"']*(?:chapter|font-meta)[^"']*["'][^>]*>[\s\S]{0,200}?(?:chapter|ch\.?|ep\.?)\s*([0-9]+(?:\.[0-9]+)?)/i)
      || blockHtml.match(/<a[^>]+href=["'][^"']*\/chapter[-_]([0-9]+(?:\.[0-9]+)?)[^"']*["']/i);
    const latestChapter = chMatch?.[1] || null;

    items.push({
      id: `toonily:${token}`,
      rawId: slug,
      title,
      englishTitle: title,
      coverUrl: coverUrl || getFallbackCover(title),
      rawCoverUrl: coverUrl || '',
      sourceName: 'Toonily',
      homeUrl: baseHome,
      mangaUrl,
      status: /completed/i.test(blockHtml) ? 'Completed' : 'Ongoing',
      score: '9.5',
      latestChapter,
      tags: ['18+ Adult', 'Webtoon'],
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
    });
  };

  const cardBlocks = html.split(/<div[^>]+class=["'][^"']*(?:page-item-detail|c-tabs-item__content|manga__item|item-thumb|row\s+c-tabs-item)[^"']*["'][^>]*>/i).slice(1);
  for (const rawBlock of cardBlocks) {
    if (items.length >= 28) break;
    const block = rawBlock.slice(0, 3000);
    const imgTag = block.match(/<img\b[^>]*>/i)?.[0] || '';
    const links = [...block.matchAll(/<a\b[^>]*href=["']([^"']+)["']([^>]*)>([\s\S]{0,400}?)<\/a>/gi)];
    const pref = links.find(l => /\/(?:webtoon|serie|manga)\/[^/]+\/?$/i.test(l[1]))
      || links.find(l => /\/(?:webtoon|serie|manga)\//i.test(l[1]) && !/\/chapter/i.test(l[1]));
    if (!pref) continue;
    const headingMatch = block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
    const titleAttrMatch = pref[2]?.match(/\btitle=["']([^"']+)["']/i);
    const altMatch = imgTag.match(/\balt=["']([^"']+)["']/i);
    pushCard(pref[1], imgTag, headingMatch?.[1] || titleAttrMatch?.[1] || pref[3] || altMatch?.[1], block);
  }

  return items;
}

export async function fetchToonilySourceManga(mode = 'popular', query = '') {
  const q = String(query || '').trim();
  const baseHome = 'https://toonily.com';
  const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);
  const action = q ? 'search' : (mode === 'latest' ? 'latest' : 'popular');
  const targetUrl = q
    ? `${baseHome}/?s=${encodeURIComponent(q)}&post_type=wp-manga`
    : mode === 'latest'
      ? `${baseHome}/webtoons/?m_orderby=latest`
      : `${baseHome}/webtoons/?m_orderby=views`;

  let cloudflareBlocked = false;
  let lastError = '';

  const tryBackendToonily = async () => {
    const baseUrl = resolveApiTargetBase(true);
    if (baseUrl === null) return [];
    const qs = `action=${action}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
    const endpoints = baseUrl
      ? [`${baseUrl}/api/toonily?${qs}`]
      : [`/api/toonily?${qs}`, `/.netlify/functions/toonily?${qs}`];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
        if (!res.ok) continue;
        const payload = await res.json();
        if (payload && Array.isArray(payload.items) && payload.items.length > 0) {
          return payload.items.map(item => ({
            ...item,
            coverUrl: item.rawCoverUrl && !baseUrl ? item.rawCoverUrl : (item.coverUrl && baseUrl && item.coverUrl.startsWith('/api/') ? `${baseUrl}${item.coverUrl}` : item.coverUrl),
          }));
        }
        if (payload?.cloudflareBlocked) cloudflareBlocked = true;
        if (payload?.error) lastError = payload.error;
      } catch {}
    }

    try {
      const srv = await fetchBackendSourceCatalog('toonily', mode, q, `&homeUrl=${encodeURIComponent(baseHome)}`, 6500);
      if (srv && srv.items.length > 0) return srv.items;
      if (srv?.cloudflareBlocked) cloudflareBlocked = true;
      if (srv?.error && !lastError) lastError = srv.error;
    } catch {}
    return null;
  };

  if (!hasNativeBridge) {
    const srvItems = await tryBackendToonily();
    if (srvItems && srvItems.length > 0) return srvItems;
  }

  try {
    const page = await fetchClientPage(targetUrl, {
      referer: `${baseHome}/`,
      headers: { Cookie: 'toonily-mature=1' },
      timeoutMs: 7000,
    });
    if (page.ok && page.html) {
      const parsed = parseToonilyListingHtmlClient(page.html, baseHome);
      if (parsed.length > 0) return parsed;
    } else {
      if (page.cloudflareBlocked) cloudflareBlocked = true;
      if (page.error) lastError = page.error;
    }
  } catch (err) {
    console.warn('fetchToonilySourceManga client error:', err);
    lastError = err?.message || lastError;
  }

  if (hasNativeBridge) {
    const srvItems = await tryBackendToonily();
    if (srvItems && srvItems.length > 0) return srvItems;
  }

  return withSourceError([], {
    sourceId: 'toonily',
    sourceName: 'Toonily',
    sourceUrl: targetUrl,
    cloudflareBlocked,
    error: lastError || (cloudflareBlocked
      ? 'Toonily requested Cloudflare verification. Open Toonily in WebView to pass check, then retry.'
      : 'No results returned from Toonily.'),
  });
}

export async function fetchManga18fxSourceManga(mode = 'popular', query = '') {
  const q = String(query || '').trim();
  const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);
  const { primary, page2, referer } = getNsfwSourceUrls('manga18fx', 'https://manga18fx.com', mode, q);
  const targetUrl = primary[0] || 'https://manga18fx.com/hot-manga';

  let cloudflareBlocked = false;
  let lastError = '';

  const runClientFetch = async () => {
    for (const url of primary) {
      try {
        const page = await fetchClientPage(url, { referer: referer || 'https://manga18fx.com/', timeoutMs: 6500 });
        if (page.ok && page.html) {
          const items = parseNsfwListingHtml(page.html, 'https://manga18fx.com', { name: 'Manga18fx' }, { limit: 40 });
          if (items.length > 0) {
            if (items.length < 28 && page2[0]) {
              try {
                const p2 = await fetchClientPage(page2[0], { referer: url, timeoutMs: 5000 });
                if (p2.ok && p2.html) {
                  const seen = new Set(items.map(it => it.id));
                  for (const extra of parseNsfwListingHtml(p2.html, 'https://manga18fx.com', { name: 'Manga18fx' }, { limit: 24 })) {
                    if (items.length >= 40) break;
                    if (!seen.has(extra.id)) { seen.add(extra.id); items.push(extra); }
                  }
                }
              } catch {}
            }
            return items;
          }
        } else {
          if (page.cloudflareBlocked) cloudflareBlocked = true;
          if (page.error) lastError = page.error;
        }
      } catch (err) {
        lastError = err?.message || lastError;
      }
    }
    return null;
  };

  if (!hasNativeBridge) {
    try {
      const srv = await fetchBackendSourceCatalog('manga18fx', mode, q, '', 5500);
      if (srv && srv.items.length > 0) return srv.items;
      if (srv?.cloudflareBlocked) cloudflareBlocked = true;
      if (srv?.error) lastError = srv.error;
    } catch {}
  }

  const clientItems = await runClientFetch();
  if (clientItems && clientItems.length > 0) return clientItems;

  if (hasNativeBridge) {
    try {
      const srv = await fetchBackendSourceCatalog('manga18fx', mode, q, '', 5500);
      if (srv && srv.items.length > 0) return srv.items;
      if (srv?.cloudflareBlocked) cloudflareBlocked = true;
      if (srv?.error && !lastError) lastError = srv.error;
    } catch {}
  }

  return withSourceError([], {
    sourceId: 'manga18fx',
    sourceName: 'Manga18fx',
    sourceUrl: targetUrl,
    cloudflareBlocked,
    error: lastError || (cloudflareBlocked ? 'Manga18fx requested Cloudflare verification. Open in WebView to verify.' : 'No results returned from Manga18fx.'),
  });
}

async function fetchMangaKatanaSourceManga(mode = 'popular', query = '') {
  let targetUrl;
  if (query && query.trim()) {
    targetUrl = `https://mangakatana.com/?search=${encodeURIComponent(query.trim())}&search_by=book_name`;
  } else if (mode === 'latest') {
    targetUrl = 'https://mangakatana.com/latest';
  } else {
    targetUrl = 'https://mangakatana.com/manga';
  }

  try {
    const html = await fetchClientHtml(targetUrl, 6000);
    if (html) {
      const items = [];
      const itemRegex = /<div class="item"[^>]*>[\s\S]*?<div class="cover"[^>]*>\s*<a href="https:\/\/mangakatana\.com\/manga\/([^"]+)"[^>]*>\s*<img[^>]+(?:data-src|src)="([^"]+)"[^>]*alt="([^"]*)"[\s\S]*?<h3 class="title">\s*<a[^>]*>([\s\S]*?)<\/a>[\s\S]*?<\/div>/gi;
      for (const m of html.matchAll(itemRegex)) {
        const slug = m[1];
        const cover = m[2];
        const rawTitle = m[4] || m[3] || slug;
        const title = cleanTitle(decodeHtml(rawTitle));
        items.push({
          id: `kat:${slug}`,
          title,
          englishTitle: title,
          coverUrl: cover,
          sourceName: 'MangaKatana',
          status: 'Ongoing',
          score: '9.4',
          tags: ['Manga']
        });
      }
      if (items.length > 0) return items;
    }
  } catch (err) {
    console.warn('fetchMangaKatanaSourceManga error:', err);
  }

  return getFallbackSourceManga('mangakatana', query, mode);
}

async function fetchWeebCentralSourceManga(mode = 'popular', query = '') {
  let targetUrl;
  if (query && query.trim()) {
    targetUrl = `https://weebcentral.com/search/data?text=${encodeURIComponent(query.trim())}`;
  } else if (mode === 'latest') {
    targetUrl = 'https://weebcentral.com/search/data?sort=Latest%20Updates&order=Desc';
  } else {
    targetUrl = 'https://weebcentral.com/search/data?sort=Popularity&order=Desc';
  }

  try {
    const html = await fetchClientHtml(targetUrl, 6000);
    if (html) {
      const items = [];
      const articles = html.split(/<article\b[^>]*class="[^"]*bg-base-300[^"]*"|<article\b/i).slice(1);
      for (const art of articles) {
        const idMatch = art.match(/\/series\/([0-9A-Z]{26})(?:\/([^"/?#\s]+))?/i);
        if (!idMatch) continue;
        const seriesId = idMatch[1];
        let slugTitle = '';
        try {
          slugTitle = idMatch[2] ? decodeURIComponent(idMatch[2]).replace(/[-_]/g, ' ') : '';
        } catch {
          slugTitle = idMatch[2] ? idMatch[2].replace(/[-_]/g, ' ') : '';
        }

        const titleMatch = art.match(/alt="([^"]+)\s+cover"/i) 
          || art.match(/truncate[^>]*>([^<]+)<\/div>/i)
          || art.match(/<a[^>]+href="[^"]*series\/[0-9A-Z]{26}[^"]*"[^>]*>([^<]+)<\/a>/i);
        const title = cleanTitle(decodeHtml(titleMatch ? titleMatch[1].trim() : (slugTitle || seriesId)));

        const imgMatch = art.match(/<img[^>]+src="([^"]+)"/i) 
          || art.match(/srcset="([^"\s]+)/i);
        const cover = imgMatch ? imgMatch[1] : `https://temp.compsci88.com/cover/fallback/${seriesId}.jpg`;

        items.push({
          id: `wc:${seriesId}`,
          title,
          englishTitle: title,
          coverUrl: cover,
          sourceName: 'WeebCentral',
          status: 'Ongoing',
          score: '9.5',
          tags: ['Manhwa']
        });
      }
      if (items.length > 0) return items;
    }
  } catch (err) {
    console.warn('fetchWeebCentralSourceManga error:', err);
  }

  return getFallbackSourceManga('weebcentral', query, mode);
}

export function isNsfwSource(sourceIdOrName) {
  if (!sourceIdOrName) return false;
  if (typeof sourceIdOrName === 'object') {
    if (
      sourceIdOrName.nsfw === true ||
      sourceIdOrName.isNsfw === true ||
      sourceIdOrName.contentWarning === 'CONTENT_WARNING_NSFW'
    ) {
      return true;
    }
    const parts = [sourceIdOrName.id, sourceIdOrName.name, sourceIdOrName.homeUrl, sourceIdOrName.baseUrl]
      .filter(Boolean)
      .join(' ');
    return isNsfwSource(parts);
  }
  const s = String(sourceIdOrName).toLowerCase();
  return /\b(?:manga18\w*|manhwa18\w*|18fx|nsfw|doujin(?:shi)?|hentai\w*|erocool|asmhentai|hentaifox|imhentai|hentairead|hiperdex|toonily|manytoon|allporncomic|e-?hentai|nhentai\w*|adult|erotica|porn\w*|smut)\b|(?:^|[^0-9])18\+/i.test(s);
}

function makeExtMangaId(homeUrl, mangaUrl) {
  return `ext:${toBase64Url(homeUrl)}:${toBase64Url(mangaUrl)}`;
}

function resolveExtensionUrl(rawUrl, baseHome) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:') || trimmed.startsWith('data:')) {
    return '';
  }
  try {
    return new URL(trimmed, baseHome).toString();
  } catch {
    return '';
  }
}

function extractImageFromTag(tagHtml, baseHome) {
  if (!tagHtml) return '';
  const attrMatch = tagHtml.match(/\b(?:data-src|data-lazy-src|data-original|data-cfsrc|src)=["']([^"']+)["']/i)
    || tagHtml.match(/\bsrcset=["']([^"'\s,]+)/i);
  if (!attrMatch) return '';
  const resolved = resolveExtensionUrl(attrMatch[1], baseHome);
  if (!resolved) return '';
  const lower = resolved.toLowerCase();
  if (
    lower.includes('logo') ||
    lower.includes('favicon') ||
    lower.includes('avatar') ||
    lower.includes('spinner') ||
    lower.includes('loading') ||
    lower.includes('placeholder') ||
    lower.includes('1x1')
  ) {
    return '';
  }
  return resolved;
}

function adaptMangaToSource(manga, sourceId, sourceMeta = null) {
  const sId = String(sourceId || sourceMeta?.id || '').toLowerCase().trim();
  let srcName = sourceMeta?.name || 'Manga Source';
  if (!sourceMeta?.name) {
    if (sId.includes('katana') || sId === 'kat') srcName = 'MangaKatana';
    else if (sId.includes('weeb') || sId === 'wc') srcName = 'WeebCentral';
    else if (sId.includes('dex') || sId === 'md') srcName = 'MangaDex';
    else if (sId.includes('asura')) srcName = 'Asura Scans';
    else if (sId.includes('flame')) srcName = 'Flame Comics';
    else if (sId.includes('thunder')) srcName = 'Thunder Scans';
    else if (sId.includes('webtoon')) srcName = 'Webtoons';
    else if (sId.includes('mangapill')) srcName = 'MangaPill';
    else if (isNsfwSource(sId) || sId.includes('doujin')) srcName = String(sourceId).toUpperCase();
    else if (sourceId) srcName = String(sourceId).charAt(0).toUpperCase() + String(sourceId).slice(1);
  }

  const explicitSafe = sourceMeta?.contentWarning === 'CONTENT_WARNING_SAFE' && sourceMeta?.isNsfw !== true && !manga.isNsfw;
  const isNsfw = explicitSafe ? false : Boolean(
    sourceMeta?.isNsfw ||
    sourceMeta?.contentWarning === 'CONTENT_WARNING_NSFW' ||
    isNsfwSource(sId) ||
    manga.isNsfw
  );

  return {
    ...manga,
    id: manga.id.includes(':') ? manga.id : `${sId || 'ext'}:${manga.id}`,
    sourceName: srcName,
    ...(isNsfw ? { contentWarning: 'CONTENT_WARNING_NSFW', isNsfw: true } : {})
  };
}

async function getFallbackSourceManga(sourceId, query = '', mode = 'popular', sourceMeta = null) {
  const sId = String(sourceId || sourceMeta?.id || '').toLowerCase().trim();
  const q = String(query || '').toLowerCase().trim();
  const metaNsfw = Boolean(
    sourceMeta?.isNsfw ||
    sourceMeta?.contentWarning === 'CONTENT_WARNING_NSFW' ||
    isNsfwSource(sId) ||
    isNsfwSource(sourceMeta?.name) ||
    isNsfwSource(sourceMeta?.homeUrl)
  );
  const isNsfw = metaNsfw || isNsfwAllowed();

  if (q) {
    if (metaNsfw) {
      return withSourceError([], {
        sourceId: sId,
        sourceName: sourceMeta?.name || sId || '18+ Source',
        sourceUrl: sourceMeta?.homeUrl || '',
        error: 'No results returned from this 18+ source.',
      });
    }

    // 1. Search local verified SFW catalog only for known built-in SFW sources without explicit custom failure
    const localMatches = FALLBACK_MANGA_CATALOG.filter(m => {
      const t = (m.title || '').toLowerCase();
      const eng = (m.englishTitle || '').toLowerCase();
      const aliases = (m.aliases || []).map(a => String(a).toLowerCase());
      return t.includes(q) || eng.includes(q) || aliases.some(a => a.includes(q));
    }).map(m => adaptMangaToSource(m, sId, sourceMeta));

    if (localMatches.length > 0) {
      return localMatches;
    }

    // 2. Query MangaDex only for MangaDex itself
    try {
      if (sId.includes('dex') || sId === 'md') {
        const mdMatches = await fetchMangaDexSourceManga('search', q, isNsfw, false);
        if (mdMatches.length > 0) return mdMatches;
      }
    } catch {}

    return [];
  }

  // Browse Popular / Latest without query
  if (metaNsfw) {
    return withSourceError([], {
      sourceId: sId,
      sourceName: sourceMeta?.name || sId || '18+ Source',
      sourceUrl: sourceMeta?.homeUrl || '',
      error: 'This 18+ source could not be loaded right now.',
    });
  }

  if (sId.includes('asura') || sId.includes('flame') || sId.includes('thunder')) {
    return FALLBACK_MANGA_CATALOG.filter(m => {
      const tags = (m.tags || []).map(t => t.toLowerCase());
      return tags.includes('manhwa') || tags.includes('action') || (m.aliases || []).some(a => a.includes(sId));
    }).map(m => adaptMangaToSource(m, sId, sourceMeta));
  }

  if (sId.includes('webtoon')) {
    return FALLBACK_MANGA_CATALOG.filter(m => {
      const tags = (m.tags || []).map(t => t.toLowerCase());
      return tags.includes('manhwa') || (m.author && m.author.includes('Park'));
    }).map(m => adaptMangaToSource(m, sId, sourceMeta));
  }

  if (sId.includes('mangapill')) {
    return FALLBACK_MANGA_CATALOG.filter(m => {
      const tags = (m.tags || []).map(t => t.toLowerCase());
      return !tags.includes('manhwa');
    }).map(m => adaptMangaToSource(m, sId, sourceMeta));
  }

  return FALLBACK_MANGA_CATALOG.map(m => adaptMangaToSource(m, sId, sourceMeta));
}

/**
 * NHentai API & HTML client scraper
 */
export async function fetchNHentaiSourceManga(mode = 'popular', query = '', sourceMeta = null) {
  const q = String(query || '').trim();
  const baseHome = 'https://nhentai.net';
  const apiUrl = q
    ? `${baseHome}/api/galleries/search?query=${encodeURIComponent(q)}&sort=popular`
    : (mode === 'latest'
        ? `${baseHome}/api/galleries/all`
        : `${baseHome}/api/galleries/search?query=english&sort=popular`);

  const extMap = { j: 'jpg', p: 'png', g: 'gif', w: 'webp' };
  const mapGallery = (g) => {
    if (!g || !g.id) return null;
    const rawTitle = g.title?.english || g.title?.pretty || g.title?.japanese || `Gallery #${g.id}`;
    const title = cleanTitle(decodeHtml(rawTitle));
    const coverExt = extMap[g.images?.cover?.t] || 'jpg';
    const coverUrl = g.media_id
      ? `https://t.nhentai.net/galleries/${g.media_id}/cover.${coverExt}`
      : getFallbackCover(title);
    const galleryUrl = `${baseHome}/g/${g.id}/`;
    const tags = Array.isArray(g.tags)
      ? g.tags.filter(t => t.type === 'tag' || t.type === 'parody').map(t => t.name).slice(0, 4)
      : [];

    return {
      id: makeExtMangaId(baseHome, galleryUrl),
      rawId: String(g.id),
      title,
      englishTitle: cleanTitle(decodeHtml(g.title?.pretty || g.title?.english || title)),
      coverUrl,
      sourceName: sourceMeta?.name || 'NHentai',
      status: 'Completed',
      score: '9.5',
      tags: tags.length > 0 ? tags : ['18+ Adult', 'Doujinshi'],
      totalChapters: 1,
      latestChapter: `${g.num_pages || 1} Pages`,
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      homeUrl: baseHome,
      mangaUrl: galleryUrl
    };
  };

  const htmlUrl = q ? `${baseHome}/search/?q=${encodeURIComponent(q)}` : `${baseHome}/`;
  const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);
  let cloudflareBlocked = false;
  let lastError = '';

  const runClientFetch = async () => {
    let json = null;
    if (!hasNativeBridge) {
      try {
        const res = await fetch(apiUrl, { signal: AbortSignal.timeout(5500) });
        if (res.ok) json = await res.json();
        else if (res.status === 403 || res.status === 503) cloudflareBlocked = true;
      } catch {}
    }

    if (!json) {
      const apiPage = await fetchClientPage(apiUrl, { referer: baseHome, timeoutMs: 6000 });
      if (apiPage.ok && apiPage.text.trim().startsWith('{')) {
        try {
          json = JSON.parse(apiPage.text);
        } catch {}
      } else {
        if (apiPage.cloudflareBlocked) cloudflareBlocked = true;
        if (apiPage.error) lastError = apiPage.error;
      }
    }

    if (json && Array.isArray(json.result) && json.result.length > 0) {
      return json.result.slice(0, 24).map(mapGallery).filter(Boolean);
    }

    const htmlPage = await fetchClientPage(htmlUrl, { referer: baseHome, timeoutMs: 6000 });
    if (htmlPage.ok && htmlPage.html) {
      const items = parseNsfwListingHtml(htmlPage.html, baseHome, { name: sourceMeta?.name || 'NHentai' }, { limit: 36 });
      if (items.length > 0) return items;
    } else {
      if (htmlPage.cloudflareBlocked) cloudflareBlocked = true;
      if (htmlPage.error) lastError = htmlPage.error;
    }

    // Fallback to accessible NHentai mirrors when nhentai.net is Cloudflare-blocked
    for (const mirrorHome of ['https://nhentai.to', 'https://nhentai.xxx']) {
      const { primary, referer } = getNsfwSourceUrls('nhentai', mirrorHome, mode, q);
      for (const mUrl of primary) {
        try {
          const mPage = await fetchClientPage(mUrl, { referer, timeoutMs: 6000 });
          if (mPage.ok && mPage.html) {
            const parsed = parseNsfwListingHtml(mPage.html, mirrorHome, { name: sourceMeta?.name || 'NHentai' }, { limit: 36 });
            if (parsed.length > 0) return parsed;
          }
        } catch {}
      }
    }
    return null;
  };

  try {
    if (!hasNativeBridge) {
      const srv = await fetchBackendSourceCatalog('nhentai', mode, q, '', 6000);
      if (srv && srv.items.length > 0) return srv.items;
      if (srv?.cloudflareBlocked) cloudflareBlocked = true;
      if (srv?.error) lastError = srv.error;
    }

    const directItems = await runClientFetch();
    if (directItems && directItems.length > 0) return directItems;

    if (hasNativeBridge) {
      const srv = await fetchBackendSourceCatalog('nhentai', mode, q, '', 6000);
      if (srv && srv.items.length > 0) return srv.items;
      if (srv?.cloudflareBlocked) cloudflareBlocked = true;
      if (srv?.error && !lastError) lastError = srv.error;
    }
  } catch (err) {
    console.warn('fetchNHentaiSourceManga error:', err);
    lastError = err?.message || lastError;
  }

  return withSourceError([], {
    sourceId: 'nhentai',
    sourceName: sourceMeta?.name || 'NHentai',
    sourceUrl: htmlUrl,
    cloudflareBlocked,
    error: lastError || (cloudflareBlocked ? 'NHentai requested Cloudflare verification. Open in WebView to verify.' : 'NHentai did not return galleries.'),
  });
}

function extractGenericCatalogItems(html, baseHome, sourceMeta) {
  if (!html || typeof html !== 'string') return [];

  let baseHost = '';
  try {
    baseHost = new URL(baseHome).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return [];
  }

  const isNsfw = Boolean(
    sourceMeta?.isNsfw ||
    sourceMeta?.contentWarning === 'CONTENT_WARNING_NSFW' ||
    isNsfwSource(sourceMeta?.id || sourceMeta?.name || baseHome)
  );
  const sourceName = sourceMeta?.name || baseHost;

  const isInvalidNavUrl = (urlStr) => {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      if (!host.endsWith(baseHost)) return true;
      const p = u.pathname.toLowerCase();
      if (!p || p === '/') return true;
      if (
        /\/(genre|genres|tag|tags|author|authors|artist|artists|login|register|signup|wp-admin|wp-login|wp-content|wp-json|privacy|dmca|contact|terms|about|faq|user|account|bookmarks|history|discord|donate|shop|cart|category|feed|rss|page\/\d+\/?$)/i.test(p)
      ) {
        return true;
      }
      if (/\.(css|js|png|jpe?g|webp|gif|svg|ico|xml|json)$/i.test(p)) return true;
      return false;
    } catch {
      return true;
    }
  };

  const isBadTitle = (t) => {
    const lower = String(t || '').trim().toLowerCase();
    return lower.length < 2 || /^(home|login|register|sign in|read more|next|prev|previous|menu|search|logo|discord|bookmarks?)$/i.test(lower);
  };

  const items = [];
  const seenUrls = new Set();

  const pushCandidate = (href, imgTag, rawTitleCandidate) => {
    if (items.length >= 24) return;
    const mangaUrl = resolveExtensionUrl(href, baseHome);
    if (!mangaUrl || isInvalidNavUrl(mangaUrl)) return;
    if (/\/chapter[-_]?\d+/i.test(mangaUrl) && !/\/manga\/[^/]+\/?$/i.test(mangaUrl)) return;

    const canonical = mangaUrl.replace(/\/+$/, '');
    if (seenUrls.has(canonical)) return;

    const coverUrl = extractImageFromTag(imgTag, baseHome);
    if (!coverUrl) return;

    const slugTitle = canonical.split('/').pop()?.replace(/[-_]+/g, ' ') || '';
    const altMatch = imgTag.match(/\balt=["']([^"']+)["']/i);
    const chosenTitle = [rawTitleCandidate, altMatch?.[1], slugTitle].find(t => t && !isBadTitle(t));
    if (!chosenTitle) return;

    const title = cleanTitle(decodeHtml(String(chosenTitle).replace(/<[^>]+>/g, ' ').trim()));
    if (isBadTitle(title)) return;

    seenUrls.add(canonical);
    items.push({
      id: makeExtMangaId(baseHome, mangaUrl),
      title,
      englishTitle: title,
      coverUrl,
      sourceName,
      status: 'Ongoing',
      score: '9.0',
      tags: isNsfw ? ['18+ Adult', sourceName] : ['Manga', sourceName],
      homeUrl: baseHome,
      mangaUrl,
      ...(isNsfw ? { contentWarning: 'CONTENT_WARNING_NSFW', isNsfw: true } : { contentWarning: 'CONTENT_WARNING_SAFE', isNsfw: false })
    });
  };

  // Pass 1: Split common Madara / MangaStream / gallery card containers
  const cardBlocks = html.split(/<div[^>]+class=["'][^"']*(?:page-item-detail|c-tabs-item__content|bsx|utao|manga-item|book-item|itemupdate|gallery|series-card|item\b)[^"']*["'][^>]*>|<article\b[^>]*>/i).slice(1);
  for (const rawBlock of cardBlocks) {
    if (items.length >= 24) break;
    const block = rawBlock.slice(0, 2600);
    const imgTag = block.match(/<img\b[^>]*>/i)?.[0] || '';
    if (!imgTag) continue;

    const links = [...block.matchAll(/<a\b[^>]*href=["']([^"']+)["']([^>]*)>([\s\S]{0,400}?)<\/a>/gi)];
    const preferredLink = links.find(l => /\/(?:manga|series|comic|webtoon|manhwa|doujin|book|title|g)\//i.test(l[1]))
      || links.find(l => !/\/chapter/i.test(l[1]) && !isInvalidNavUrl(resolveExtensionUrl(l[1], baseHome)))
      || links[0];
    if (!preferredLink) continue;

    const headingMatch = block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
    const titleAttrMatch = preferredLink[2]?.match(/\btitle=["']([^"']+)["']/i);
    const rawTitleCandidate = headingMatch?.[1] || titleAttrMatch?.[1] || preferredLink[3]?.replace(/<[^>]+>/g, ' ').trim();

    pushCandidate(preferredLink[1], imgTag, rawTitleCandidate);
  }

  // Pass 2: Generic <a href="..."><img ...></a> scan fallback
  if (items.length < 3) {
    const anchorImgRegex = /<a\b([^>]*href=["']([^"']+)["'][^>]*)>([\s\S]{0,1200}?<img\b[^>]*>[\s\S]{0,400}?)<\/a>/gi;
    for (const m of html.matchAll(anchorImgRegex)) {
      if (items.length >= 24) break;
      const attrs = m[1] || '';
      const href = m[2] || '';
      const inner = m[3] || '';
      const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] || '';
      const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
      const innerText = inner.replace(/<[^>]+>/g, ' ').trim();
      pushCandidate(href, imgTag, titleAttrMatch?.[1] || innerText);
    }
  }

  return items;
}

/**
 * Generic HTML catalog scraper for any Keiyoushi / Mihon extension homeUrl
 */
export async function fetchGenericExtensionManga(sourceMeta, mode = 'popular', query = '') {
  const rawHome = String(sourceMeta?.homeUrl || sourceMeta?.baseUrl || '').trim();
  const sourceId = String(sourceMeta?.id || sourceMeta?.name || 'extension').trim();
  const sourceName = sourceMeta?.name || sourceId;
  const q = String(query || '').trim();

  if (!rawHome || !/^https?:\/\//i.test(rawHome)) {
    return withSourceError([], {
      sourceId,
      sourceName,
      sourceUrl: rawHome,
      error: 'This source has no valid home URL configured.',
    });
  }

  const baseHome = rawHome.replace(/\/+$/, '');
  const isNsfw = Boolean(
    sourceMeta?.isNsfw ||
    sourceMeta?.contentWarning === 'CONTENT_WARNING_NSFW' ||
    isNsfwSource(sourceId) ||
    isNsfwSource(sourceName) ||
    isNsfwSource(baseHome)
  );
  const { primary: candidateUrls, page2: page2Urls, referer } = getNsfwSourceUrls(sourceId, baseHome, mode, q);

  let cloudflareBlocked = false;
  let lastError = '';
  let lastUrl = candidateUrls[0] || baseHome;
  let cfHits = 0;

  for (const targetUrl of candidateUrls.slice(0, q ? 2 : 3)) {
    lastUrl = targetUrl;
    try {
      const page = await fetchClientPage(targetUrl, { referer: referer || baseHome, timeoutMs: 4500 });
      if (page.finalUrl && !isSameSiteDomain(targetUrl, page.finalUrl)) {
        try {
          lastError = `${sourceName} redirected to an external site (${new URL(page.finalUrl).hostname})`;
        } catch {
          lastError = `${sourceName} redirected to an external site`;
        }
        continue;
      }
      if (page.ok && page.html) {
        const items = isNsfw
          ? parseNsfwListingHtml(page.html, baseHome, sourceMeta, { limit: 40, mode })
          : extractGenericCatalogItems(page.html, baseHome, sourceMeta);
        if (items.length > 0) {
          if (isNsfw && items.length < 16 && page2Urls[0]) {
            try {
              const p2 = await fetchClientPage(page2Urls[0], { referer: targetUrl, timeoutMs: 5000 });
              if (p2.ok && p2.html && (!p2.finalUrl || isSameSiteDomain(page2Urls[0], p2.finalUrl))) {
                const seen = new Set(items.map(it => it.id));
                for (const extra of parseNsfwListingHtml(p2.html, baseHome, sourceMeta, { limit: 24, mode })) {
                  if (items.length >= 40) break;
                  if (!seen.has(extra.id)) { seen.add(extra.id); items.push(extra); }
                }
              }
            } catch {}
          }
          return items;
        }
      } else {
        if (page.cloudflareBlocked) {
          cloudflareBlocked = true;
          cfHits += 1;
        }
        if (page.error) lastError = page.error;
        if (cfHits >= 1) break;
      }
    } catch {}
  }

  // Strict Mihon behavior: NEVER silently swap in MangaDex or FALLBACK_MANGA_CATALOG on external source failure
  return withSourceError([], {
    sourceId,
    sourceName,
    sourceUrl: cloudflareBlocked ? lastUrl : baseHome,
    cloudflareBlocked,
    error: lastError || (cloudflareBlocked
      ? `${sourceName} requested Cloudflare verification. Open in WebView to pass check, then retry.`
      : `Could not find matching titles from ${sourceName}.`),
  });
}

async function fetchSourceCatalog(sourceId, mode = 'popular', query = '', sourceMeta = null) {
  const id = String(sourceId || sourceMeta?.id || '').toLowerCase().trim();
  const metaName = String(sourceMeta?.name || '').toLowerCase();
  const metaHome = String(sourceMeta?.homeUrl || sourceMeta?.baseUrl || '').toLowerCase();
  const q = String(query || '').trim();

  const metaHomeUrl = sanitizeSafeUrl(String(sourceMeta?.homeUrl || sourceMeta?.baseUrl || '').trim(), { allowHttp: true }) || '';
  const metaHomeHost = (() => { try { return metaHomeUrl ? new URL(metaHomeUrl).hostname.replace(/^www\./, '').toLowerCase() : ''; } catch { return ''; } })();
  const homeParam = metaHomeUrl ? `&homeUrl=${encodeURIComponent(metaHomeUrl)}` : '';
  const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.fetchNetworkAsync || window.AndroidBridge?.fetchNetwork);

  // 1. NHentai API / HTML client handler (strict host/id matching so unrelated "*hentai" sites aren't hijacked)
  if ((id === 'nhentai' || id.includes('nhentai') || metaHomeHost === 'nhentai.net' || metaHomeHost === 'nhentai.to' || metaHomeHost === 'nhentai.xxx') &&
      !id.includes('asm') && !id.includes('imhentai') && !metaHomeHost.includes('asmhentai') && !metaHomeHost.includes('imhentai')) {
    return await fetchNHentaiSourceManga(mode, q, sourceMeta);
  }

  // 1b. AniList 18+ Adult Catalog handler
  if (id === 'anilist_nsfw' || metaName === 'anilist (18+)') {
    return await fetchAniListNsfwSourceManga(mode, q);
  }

  // 2. MangaDex (18+), Toonily & Manga18fx
  if (id === 'mangadex_nsfw' || id === 'mangadex-nsfw' || metaName === 'mangadex (18+)') {
    return await fetchMangaDexSourceManga(mode, q, true, true);
  }
  if (id === 'toonily' || metaHomeHost === 'toonily.com' || metaHomeHost.endsWith('.toonily.com')) {
    return await fetchToonilySourceManga(mode, q);
  }
  if (id === 'manga18fx' || metaHomeHost.includes('manga18fx.com')) {
    return await fetchManga18fxSourceManga(mode, q);
  }

  const matchedServerId =
    (id === 'kat' || id === 'mangakatana' || metaHomeHost.includes('mangakatana.')) ? 'kat' :
    (id === 'wc' || id === 'weebcentral' || metaHomeHost.includes('weebcentral.')) ? 'wc' :
    (id === 'md' || id === 'mangadex' || metaHomeHost.includes('mangadex.')) ? 'md' :
    (id === 'asura' || id.includes('asura') || metaHomeHost.includes('asura')) ? 'asura' :
    (id === 'flame' || id.includes('flame') || metaHomeHost.includes('flamecomics')) ? 'flame' :
    (id === 'thunder' || id.includes('thunder') || metaHomeHost.includes('thunderscans')) ? 'thunder' :
    (id === 'mk' || id === 'kakalot' || id === 'mangakakalot' || metaHomeHost.includes('kakamanga') || metaHomeHost.includes('mangagoku') || metaHomeHost.includes('mangakakalot') || metaHomeHost.includes('manganato')) ? 'mk' :
    (id === 'webtoon' || id === 'webtoons' || metaHomeHost === 'webtoons.com' || metaHomeHost.endsWith('.webtoons.com')) ? 'webtoon' :
    null;

  const isSpaOrServerPreferred = ['asura', 'flame', 'thunder', 'mk', 'webtoon'].includes(matchedServerId || '');
  if (matchedServerId && (!hasNativeBridge || isSpaOrServerPreferred)) {
    try {
      const srv = await fetchBackendSourceCatalog(matchedServerId, mode, q, homeParam, 5500);
      if (srv && srv.items.length > 0) return srv.items;
    } catch {}
  }

  if (matchedServerId === 'md') {
    const mdRes = await fetchMangaDexSourceManga(mode, q, Boolean(sourceMeta?.isNsfw || isNsfwAllowed()));
    if (mdRes.length > 0 || !hasNativeBridge) return mdRes;
  }
  if (matchedServerId === 'kat') {
    const katRes = await fetchMangaKatanaSourceManga(mode, q);
    if (katRes.length > 0) return katRes;
    if (hasNativeBridge) {
      try {
        const srv = await fetchBackendSourceCatalog('kat', mode, q, homeParam, 5500);
        if (srv && srv.items.length > 0) return srv.items;
      } catch {}
    }
    return katRes;
  }
  if (matchedServerId === 'wc') {
    const wcRes = await fetchWeebCentralSourceManga(mode, q);
    if (wcRes.length > 0) return wcRes;
    if (hasNativeBridge) {
      try {
        const srv = await fetchBackendSourceCatalog('wc', mode, q, homeParam, 5500);
        if (srv && srv.items.length > 0) return srv.items;
      } catch {}
    }
    return wcRes;
  }

  const isNsfw = sourceMeta?.contentWarning === 'CONTENT_WARNING_SAFE'
    ? Boolean(sourceMeta?.isNsfw)
    : Boolean(
        sourceMeta?.isNsfw ||
        sourceMeta?.contentWarning === 'CONTENT_WARNING_NSFW' ||
        isNsfwSource(id) ||
        isNsfwSource(metaName) ||
        isNsfwSource(metaHome)
      );

  // On Android APK with WebView CookieJar + OkHttp bridge, try direct native client fetch first so WebView-solved Cloudflare cookies apply!
  let clientResult = null;
  if (hasNativeBridge && metaHomeUrl) {
    clientResult = await fetchGenericExtensionManga(sourceMeta, mode, q);
    if (Array.isArray(clientResult) && clientResult.length > 0) return clientResult;
  }

  // 3. Backend proxy for generic extension sites (avoids CORS blocks in browser)
  let serverResult = null;
  if (metaHomeUrl || isNsfw) {
    try {
      serverResult = await fetchBackendSourceCatalog(id || metaName, mode, q, homeParam, 5500);
      if (serverResult && serverResult.items.length > 0) return serverResult.items;
    } catch {}
  }

  // 4. Generic extension HTML catalog scraper when homeUrl is provided (if not already tried first)
  if (!hasNativeBridge && metaHomeUrl) {
    clientResult = await fetchGenericExtensionManga(sourceMeta, mode, q);
    if (Array.isArray(clientResult) && clientResult.length > 0) return clientResult;
  }

  if (metaHomeUrl || isNsfw) {
    const cf = Boolean(clientResult?.sourceError?.cloudflareBlocked || serverResult?.cloudflareBlocked);
    const err = clientResult?.sourceError?.error || serverResult?.error || (cf
      ? `${sourceMeta?.name || id} requires Cloudflare verification. Open in WebView to pass check.`
      : `${sourceMeta?.name || id} did not return any titles.`);
    return withSourceError([], {
      sourceId: id,
      sourceName: sourceMeta?.name || id,
      sourceUrl: clientResult?.sourceError?.sourceUrl || serverResult?.sourceUrl || metaHomeUrl,
      cloudflareBlocked: cf,
      error: err,
    });
  }

  return await getFallbackSourceManga(id, q, mode, sourceMeta);
}

/**
 * Fetch Popular titles for a specific source
 */
export async function fetchSourcePopular(sourceId, sourceMeta = null) {
  return await fetchSourceCatalog(sourceId, 'popular', '', sourceMeta);
}

/**
 * Fetch Latest Updates for a specific source
 */
export async function fetchSourceLatest(sourceId, sourceMeta = null) {
  return await fetchSourceCatalog(sourceId, 'latest', '', sourceMeta);
}

/**
 * Search manga specifically within one source
 */
export async function searchSourceManga(sourceId, query, sourceMeta = null) {
  if (!query || !query.trim()) return fetchSourcePopular(sourceId, sourceMeta);
  return await fetchSourceCatalog(sourceId, 'search', query.trim(), sourceMeta);
}

function getUniqueSubSources(extensions, includeNsfw = true, maxCount = 60) {
  const flat = flattenExtensionSources(extensions, includeNsfw);
  const unique = [];
  const seenKeys = new Set();

  for (const sub of flat) {
    const key = `${String(sub.extensionPkg || '').toLowerCase()}:${String(sub.id || sub.homeUrl || sub.name || '').toLowerCase().trim()}`;
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    unique.push(sub);
    if (maxCount > 0 && unique.length >= maxCount) break;
  }

  return unique;
}

function getInstalledNsfwSubSources(maxCount = 0) {
  const installed = getInstalledExtensions().filter(e => e && e.enabled !== false);
  const flat = flattenExtensionSources(installed, true);
  const unique = [];
  const seenKeys = new Set();

  for (const sub of flat) {
    const isMixed = sub.contentWarning === 'CONTENT_WARNING_MIXED';
    const subIdLower = String(sub.id || '').toLowerCase();
    const subNameLower = String(sub.name || '').toLowerCase();
    const isSafeSubOfMixed = isMixed && (sub.isNsfw === false || subIdLower === 'mangadex' || (subNameLower === 'mangadex' && !subIdLower.includes('nsfw')));
    const isSubNsfw = !isSafeSubOfMixed && Boolean(
      sub.isNsfw ||
      sub.contentWarning === 'CONTENT_WARNING_NSFW' ||
      isNsfwSource(sub.id) ||
      isNsfwSource(sub.name) ||
      isNsfwSource(sub.homeUrl)
    );
    if (!isSubNsfw) continue;

    const key = `${String(sub.extensionPkg || '').toLowerCase()}:${String(sub.id || sub.homeUrl || sub.name || '').toLowerCase().trim()}`;
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    unique.push(sub);
    if (maxCount > 0 && unique.length >= maxCount) break;
  }

  return unique;
}

/**
 * Return EVERY available 18+ NSFW source across built-ins, installed extensions, and repo catalogs
 */
export function getAllNsfwSources(availableCatalog = [], installedList = null) {
  const installed = Array.isArray(installedList) ? installedList : getInstalledExtensions();
  const installedPkgs = new Set(installed.map(e => e.pkg));
  const result = [];
  const seenKeys = new Set();

  const pushUnique = (sub, isInstalled, parentExt = null) => {
    const subId = String(sub.id || sub.name || '').toLowerCase().trim();
    const home = String(sub.homeUrl || sub.baseUrl || '').toLowerCase().replace(/\/+$/, '');
    const key = `${subId}|${home}`;
    if (!subId || seenKeys.has(key)) return;
    seenKeys.add(key);
    const pkg = sub.extensionPkg || parentExt?.pkg || '';
    const subEnabled = isInstalled && isSubSourceEnabled(pkg, subId, parentExt ? parentExt.enabled !== false : true);
    result.push({
      ...sub,
      id: String(sub.id || sub.name || '').trim(),
      name: sub.name || parentExt?.name || '18+ Source',
      language: sub.language || parentExt?.lang || 'all',
      homeUrl: sub.homeUrl || sub.baseUrl || '',
      extensionPkg: pkg,
      extensionName: sub.extensionName || parentExt?.name || sub.name,
      iconUrl: sub.iconUrl || parentExt?.iconUrl || null,
      apkUrl: sanitizeHttpUrl(sub.apkUrl || parentExt?.apkUrl) || null,
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      isInstalled,
      enabled: subEnabled,
      isPinned: Boolean(parentExt?.isPinned),
      parentExtension: parentExt || null,
    });
  };

  // Installed NSFW & Mixed 18+ sub-sources first (including builtin.anilist.nsfw when installed/enabled)
  for (const ext of installed) {
    const hydrated = hydrateExtensionShape(ext);
    for (const src of (hydrated.sources || [])) {
      const subNsfw = Boolean(
        src.isNsfw ||
        hydrated.contentWarning === 'CONTENT_WARNING_NSFW' ||
        isNsfwSource(src.id) ||
        isNsfwSource(src.name) ||
        isNsfwSource(src.homeUrl)
      );
      if (subNsfw) {
        pushUnique(src, true, hydrated);
      }
    }
  }

  // Fallback built-in AniList (18+) entry if user uninstalled it from installed list
  pushUnique({
    id: 'anilist_nsfw',
    name: 'AniList (18+)',
    language: 'all',
    homeUrl: 'https://anilist.co',
    badge: '18+ Catalog',
    extensionPkg: 'builtin.anilist.nsfw',
    extensionName: 'AniList (18+)',
    iconUrl: 'https://anilist.co/img/icons/android-chrome-512x512.png',
  }, false, {
    pkg: 'builtin.anilist.nsfw',
    name: 'AniList (18+)',
    lang: 'all',
    enabled: false,
    isPinned: false,
    contentWarning: 'CONTENT_WARNING_NSFW',
    iconUrl: 'https://anilist.co/img/icons/android-chrome-512x512.png',
  });

  // All remaining NSFW & Mixed sources from connected extension repositories (Keiyoushi etc.)
  for (const rawExt of (Array.isArray(availableCatalog) ? availableCatalog : [])) {
    if (!rawExt) continue;
    const ext = hydrateExtensionShape(rawExt);
    const isExtInstalled = installedPkgs.has(ext.pkg);
    const extIsNsfw = ext.contentWarning === 'CONTENT_WARNING_NSFW' || isNsfwSource(ext.name);
    for (const src of (ext.sources || [])) {
      const subIdLower = String(src.id || '').toLowerCase();
      const subNameLower = String(src.name || '').toLowerCase();
      const isSafeMixedSub = ext.contentWarning === 'CONTENT_WARNING_MIXED' &&
        (src.isNsfw === false || subIdLower === 'mangadex' || (subNameLower === 'mangadex' && !subIdLower.includes('nsfw')));
      const subNsfw = !isSafeMixedSub && Boolean(
        src.isNsfw ||
        ext.contentWarning === 'CONTENT_WARNING_NSFW' ||
        isNsfwSource(src.id) ||
        isNsfwSource(src.name) ||
        isNsfwSource(src.homeUrl) ||
        extIsNsfw
      );
      if (subNsfw) {
        pushUnique(src, isExtInstalled, ext);
      }
    }
  }

  return result;
}

/**
 * Multi-Source Global Search (searches all unique sub-sources across enabled installed extensions in batches)
 */
export async function searchAllInstalledSources(query, onSourceResult = null) {
  if (!query || !query.trim()) return [];
  const showNsfw = isNsfwAllowed();
  const subSources = getUniqueSubSources(getInstalledExtensions(), showNsfw, 60);

  const allResults = [];
  const seenIds = new Set();
  const CONCURRENCY = 8;

  for (let i = 0; i < subSources.length; i += CONCURRENCY) {
    const batch = subSources.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      batch.map(async (sub) => {
        try {
          const list = await searchSourceManga(sub.id, query, sub);
          if (onSourceResult) {
            onSourceResult(sub.name || sub.extensionName, list, sub, list?.sourceError || null);
          }
          (list || []).forEach(item => {
            const uniqueKey = `${sub.extensionPkg}_${sub.id}_${item.id}`;
            if (!seenIds.has(uniqueKey)) {
              seenIds.add(uniqueKey);
              allResults.push({
                ...item,
                sourceName: item.sourceName || sub.name,
                sourceId: sub.id,
                homeUrl: item.homeUrl || sub.homeUrl || '',
                extensionPkg: sub.extensionPkg,
                extensionName: sub.extensionName
              });
            }
          });
        } catch (err) {
          console.warn(`Search failed on ${sub.name || sub.extensionName}:`, err);
          if (onSourceResult) {
            onSourceResult(sub.name || sub.extensionName, [], sub, {
              sourceId: sub.id,
              sourceName: sub.name || sub.extensionName,
              sourceUrl: sub.homeUrl || '',
              error: err?.message || 'Search failed',
            });
          }
        }
      })
    );
  }

  return allResults;
}

/**
 * Dedicated Multi-Source Search for 18+ Adult (NSFW) Sources
 * Concurrently queries ONLY user-enabled 18+ sub-sources (or explicit selected sourceIds) — Mihon style
 */
export async function searchNsfwSources(query, onSourceResult = null, options = {}) {
  const q = String(query || '').trim();
  if (!q || (!options?.force && !isNsfwAllowed())) return [];
  const allResults = [];
  const seenKeys = new Set();

  const installedSubSources = getInstalledNsfwSubSources(0);
  const selectedIds = Array.isArray(options?.sourceIds) && options.sourceIds.length > 0
    ? new Set(options.sourceIds.map(s => String(s || '').toLowerCase().trim()))
    : null;

  const nsfwSources = [];
  const addedIds = new Set();

  const FAST_NSFW_PRIORITY = [
    'mangadex_nsfw',
    'manga18fx',
    'manhwa18',
    'manhwa18net',
    'nhentai',
    'ehentai',
    'asmhentai',
    'hentaifox',
    'manhwa18cc',
    'toonily',
    'anilist_nsfw',
  ];

  installedSubSources.forEach(sub => {
    const subKey = String(sub.id || sub.name || '').toLowerCase().trim();
    if (!subKey || addedIds.has(subKey)) return;
    if (selectedIds && !selectedIds.has(subKey)) return;
    addedIds.add(subKey);
    const pIdx = FAST_NSFW_PRIORITY.indexOf(subKey);
    nsfwSources.push({
      id: sub.id,
      name: sub.name || sub.extensionName,
      homeUrl: sub.homeUrl || '',
      extensionPkg: sub.extensionPkg || '',
      priority: pIdx === -1 ? 99 : pIdx,
      sub,
      fn: () => searchSourceManga(sub.id, q, sub)
    });
  });

  nsfwSources.sort((a, b) => a.priority - b.priority);

  const CONCURRENCY = 6;
  for (let i = 0; i < nsfwSources.length; i += CONCURRENCY) {
    const batch = nsfwSources.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      batch.map(async (src) => {
        try {
          const list = await src.fn();
          if (!Array.isArray(list)) return;
          if (onSourceResult) {
            onSourceResult(src.name, list, src.sub || src, list.sourceError || null);
          }
          list.forEach(item => {
            if (!item || !item.title) return;
            const key = `${src.id}:${item.id || cleanTitle(item.title).toLowerCase()}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              allResults.push({
                ...item,
                sourceId: item.sourceId || src.id,
                sourceName: item.sourceName || src.name,
                homeUrl: item.homeUrl || src.homeUrl || '',
                extensionName: src.name,
                contentWarning: 'CONTENT_WARNING_NSFW',
                isNsfw: true
              });
            }
          });
        } catch (err) {
          console.warn(`NSFW search on ${src.name} failed:`, err);
          if (onSourceResult) {
            onSourceResult(src.name, [], src.sub || src, {
              sourceId: src.id,
              sourceName: src.name,
              sourceUrl: src.homeUrl || '',
              error: err?.message || 'Search failed',
            });
          }
        }
      })
    );
  }

  return allResults;
}

async function fetchNsfwFeed(mode = 'popular', onBatch = null) {
  if (!isNsfwAllowed()) return [];
  const allResults = [];
  const seenKeys = new Set();

  const FAST_FEED_ORDER = [
    'mangadex_nsfw',
    'manga18fx',
    'manhwa18',
    'manhwa18net',
    'nhentai',
    'ehentai',
    'asmhentai',
    'hentaifox',
    'manhwa18cc',
    'toonily',
    'anilist_nsfw',
  ];

  const enabledSubs = getInstalledNsfwSubSources(0).sort((a, b) => {
    const ia = FAST_FEED_ORDER.indexOf(String(a.id || '').toLowerCase());
    const ib = FAST_FEED_ORDER.indexOf(String(b.id || '').toLowerCase());
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  if (enabledSubs.length === 0) return [];

  const feedSubs = enabledSubs.slice(0, 14);
  const pushItemsFromSource = (sub, list) => {
    if (!Array.isArray(list) || list.length === 0) return;
    let addedCount = 0;
    list.forEach(item => {
      if (!item || !item.title) return;
      const key = `${sub?.id || 'src'}:${item.id || cleanTitle(item.title).toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        allResults.push({
          ...item,
          sourceId: item.sourceId || sub?.id,
          sourceName: item.sourceName || sub?.name,
          homeUrl: item.homeUrl || sub?.homeUrl || '',
          contentWarning: 'CONTENT_WARNING_NSFW',
          isNsfw: true,
        });
        addedCount += 1;
      }
    });
    if (addedCount > 0 && typeof onBatch === 'function') {
      onBatch([...allResults]);
    }
  };

  let cursor = 0;
  const workerCount = Math.min(5, feedSubs.length);
  const worker = async () => {
    while (cursor < feedSubs.length) {
      const idx = cursor;
      cursor += 1;
      const sub = feedSubs[idx];
      try {
        const list = mode === 'latest'
          ? await fetchSourceLatest(sub.id, sub)
          : await fetchSourcePopular(sub.id, sub);
        pushItemsFromSource(sub, list);
      } catch {}
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return allResults;
}

/**
 * Fetch Popular 18+ Adult (NSFW) Titles
 */
export async function fetchNsfwPopular(onBatch = null) {
  return await fetchNsfwFeed('popular', onBatch);
}

/**
 * Fetch Latest 18+ Adult (NSFW) Releases
 */
export async function fetchNsfwLatest(onBatch = null) {
  return await fetchNsfwFeed('latest', onBatch);
}
