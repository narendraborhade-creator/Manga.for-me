/**
 * Asura Scans Provider
 * Scrapes manga, manhwa & webtoons from Asura Scans (asurascans.com)
 */

import { decodeHtml, cleanTitle } from './htmlUtils.js';

const BASE_URL = 'https://asurascans.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': USER_AGENT,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': `${BASE_URL}/`,
};

// In-memory cache with 15-minute TTL
const cache = new Map();
const CACHE_TTL = 15 * 60 * 1000;

const ASURA_SLUG_MAP = {
  'nano-machine': 'nano-machine-ab39de10',
  'doom-breaker': 'reincarnation-of-the-suicidal-battle-god-ab39de10',
  'reincarnation-of-the-suicidal-battle-god': 'reincarnation-of-the-suicidal-battle-god-ab39de10',
  'mount-hua': 'return-of-the-mount-hua-sect-ab39de10',
  'return-of-the-mount-hua-sect': 'return-of-the-mount-hua-sect-ab39de10',
  'reaper-of-the-drifting-moon': 'reaper-of-the-drifting-moon-ab39de10',
  'murim-login': 'murim-login-ab39de10',
  'barbarian': 'surviving-the-game-as-a-barbarian-ab39de10',
  'surviving-game-barbarian': 'surviving-the-game-as-a-barbarian-ab39de10',
  'surviving-the-game-as-a-barbarian': 'surviving-the-game-as-a-barbarian-ab39de10',
  'estate-developer': 'the-greatest-estate-developer-ab39de10',
  'the-greatest-estate-developer': 'the-greatest-estate-developer-ab39de10',
  'greatest-estate-developer': 'the-greatest-estate-developer-ab39de10',
  'damn-reincarnation': 'damn-reincarnation-3ebcc5a9',
  'my-blasted-reincarnation': 'damn-reincarnation-3ebcc5a9',
  'my-blasted-reincarnated-life': 'damn-reincarnation-3ebcc5a9',
  'orv': 'omniscient-readers-viewpoint',
  'omniscient-reader': 'omniscient-readers-viewpoint',
  'omniscient-readers-viewpoint': 'omniscient-readers-viewpoint',
};

function getCached(key) {
  const item = cache.get(key);
  if (!item) return null;
  if (Date.now() - item.timestamp > CACHE_TTL) {
    cache.delete(key);
    return null;
  }
  return item.data;
}

