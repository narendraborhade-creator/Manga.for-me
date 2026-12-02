/**
 * Dedicated Toonily Scraper & Provider (https://toonily.com/)
 * Parses WordPress Madara templates used by Toonily for Popular, Latest, Search,
 * Series Details, Chapter Lists (including /ajax/chapters/ & admin-ajax.php), and Chapter Pages.
 */

import { decodeHtml, cleanTitle, getFallbackCover, deduplicateChapters, isBlockedHtml } from './htmlUtils.js';

export const TOONILY_BASE_URL = 'https://toonily.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TOONILY_HEADERS = {
  'User-Agent': USER_AGENT,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': `${TOONILY_BASE_URL}/`,
  'Cookie': 'toonily-mature=1',
};

const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCache(key, data) {
  if (!data) return;
  if (cache.size > 400) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, { data, timestamp: Date.now() });
}

export function isAllowedToonilyUrl(rawUrl = '') {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'toonily.com' || host.endsWith('.toonily.com');
  } catch {
    return false;
  }
}

function getEffectiveBaseUrl(overrideBase = '') {
  if (overrideBase && /^https?:\/\//i.test(overrideBase) && isAllowedToonilyUrl(overrideBase)) {
    return overrideBase.replace(/\/+$/, '');
  }
  return TOONILY_BASE_URL;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function resolveToonilyAbsoluteUrl(rawUrl, baseUrl = TOONILY_BASE_URL) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:') || trimmed.startsWith('#')) {
    return '';
  }
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return '';
  }
}

function extractImageFromTag(imgTag, baseUrl = TOONILY_BASE_URL) {
  if (!imgTag) return '';
  const attrMatch = imgTag.match(/\b(?:data-src|data-lazy-src|data-original|data-cfsrc|src)=["']([^"']+)["']/i);
  if (attrMatch?.[1]) {
    const u = resolveToonilyAbsoluteUrl(attrMatch[1], baseUrl);
    if (u) return u;
  }
  const srcsetMatch = imgTag.match(/\b(?:data-srcset|srcset)=["']([^"']+)["']/i);
  if (srcsetMatch?.[1]) {
    const first = srcsetMatch[1].split(',')[0]?.trim().split(/\s+/)[0];
    const u = resolveToonilyAbsoluteUrl(first, baseUrl);
    if (u) return u;
  }
  return '';
}