function setCache(key, data) {
  cache.set(key, { data, timestamp: Date.now() });
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return res;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

/**
 * Format raw slug into a human-readable title
 */
function cleanSlugTitle(slug) {
  const clean = decodeHtml(slug);
  return clean
    .replace(/-[a-f0-9]{8}$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

/**
 * Search Asura Scans
 */
export async function searchAsura(query) {
  if (!query || !query.trim()) return [];
  const q = query.trim();
  const cacheKey = `asura_search_${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${BASE_URL}/browse/comics?search=${encodeURIComponent(q)}`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 6500);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const linkMatches = [...html.matchAll(/<a[^>]+href="(\/comics\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const results = [];
    const seen = new Set();

    for (const m of linkMatches) {
      const link = m[1];
      const rawSlug = link.replace('/comics/', '').replace(/\/$/, '');
      const slug = decodeHtml(rawSlug);
      if (seen.has(slug)) continue;
      seen.add(slug);

      const inner = m[2];
      const imgMatch = inner.match(/src="([^"]+)"/i);
      const coverUrl = imgMatch ? decodeHtml(imgMatch[1]) : '';

      const titleMatch =
        inner.match(/<span[^>]*class="[^"]*title[^"]*"[^>]*>([^<]+)<\/span>/i) ||
        inner.match(/<h[2-6][^>]*>([^<]+)<\/h[2-6]>/i);
      const titleAttr = m[0].match(/title="([^"]+)"/i);
      const rawT = titleMatch ? titleMatch[1].trim() : (titleAttr ? titleAttr[1].trim() : cleanSlugTitle(slug));
      const title = cleanTitle(rawT);

      // Extract chapter count from JSON state or card badge
      const jsonRegex = new RegExp(`public_url&quot;:\\[0,&quot;\\/comics\\/${slug}&quot;\\][\\s\\S]*?latest_chapters&quot;:\\[1,\\[\\[0,\\{[^}]*?&quot;number&quot;:\\[0,([0-9.]+)`, 'i');
      const jsonM = html.match(jsonRegex);
      const htmlRegex = new RegExp(`href="\\/comics\\/${slug}"[\\s\\S]*?>([0-9.]+)(?:<!-- -->)?\\s*<span[^>]*>(?:Chs|Chapters)`, 'i');
      const htmlM = html.match(htmlRegex);
      const chStr = jsonM ? jsonM[1] : (htmlM ? htmlM[1] : null);
      const totalChapters = chStr && !isNaN(parseFloat(chStr)) ? Math.floor(parseFloat(chStr)) : null;
      const latestChapter = chStr ? String(chStr) : null;

      results.push({
        id: `asura:${slug}`,
        title,
        englishTitle: title,
        coverUrl: coverUrl ? `/api/image-proxy?url=${encodeURIComponent(coverUrl)}` : '',
        rawCoverUrl: coverUrl,
        status: 'Ongoing',
        author: 'Asura Scans',
        tags: ['Manhwa', 'Action'],
        totalChapters,
        latestChapter,
        sourceName: 'Asura Scans',
        provider: 'asura',
      });
    }

    setCache(cacheKey, results);
    return results;
  } catch (err) {
    console.warn('searchAsura error:', err.message);
    return [];
  }
}

/**
 * Get Featured / Popular comics from Asura Scans
 */
export async function getPopularAsura() {
  const cacheKey = 'asura_popular';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${BASE_URL}/browse/comics`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 6500);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const linkMatches = [...html.matchAll(/<a[^>]+href="(\/comics\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const results = [];
    const seen = new Set();

    for (const m of linkMatches) {
      const link = m[1];
      const rawSlug = link.replace('/comics/', '').replace(/\/$/, '');
      const slug = decodeHtml(rawSlug);
      if (seen.has(slug)) continue;
      seen.add(slug);

      const inner = m[2];
      const imgMatch = inner.match(/src="([^"]+)"/i);
      const coverUrl = imgMatch ? decodeHtml(imgMatch[1]) : '';
      const titleAttr = m[0].match(/title="([^"]+)"/i) || inner.match(/alt="([^"]+)"/i);
      const title = titleAttr ? cleanTitle(titleAttr[1]) : cleanSlugTitle(slug);

      // Extract chapter count from JSON state or card badge
      const jsonRegex = new RegExp(`public_url&quot;:\\[0,&quot;\\/comics\\/${slug}&quot;\\][\\s\\S]*?latest_chapters&quot;:\\[1,\\[\\[0,\\{[^}]*?&quot;number&quot;:\\[0,([0-9.]+)`, 'i');
      const jsonM = html.match(jsonRegex);
      const htmlRegex = new RegExp(`href="\\/comics\\/${slug}"[\\s\\S]*?>([0-9.]+)(?:<!-- -->)?\\s*<span[^>]*>(?:Chs|Chapters)`, 'i');
      const htmlM = html.match(htmlRegex);
      const chStr = jsonM ? jsonM[1] : (htmlM ? htmlM[1] : null);
      const totalChapters = chStr && !isNaN(parseFloat(chStr)) ? Math.floor(parseFloat(chStr)) : null;
      const latestChapter = chStr ? String(chStr) : null;

      results.push({
        id: `asura:${slug}`,
        title,
        englishTitle: title,
        coverUrl: coverUrl ? `/api/image-proxy?url=${encodeURIComponent(coverUrl)}` : '',
        rawCoverUrl: coverUrl,
        status: 'Ongoing',
        author: 'Asura Scans',
        tags: ['Manhwa', 'Popular'],
        totalChapters,
        latestChapter,
        sourceName: 'Asura Scans',
        provider: 'asura',
      });

      if (results.length >= 24) break;
    }

    setCache(cacheKey, results);
    return results;
  } catch (err) {
    console.warn('getPopularAsura error:', err.message);
    return [];
  }
}

/**
 * Get Asura Comic Details & Chapter List
 */
export async function getAsuraDetails(slug, bypassCache = false) {
  const rawSlug = decodeHtml(slug.replace(/^asura:/i, ''));
  const cleanSlug = ASURA_SLUG_MAP[rawSlug] || ASURA_SLUG_MAP[rawSlug.toLowerCase()] || rawSlug;
  const cacheKey = `asura_details_${cleanSlug}`;
  if (!bypassCache) {
    const cached = getCached(cacheKey);
    if (cached) return cached;
  }

  try {
    const url = `${BASE_URL}/comics/${encodeURI(cleanSlug)}`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 8000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const rawTitle = html.match(/<h1[^>]*>([^<]+)<\/h1>/i)?.[1]?.trim();
    const title = rawTitle ? cleanTitle(rawTitle) : cleanSlugTitle(cleanSlug);
    const descMatch =
      html.match(/<span[^>]*class="[^"]*description[^"]*"[^>]*>([\s\S]*?)<\/span>/i) ||
      html.match(/<div[^>]*class="[^"]*description[^"]*"[^>]*>([\s\S]*?)<\/div>/i) ||
      html.match(/<p[^>]*class="[^"]*text-sm[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const description = descMatch
      ? decodeHtml(descMatch[1].replace(/<[^>]+>/g, '').trim())
      : 'Read this hit series directly from Asura Scans.';

    const coverMatch =
      html.match(/<img[^>]+src="([^"]*asura-images\/covers[^"]+)"/i) ||
      html.match(/<img[^>]+src="([^"]*covers\/[^"]+)"/i);
    const coverUrl = coverMatch ? decodeHtml(coverMatch[1]) : '';

    // Extract tags
    const genreMatches = [...html.matchAll(/href="\/genres\/[^"]+"[^>]*>([^<]+)<\/a>/gi)].map(m => decodeHtml(m[1].trim()));
    const tags = genreMatches.length > 0 ? genreMatches.slice(0, 6) : ['Manhwa', 'Action', 'Fantasy'];

    // Extract chapters
    const chapterMatches = [...html.matchAll(/href="(\/comics\/[^"/]+\/chapter\/([0-9.]+))"/gi)];
    const chapters = [];
    const seenCh = new Set();

    for (const cm of chapterMatches) {
      const chNum = cm[2];
      if (seenCh.has(chNum)) continue;
      seenCh.add(chNum);
      chapters.push({
        id: `asura_ch:${cleanSlug}:${chNum}`,
        chapter: chNum,
        title: `Chapter ${chNum}`,
        sourceUrl: `${BASE_URL}${decodeHtml(cm[1])}`,
      });
    }

    chapters.sort((a, b) => parseFloat(b.chapter) - parseFloat(a.chapter));

    const result = {
      id: `asura:${cleanSlug}`,
      title,
      englishTitle: title,
      coverUrl: coverUrl ? `/api/image-proxy?url=${encodeURIComponent(coverUrl)}` : '',
      rawCoverUrl: coverUrl,
      description,
      status: 'Ongoing',
      author: 'Asura Scans',
      tags,
      chapters,
      totalChapters: chapters.length,
      latestChapter: chapters[0] ? chapters[0].chapter : null,
      sourceName: 'Asura Scans',
      provider: 'asura',
    };

    setCache(cacheKey, result);
    return result;
  } catch (err) {
    console.error(`getAsuraDetails error for ${cleanSlug}:`, err.message);
    throw err;
  }
}

/**
 * Get Chapter Pages from Asura Scans
 */

export async function getAsuraChapterPages(chapterId) {
  const parts = String(chapterId || '').replace(/^asura_ch:|^asura:/, '').split(':');
  const rawSlug = decodeHtml(parts[0] || '');
  const slug = ASURA_SLUG_MAP[rawSlug] || ASURA_SLUG_MAP[rawSlug.toLowerCase()] || rawSlug;
  const chNum = parts[1] || '';
  if (!slug || !chNum) {
    return { chapterId, totalPages: 0, pages: [] };
  }

  const cacheKey = `asura_pages_${slug}_${chNum}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${BASE_URL}/comics/${encodeURI(slug)}/chapter/${chNum}`;
    const res = await fetchWithTimeout(url, { headers: HEADERS }, 10000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();

    const allImgs = [...html.matchAll(/<img[^>]+(?:src|data-src)="([^"]+)"/gi)].map(m => m[1]);
    const chapterImages = allImgs.filter(u =>
      !u.includes('covers/') &&
      !u.includes('logo') &&
      !u.includes('icon') &&
      !u.includes('avatar') &&
      !u.includes('banner') &&
      (
        u.includes('asura-images/chapters') ||
        u.includes('chapters/') ||
        u.includes('cdn.asurascans.com')
      )
    );

    const pages = chapterImages.map((imgUrl, idx) => ({
      pageNumber: idx + 1,
      url: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
      originalUrl: imgUrl,
    }));

    const result = {
      chapterId,
      totalPages: pages.length,
      pages,
      sourceName: 'Asura Scans',
    };

    setCache(cacheKey, result);
    return result;
  } catch (err) {
    console.warn(`getAsuraChapterPages error for ${chapterId}:`, err.message);
    return {
      chapterId,
      totalPages: 0,
      pages: [],
      warning: 'Asura Scans chapter pages are temporarily synchronizing.',
    };
  }
}