export function extractToonilySeriesRef(seriesUrl = '') {
  const cleanUrl = String(seriesUrl || '').trim();
  const m = cleanUrl.match(/\/(webtoon|serie|manga)\/([^/?#]+)/i);
  if (!m) return { section: 'webtoon', slug: cleanUrl.replace(/^toonily:/i, '').replace(/\/+$/, ''), token: '' };
  const section = m[1].toLowerCase();
  const slug = m[2];
  const token = section === 'webtoon' ? slug : `${section}~${slug}`;
  return { section, slug, token };
}

export function resolveToonilySeriesUrl(mangaIdOrUrl = '', baseOverride = '') {
  const base = getEffectiveBaseUrl(baseOverride);
  const raw = String(mangaIdOrUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw) && isAllowedToonilyUrl(raw)) {
    return raw;
  }
  let cleaned = raw.replace(/^toonily:/i, '').replace(/^\/+|\/+$/g, '');
  if (cleaned.startsWith('serie~')) {
    return `${base}/serie/${cleaned.slice('serie~'.length)}/`;
  }
  if (cleaned.startsWith('manga~')) {
    return `${base}/manga/${cleaned.slice('manga~'.length)}/`;
  }
  if (cleaned.startsWith('serie/') || cleaned.startsWith('manga/') || cleaned.startsWith('webtoon/')) {
    return `${base}/${cleaned}/`;
  }
  return `${base}/webtoon/${cleaned}/`;
}

export function resolveToonilyChapterUrl(chapterIdOrUrl = '', mangaId = '', chNum = '1', baseOverride = '') {
  const base = getEffectiveBaseUrl(baseOverride);
  const cid = String(chapterIdOrUrl || '').trim();
  if (/^https?:\/\//i.test(cid) && isAllowedToonilyUrl(cid)) {
    return cid;
  }
  if (cid.startsWith('toonily_ch:')) {
    const parts = cid.slice('toonily_ch:'.length).split(':');
    const seriesTok = parts[0] || '';
    const chSlug = parts.slice(1).join(':') || `chapter-${String(chNum || '1').replace(/[^0-9.]/g, '') || '1'}`;
    const seriesBase = resolveToonilySeriesUrl(seriesTok, base).replace(/\/+$/, '');
    return `${seriesBase}/${chSlug.replace(/^\/+|\/+$/g, '')}/`;
  }
  const mid = String(mangaId || '').trim();
  if (mid) {
    const cleanNum = String(chNum || '1').replace(/[^0-9.]/g, '') || '1';
    const seriesBase = resolveToonilySeriesUrl(mid, base).replace(/\/+$/, '');
    return `${seriesBase}/chapter-${cleanNum}/`;
  }
  return '';
}

/**
 * Pure parser: extract Toonily catalog entries from Madara listing / search HTML.
 */
export function parseToonilyListingHtml(html = '', baseUrl = TOONILY_BASE_URL) {
  if (!html || typeof html !== 'string') return [];
  const cleanHome = getEffectiveBaseUrl(baseUrl);
  const items = [];
  const seenSlugs = new Set();

  const blocks = html.split(
    /<div[^>]+class=["'][^"']*(?:page-item-detail|c-tabs-item__content|manga__item|item-thumb|row\s+c-tabs-item)[^"']*["'][^>]*>/i
  ).slice(1);

  const pushItem = (rawHref, imgTag, rawTitle, blockHtml = '') => {
    const mangaUrl = resolveToonilyAbsoluteUrl(rawHref, cleanHome);
    if (!mangaUrl || !isAllowedToonilyUrl(mangaUrl)) return;
    if (/\/chapter[-_0-9]/i.test(mangaUrl)) return;
    if (/\/(genre|tag|author|artist|login|register|wp-admin|wp-content|category|user|about|contact)\b/i.test(mangaUrl)) return;

    const ref = extractToonilySeriesRef(mangaUrl);
    if (!ref.slug || seenSlugs.has(ref.token)) return;
    seenSlugs.add(ref.token);

    const title = cleanTitle(decodeHtml(String(rawTitle || ref.slug.replace(/[-_]+/g, ' ')).replace(/<[^>]+>/g, ' ').trim()));
    if (!title || title.length < 2) return;

    const rawCover = extractImageFromTag(imgTag, cleanHome);
    if (rawCover && /logo|favicon|avatar|spinner|1x1/i.test(rawCover)) {
      return;
    }

    const chMatch = blockHtml.match(/class=["'][^"']*(?:chapter|font-meta)[^"']*["'][^>]*>[\s\S]{0,200}?(?:chapter|ch\.?|ep\.?)\s*([0-9]+(?:\.[0-9]+)?)/i)
      || blockHtml.match(/<a[^>]+href=["'][^"']*\/chapter[-_]([0-9]+(?:\.[0-9]+)?)[^"']*["']/i);
    const latestChapter = chMatch?.[1] || null;

    const genres = [];
    for (const gm of blockHtml.matchAll(/\/webtoon-genre\/[^/"']+\/?["'][^>]*>([^<]+)</gi)) {
      const g = cleanTitle(decodeHtml(gm[1].trim()));
      if (g && !genres.includes(g)) genres.push(g);
    }

    items.push({
      id: `toonily:${ref.token}`,
      rawId: ref.slug,
      title,
      englishTitle: title,
      coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
      rawCoverUrl: rawCover,
      sourceName: 'Toonily',
      homeUrl: cleanHome,
      mangaUrl,
      status: /completed/i.test(blockHtml) ? 'Completed' : 'Ongoing',
      latestChapter,
      tags: ['18+ Adult', 'Webtoon', ...genres.slice(0, 3)],
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
    });
  };

  for (const rawBlock of blocks) {
    if (items.length >= 30) break;
    const block = rawBlock.slice(0, 3000);
    const imgTag = block.match(/<img\b[^>]*>/i)?.[0] || '';
    const links = [...block.matchAll(/<a\b[^>]*href=["']([^"']+)["']([^>]*)>([\s\S]{0,400}?)<\/a>/gi)];
    const pref = links.find(l => /\/(?:webtoon|serie|manga)\/[^/]+\/?$/i.test(l[1]))
      || links.find(l => /\/(?:webtoon|serie|manga)\//i.test(l[1]) && !/\/chapter/i.test(l[1]));
    if (!pref) continue;

    const headingMatch = block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
    const titleAttrMatch = pref[2]?.match(/\btitle=["']([^"']+)["']/i);
    const altMatch = imgTag.match(/\balt=["']([^"']+)["']/i);
    const rawTitleCandidate = headingMatch?.[1] || titleAttrMatch?.[1] || pref[3] || altMatch?.[1];
    pushItem(pref[1], imgTag, rawTitleCandidate, block);
  }

  // Fallback anchor pass if layout cards differed
  if (items.length < 3) {
    const anchorRegex = /<a\b([^>]*href=["'](?:https?:\/\/(?:www\.)?toonily\.com)?\/(?:webtoon|serie)\/[^"'#?]+\/?["'][^>]*)>([\s\S]{0,1200}?)<\/a>/gi;
    for (const m of html.matchAll(anchorRegex)) {
      if (items.length >= 30) break;
      const attrs = m[1] || '';
      const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
      if (!hrefMatch) continue;
      const inner = m[2] || '';
      const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] || '';
      const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
      const innerText = inner.replace(/<[^>]+>/g, ' ').trim();
      if (!imgTag && innerText.length < 2) continue;
      pushItem(hrefMatch[1], imgTag, titleAttrMatch?.[1] || innerText, inner);
    }
  }

  return items;
}

/**
 * Pure parser: extract Toonily series metadata & chapter list from Madara detail HTML.
 */
export function parseToonilyDetailsHtml(html = '', seriesUrl = TOONILY_BASE_URL, mangaId = '') {
  if (!html || typeof html !== 'string') return null;
  const cleanUrl = seriesUrl.replace(/\/+$/, '') + '/';
  const ref = extractToonilySeriesRef(cleanUrl);
  const seriesToken = ref.token || String(mangaId || '').replace(/^toonily:/i, '');
  const resolvedId = mangaId || `toonily:${seriesToken}`;

  const h1Match = html.match(/<div[^>]+class=["'][^"']*post-title[^"']*["'][^>]*>[\s\S]*?<h1[^>]*>([\s\S]*?)<\/h1>/i)
    || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  const title = cleanTitle(
    decodeHtml((h1Match ? h1Match[1].replace(/<[^>]+>/g, ' ') : (ogTitle?.[1] || ref.slug.replace(/[-_]+/g, ' '))).trim())
      .replace(/\s*[|\-–]\s*Toonily.*$/i, '')
  );

  const coverMatch = html.match(/<div[^>]+class=["'][^"']*summary_image[^"']*["'][^>]*>[\s\S]*?(<img\b[^>]*>)/i);
  const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
  const rawCover = (coverMatch ? extractImageFromTag(coverMatch[1], TOONILY_BASE_URL) : '')
    || (ogImg?.[1] ? resolveToonilyAbsoluteUrl(ogImg[1], TOONILY_BASE_URL) : '');

  const descMatch = html.match(/<div[^>]+class=["'][^"']*(?:summary__content|description-summary|manga-excerpt)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)
    || html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  const description = descMatch
    ? decodeHtml(descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    : `Read ${title} on Toonily.`;

  const authorMatch = html.match(/<div[^>]+class=["'][^"']*author-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const author = authorMatch
    ? decodeHtml(authorMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) || 'Toonily Studio'
    : 'Toonily Studio';

  const statusBlock = html.match(/<div[^>]+class=["'][^"']*post-status[^"']*["'][^>]*>([\s\S]{0,600}?)<\/div>/i)?.[1] || '';
  const status = /completed/i.test(statusBlock) ? 'Completed' : (/on\s*hold/i.test(statusBlock) ? 'On Hold' : 'Ongoing');

  const genres = ['18+ Adult', 'Webtoon'];
  const genreContainer = html.match(/<div[^>]+class=["'][^"']*genres-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
  for (const gm of genreContainer.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)) {
    const g = cleanTitle(decodeHtml(gm[1].trim()));
    if (g && !genres.includes(g)) genres.push(g);
  }

  const postIdMatch = html.match(/id=["']manga-chapters-holder["'][^>]+data-id=["'](\d+)["']/i)
    || html.match(/\bdata-id=["'](\d+)["']/i)
    || html.match(/\bpostid-(\d+)\b/i);
  const postId = postIdMatch?.[1] || '';

  const chapters = extractToonilyChaptersFromHtml(html, cleanUrl, seriesToken);

  return {
    id: resolvedId,
    rawId: ref.slug,
    postId,
    title,
    englishTitle: title,
    coverUrl: rawCover ? `/api/image-proxy?url=${encodeURIComponent(rawCover)}` : getFallbackCover(title),
    rawCoverUrl: rawCover,
    description,
    author,
    status,
    tags: genres.slice(0, 6),
    sourceName: 'Toonily',
    homeUrl: TOONILY_BASE_URL,
    mangaUrl: cleanUrl,
    contentWarning: 'CONTENT_WARNING_NSFW',
    isNsfw: true,
    chapters,
    totalChapters: chapters.length,
    latestChapter: chapters[0]?.chapter || null,
  };
}

/**
 * Pure parser: extract Toonily chapter list from either series HTML or AJAX fragment.
 */
export function extractToonilyChaptersFromHtml(sourceHtml = '', seriesUrl = '', seriesToken = '') {
  if (!sourceHtml || typeof sourceHtml !== 'string') return [];
  const ref = extractToonilySeriesRef(seriesUrl);
  const effSlug = (ref.slug || seriesToken.replace(/^(?:serie|manga)~/, '')).toLowerCase();
  const effTok = seriesToken || ref.token || effSlug;

  const containerMatch = sourceHtml.match(/<ul[^>]+class=["'][^"']*main\s+version-chap[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)
    || sourceHtml.match(/<div[^>]+class=["'][^"']*listing-chapters_wrap[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  const scope = (containerMatch && /<a\b/i.test(containerMatch[1])) ? containerMatch[1] : sourceHtml;

  const found = [];
  const seen = new Set();

  for (const m of scope.matchAll(/<li[^>]*class=["'][^"']*wp-manga-chapter[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
    const chUrl = resolveToonilyAbsoluteUrl(m[1], TOONILY_BASE_URL);
    if (!chUrl || !isAllowedToonilyUrl(chUrl) || seen.has(chUrl)) continue;
    const urlSeriesMatch = chUrl.match(/\/(?:webtoon|serie|manga)\/([^/?#]+)\/([^/?#]+)/i);
    if (!urlSeriesMatch) continue;
    if (effSlug && urlSeriesMatch[1].toLowerCase() !== effSlug) continue;

    seen.add(chUrl);
    const chSlug = urlSeriesMatch[2];
    const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    const numMatch = text.match(/(?:chapter|ch\.?|ep\.?|episode)\s*([0-9]+(?:\.[0-9]+)?)/i)
      || chSlug.match(/(?:chapter|ch|ep)[-_]?([0-9]+(?:\.[0-9]+)?)/i);
    const chNum = numMatch ? numMatch[1] : String(found.length + 1);

    found.push({
      id: `toonily_ch:${effTok}:${chSlug}`,
      chapter: chNum,
      title: text && !/^chapter\s+\d+(?:\.\d+)?$/i.test(text) ? text : `Chapter ${chNum}`,
      sourceUrl: chUrl,
    });
  }

  // Fallback anchor scan for non-<li> chapter structures
  if (found.length === 0) {
    for (const m of scope.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
      const chUrl = resolveToonilyAbsoluteUrl(m[1], TOONILY_BASE_URL);
      if (!chUrl || !isAllowedToonilyUrl(chUrl) || seen.has(chUrl)) continue;
      if (/\/(genre|tag|author|artist|login|register|wp-admin|user|comment)/i.test(chUrl)) continue;
      const urlSeriesMatch = chUrl.match(/\/(?:webtoon|serie|manga)\/([^/?#]+)\/([^/?#]+)/i);
      if (!urlSeriesMatch) continue;
      if (effSlug && urlSeriesMatch[1].toLowerCase() !== effSlug) continue;
      const chSlug = urlSeriesMatch[2];
      if (!/(?:chapter|ch[-_]|ep[-_]|prologue|season|\d)/i.test(chSlug)) continue;

      seen.add(chUrl);
      const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      const numMatch = text.match(/(?:chapter|ch\.?|ep\.?|episode)\s*([0-9]+(?:\.[0-9]+)?)/i)
        || chSlug.match(/(?:chapter|ch|ep)[-_]?([0-9]+(?:\.[0-9]+)?)/i);
      const chNum = numMatch ? numMatch[1] : String(found.length + 1);

      found.push({
        id: `toonily_ch:${effTok}:${chSlug}`,
        chapter: chNum,
        title: text && !/^chapter\s+\d+(?:\.\d+)?$/i.test(text) ? text : `Chapter ${chNum}`,
        sourceUrl: chUrl,
      });
    }
  }

  return deduplicateChapters(found);
}

/**
 * Pure parser: extract Toonily chapter reader image pages from chapter HTML.
 */
export function parseToonilyChapterPagesHtml(html = '', chapterUrl = '', chapterId = '') {
  if (!html || typeof html !== 'string') return [];
  const rawImages = [];
  const seen = new Set();

  const pushImg = (src) => {
    const resolved = resolveToonilyAbsoluteUrl(src, chapterUrl || TOONILY_BASE_URL);
    if (!resolved) return;
    const lower = resolved.toLowerCase();
    if (
      lower.includes('logo') ||
      lower.includes('favicon') ||
      lower.includes('avatar') ||
      lower.includes('banner') ||
      lower.includes('spinner') ||
      lower.includes('loading') ||
      lower.includes('1x1') ||
      lower.includes('/themes/') ||
      lower.includes('gravatar.com')
    ) {
      return;
    }
    if (!seen.has(resolved)) {
      seen.add(resolved);
      rawImages.push(resolved);
    }
  };

  const containerMatch = html.match(/<div[^>]+class=["'][^"']*(?:reading-content|page-break|chapter-content|wp-manga-chapter)[^"']*["'][^>]*>([\s\S]{0,160000})/i);
  const scanHtml = containerMatch ? containerMatch[1] : html;

  for (const m of scanHtml.matchAll(/<img\b[^>]*>/gi)) {
    const imgUrl = extractImageFromTag(m[0], chapterUrl || TOONILY_BASE_URL);
    if (!imgUrl) continue;
    const isPageDomain = containerMatch ||
      /tnlycdn\.com|toonily\.com\/wp-content|WP-manga/i.test(imgUrl) ||
      /\.(?:jpg|jpeg|png|webp|avif)/i.test(imgUrl);
    if (isPageDomain) pushImg(imgUrl);
  }

  if (rawImages.length === 0) {
    const tsMatch = html.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\)/i) || html.match(/"images"\s*:\s*(\[[^\]]+\])/i);
    if (tsMatch) {
      for (const um of tsMatch[1].matchAll(/["'](https?:[^"']+\.(?:jpg|jpeg|png|webp|avif)[^"']*)["']/gi)) {
        pushImg(um[1].replace(/\\\//g, '/'));
      }
    }
  }

  return rawImages.map((imgUrl, idx) => ({
    pageNumber: idx + 1,
    chapterId,
    url: `/api/image-proxy?url=${encodeURIComponent(imgUrl)}`,
    originalUrl: imgUrl,
  }));
}

/**
 * Fetch Toonily catalog listings (popular / latest / search) with explicit Cloudflare status.
 */
export async function getToonilyListingsDetailed(type = 'popular', query = '', page = 1, baseOverride = '') {
  const base = getEffectiveBaseUrl(baseOverride);
  const q = String(query || '').trim();
  const pageNum = Math.max(1, parseInt(String(page || '1'), 10) || 1);
  const cacheKey = `toonily_list_${type}_${pageNum}_${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const slugQ = q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const candidateUrls = q
    ? [
        ...(slugQ ? [`${base}/search/${encodeURIComponent(slugQ)}/`] : []),
        `${base}/?s=${encodeURIComponent(q)}&post_type=wp-manga`,
        `${base}/?s=${encodeURIComponent(q)}&post_type=wp-manga&m_orderby=relevance`,
      ]
    : type === 'latest'
      ? [
          pageNum > 1 ? `${base}/webtoons/page/${pageNum}/?m_orderby=latest` : `${base}/webtoons/?m_orderby=latest`,
          `${base}/webtoon/?m_orderby=latest`,
          `${base}/`,
        ]
      : [
          pageNum > 1 ? `${base}/webtoons/page/${pageNum}/?m_orderby=views` : `${base}/webtoons/?m_orderby=views`,
          `${base}/webtoons/?m_orderby=trending`,
          `${base}/webtoon/?m_orderby=views`,
          `${base}/`,
        ];

  let cloudflareBlocked = false;
  let lastStatus = 0;
  let lastError = '';

  for (const targetUrl of candidateUrls) {
    if (!isAllowedToonilyUrl(targetUrl)) continue;
    try {
      const res = await fetchWithTimeout(targetUrl, { headers: TOONILY_HEADERS }, 9000);
      lastStatus = res.status;
      const html = await res.text().catch(() => '');
      if (isBlockedHtml(html, res.status)) {
        cloudflareBlocked = true;
        lastError = `Toonily requested Cloudflare browser verification (HTTP ${res.status}). Open Toonily in WebView to unlock.`;
        continue;
      }
      if (!res.ok) {
        lastError = `Toonily returned HTTP ${res.status}`;
        continue;
      }
      const items = parseToonilyListingHtml(html, base);
      if (items.length > 0) {
        const result = {
          items,
          sourceId: 'toonily',
          sourceName: 'Toonily',
          sourceUrl: targetUrl,
          cloudflareBlocked: false,
          error: null,
          code: 'ok',
        };
        setCache(cacheKey, result);
        return result;
      }
    } catch (err) {
      lastError = err?.message || 'Toonily request failed';
    }
  }

  return {
    items: [],
    sourceId: 'toonily',
    sourceName: 'Toonily',
    sourceUrl: candidateUrls[0] || base,
    cloudflareBlocked,
    httpStatus: lastStatus,
    error: lastError || (q ? `No Toonily titles matched "${q}".` : 'Toonily returned no items.'),
    code: cloudflareBlocked ? 'cloudflare_blocked' : 'empty',
  };
}

/**
 * Fetch Toonily series details & complete chapter list (HTML + /ajax/chapters/ + admin-ajax.php).
 */
export async function getToonilyDetails(mangaIdOrUrl, bypassCache = false, baseOverride = '') {
  const seriesUrl = resolveToonilySeriesUrl(mangaIdOrUrl, baseOverride);
  if (!seriesUrl || !isAllowedToonilyUrl(seriesUrl)) return null;
  const cacheKey = `toonily_det_${seriesUrl}`;
  if (!bypassCache) {
    const cached = getCached(cacheKey);
    if (cached) return cached;
  }

  const base = getEffectiveBaseUrl(baseOverride);
  const ref = extractToonilySeriesRef(seriesUrl);
  const fallbackTitle = cleanTitle(ref.slug.replace(/[-_]+/g, ' ')) || 'Toonily Webtoon';
  const idOut = String(mangaIdOrUrl || '').startsWith('toonily:') ? String(mangaIdOrUrl) : `toonily:${ref.token || ref.slug}`;

  try {
    const res = await fetchWithTimeout(seriesUrl, { headers: TOONILY_HEADERS }, 9000);
    const html = await res.text().catch(() => '');
    if (isBlockedHtml(html, res.status)) {
      return {
        id: idOut,
        title: fallbackTitle,
        englishTitle: fallbackTitle,
        coverUrl: getFallbackCover(fallbackTitle),
        sourceName: 'Toonily',
        homeUrl: base,
        mangaUrl: seriesUrl,
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: true,
        error: `Toonily requested Cloudflare verification (HTTP ${res.status}). Open Toonily in WebView to unlock.`,
      };
    }
    if (!res.ok) {
      return {
        id: idOut,
        title: fallbackTitle,
        englishTitle: fallbackTitle,
        coverUrl: getFallbackCover(fallbackTitle),
        sourceName: 'Toonily',
        homeUrl: base,
        mangaUrl: seriesUrl,
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
        chapters: [],
        totalChapters: 0,
        cloudflareBlocked: false,
        error: `Toonily returned HTTP ${res.status}`,
      };
    }

    const details = parseToonilyDetailsHtml(html, seriesUrl, idOut);
    if (!details) return null;

    if (details.chapters.length === 0) {
      // Madara WordPress /ajax/chapters/ endpoint
      const ajaxUrl = `${seriesUrl.replace(/\/+$/, '')}/ajax/chapters/`;
      try {
        const ajaxRes = await fetchWithTimeout(ajaxUrl, {
          method: 'POST',
          headers: { ...TOONILY_HEADERS, 'X-Requested-With': 'XMLHttpRequest', 'Referer': seriesUrl },
        }, 6000);
        if (ajaxRes.ok) {
          const ajaxHtml = await ajaxRes.text();
          details.chapters = extractToonilyChaptersFromHtml(ajaxHtml, seriesUrl, ref.token || ref.slug);
          details.totalChapters = details.chapters.length;
          details.latestChapter = details.chapters[0]?.chapter || null;
        }
      } catch {}
    }

    if (details.chapters.length === 0 && details.postId) {
      // Classic WP Madara admin-ajax.php chapter fetch fallback
      try {
        const adminAjaxRes = await fetchWithTimeout(`${base}/wp-admin/admin-ajax.php`, {
          method: 'POST',
          headers: {
            ...TOONILY_HEADERS,
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            'Referer': seriesUrl,
          },
          body: `action=manga_get_chapters&manga=${encodeURIComponent(details.postId)}`,
        }, 6000);
        if (adminAjaxRes.ok) {
          const ajaxHtml = await adminAjaxRes.text();
          details.chapters = extractToonilyChaptersFromHtml(ajaxHtml, seriesUrl, ref.token || ref.slug);
          details.totalChapters = details.chapters.length;
          details.latestChapter = details.chapters[0]?.chapter || null;
        }
      } catch {}
    }

    if (details.chapters.length > 0) {
      setCache(cacheKey, details);
    }
    return details;
  } catch (err) {
    return {
      id: idOut,
      title: fallbackTitle,
      englishTitle: fallbackTitle,
      coverUrl: getFallbackCover(fallbackTitle),
      sourceName: 'Toonily',
      homeUrl: base,
      mangaUrl: seriesUrl,
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
      chapters: [],
      totalChapters: 0,
      cloudflareBlocked: false,
      error: err?.message || 'Failed to reach Toonily',
    };
  }
}

/**
 * Fetch Toonily chapter panel pages with Cloudflare awareness.
 */
export async function getToonilyChapterPages(chapterIdOrUrl, mangaId = '', chNum = '1', baseOverride = '') {
  const chapterUrl = resolveToonilyChapterUrl(chapterIdOrUrl, mangaId, chNum, baseOverride);
  if (!chapterUrl || !isAllowedToonilyUrl(chapterUrl)) {
    return { chapterId: chapterIdOrUrl, totalPages: 0, pages: [], warning: 'Invalid Toonily chapter URL.' };
  }
  const cacheKey = `toonily_ch_${chapterUrl}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetchWithTimeout(chapterUrl, { headers: TOONILY_HEADERS }, 9000);
    const html = await res.text().catch(() => '');
    if (isBlockedHtml(html, res.status)) {
      return {
        chapterId: chapterIdOrUrl,
        totalPages: 0,
        pages: [],
        sourceUrl: chapterUrl,
        cloudflareBlocked: true,
        warning: `Toonily requested Cloudflare verification (HTTP ${res.status}). Open in WebView to unlock.`,
      };
    }
    if (!res.ok) {
      return {
        chapterId: chapterIdOrUrl,
        totalPages: 0,
        pages: [],
        sourceUrl: chapterUrl,
        cloudflareBlocked: false,
        warning: `Toonily returned HTTP ${res.status}`,
      };
    }

    const pages = parseToonilyChapterPagesHtml(html, chapterUrl, chapterIdOrUrl);
    if (pages.length > 0) {
      const result = { chapterId: chapterIdOrUrl, totalPages: pages.length, pages, sourceUrl: chapterUrl, cloudflareBlocked: false };
      setCache(cacheKey, result);
      return result;
    }

    return {
      chapterId: chapterIdOrUrl,
      totalPages: 0,
      pages: [],
      sourceUrl: chapterUrl,
      cloudflareBlocked: false,
      warning: 'No chapter images found on this Toonily chapter page.',
    };
  } catch (err) {
    return {
      chapterId: chapterIdOrUrl,
      totalPages: 0,
      pages: [],
      sourceUrl: chapterUrl,
      cloudflareBlocked: false,
      warning: err?.message || 'Toonily chapter request failed.',
    };
  }
}
