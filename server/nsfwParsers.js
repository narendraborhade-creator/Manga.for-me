/**
 * Shared Isomorphic 18+ NSFW HTML/JSON Scrapers & Parsers (Browser + Node + Netlify).
 * Zero Node-only imports so Vite, Android WebView, and Netlify/Node servers share one parser suite.
 */

import { cleanTitle, decodeHtml, deduplicateChapters, getFallbackCover } from './htmlUtils.js';

export function isSameSiteDomain(expectedUrl = '', finalUrl = '') {
  try {
    const a = new URL(expectedUrl).hostname.replace(/^www\./, '').toLowerCase();
    const b = new URL(finalUrl || expectedUrl).hostname.replace(/^www\./, '').toLowerCase();
    if (!a || !b || a === b || b.endsWith(`.${a}`) || a.endsWith(`.${b}`)) return true;
    const rootA = a.split('.').slice(-2).join('.');
    const rootB = b.split('.').slice(-2).join('.');
    return rootA === rootB;
  } catch {
    return true;
  }
}

export function toBase64UrlIso(str) {
  const s = String(str || '');
  try {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

export function fromBase64UrlIso(b64) {
  if (!b64) return '';
  try {
    const clean = String(b64).replace(/-/g, '+').replace(/_/g, '/');
    const padded = clean + '==='.slice((clean.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

export function makeExtMangaId(homeUrl, mangaUrl) {
  return `ext:${toBase64UrlIso(homeUrl)}:${toBase64UrlIso(mangaUrl)}`;
}

export function makeExtChapterId(homeUrl, chapterUrl) {
  return `ext_ch:${toBase64UrlIso(homeUrl)}:${toBase64UrlIso(chapterUrl)}`;
}

export function resolveIsoUrl(rawUrl, baseUrl = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = decodeHtml(rawUrl).trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:') || trimmed.startsWith('#')) {
    return '';
  }
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return '';
  }
}

function isGarbageImageUrl(urlStr = '') {
  const lower = String(urlStr || '').toLowerCase();
  if (!lower || lower.startsWith('data:') || lower.startsWith('blob:')) return true;
  if (/^https?:\/\/[^/]+\/https?:\/+/i.test(lower) || /oast\.me|pentest[-_]?ssrf/i.test(lower)) return true;
  if (
    lower.includes('logo') ||
    lower.includes('favicon') ||
    lower.includes('avatar') ||
    lower.includes('spinner') ||
    lower.includes('loading') ||
    lower.includes('search-loading') ||
    lower.includes('1x1') ||
    lower.includes('gravatar.com') ||
    lower.includes('whos.amung.us') ||
    lower.includes('histats.com') ||
    lower.includes('statcounter.com') ||
    lower.includes('doubleclick.net') ||
    lower.includes('googlesyndication') ||
    lower.includes('/themes/') ||
    lower.includes('/ads/') ||
    lower.includes('adtng.com') ||
    lower.endsWith('.mp4') ||
    /\/images\/(?:404\.jpg|jp|en|cn|kr|es|fr|ru|flag|manhwa18|manga18)\.png$/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function isBadTitle(t = '') {
  const lower = String(t || '').trim().toLowerCase();
  return lower.length < 2
    || /^(home|login|register|sign in|read more|next|prev|previous|menu|search|logo|discord|bookmarks?|doujinshi|manga|18\+)$/i.test(lower)
    || /^(?:chap(?:ter)?|ep(?:isode)?|ch\.?|vol\.?)\s*\d+(?:[.-]\d+)?$/i.test(lower)
    || /pentest[\s_-]*ssrf/i.test(lower);
}

/**
 * Extract the best non-placeholder image URL from an <img ...> tag or attributes string.
 * Checks lazy-loading attributes strictly in priority order before falling back to src,
 * so placeholder `src="data:image/..."` attributes appearing earlier in the tag never mask `data-src`.
 */
export function extractBestImgUrlFromTag(tagOrAttrs = '', baseUrl = '') {
  const attrs = String(tagOrAttrs || '');
  const attrPriority = ['data-src', 'data-lazy-src', 'data-original', 'data-cfsrc', 'data-echo'];
  const candidates = [];
  for (const attr of attrPriority) {
    const m = attrs.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
    if (m?.[1]) candidates.push(m[1]);
  }
  for (const ssAttr of ['data-srcset', 'srcset']) {
    const m = attrs.match(new RegExp(`\\b${ssAttr}=["']([^"']+)["']`, 'i'));
    if (m?.[1]) {
      const first = m[1].split(',')[0]?.trim().split(/\s+/)[0];
      if (first) candidates.push(first);
    }
  }
  const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
  if (srcMatch?.[1]) candidates.push(srcMatch[1]);

  for (const raw of candidates) {
    const trimmed = String(raw || '').trim();
    if (!trimmed || /^data:/i.test(trimmed) || /^blob:/i.test(trimmed)) continue;
    const resolved = baseUrl
      ? resolveIsoUrl(trimmed, baseUrl)
      : trimmed.replace(/^\/\//, 'https://');
    if (resolved && !isGarbageImageUrl(resolved)) return resolved;
  }
  return '';
}

function extractBestImageFromBlock(blockHtml, baseUrl) {
  // 1. Check <img> tags while skipping site icons / language flags
  for (const m of String(blockHtml || '').matchAll(/<img\b([^>]*)>/gi)) {
    const attrs = m[1] || '';
    if (/\bclass=["'][^"']*\b(?:flag|emoji|avatar|icon|logo)\b/i.test(attrs)) continue;
    const resolved = extractBestImgUrlFromTag(attrs, baseUrl);
    if (resolved) return resolved;
  }
  // 2. Fallback for lazy-bg elements like manhwa18.com (`data-bg="https://..."` / style background-image)
  const bgAttr = blockHtml.match(/\b(?:data-bg|data-background|data-original)=["']([^"']+)["']/i)?.[1];
  if (bgAttr) {
    const resolved = resolveIsoUrl(bgAttr, baseUrl);
    if (resolved && !isGarbageImageUrl(resolved)) return resolved;
  }
  const styleBg = blockHtml.match(/background-image\s*:\s*url\(["']?([^"')]+)["']?\)/i)?.[1];
  if (styleBg) {
    const resolved = resolveIsoUrl(styleBg, baseUrl);
    if (resolved && !isGarbageImageUrl(resolved)) return resolved;
  }
  return '';
}

function extractInertiaDataPage(html = '') {
  const m = String(html || '').match(/id=["']app["'][^>]*\bdata-page=["']([^"']+)["']/i)
    || String(html || '').match(/\bdata-page=["'](\{[^"']+\})["']/i);
  if (!m?.[1]) return null;
  try {
    return JSON.parse(decodeHtml(m[1]));
  } catch {
    return null;
  }
}

export function getNsfwSourceUrls(sourceId = '', baseHome = '', mode = 'popular', query = '') {
  const s = String(sourceId || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  const cleanHome = String(baseHome || '').trim().replace(/\/+$/, '');
  const q = String(query || '').trim();
  const isLatest = mode === 'latest';

  let host = '';
  try { host = new URL(cleanHome).hostname.replace(/^www\./, '').toLowerCase(); } catch {}

  if (host.includes('manga18fx') || s.includes('manga18fx') || s === 'manga18') {
    const base = cleanHome || 'https://manga18fx.com';
    if (q) {
      return {
        primary: [`${base}/search?q=${encodeURIComponent(q)}`],
        page2: [`${base}/search?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return isLatest
      ? { primary: [`${base}/`, `${base}/latest-releases`], page2: [`${base}/?page=2`], referer: `${base}/` }
      : { primary: [`${base}/hot-manga`, `${base}/`], page2: [`${base}/hot-manga?page=2`], referer: `${base}/` };
  }

  if (host === 'manhwa18.com' || s === 'manhwa18') {
    const base = cleanHome || 'https://manhwa18.com';
    if (q) {
      return {
        primary: [`${base}/tim-kiem?q=${encodeURIComponent(q)}`],
        page2: [`${base}/tim-kiem?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return isLatest
      ? { primary: [`${base}/manga-list?sort=update`, `${base}/`], page2: [`${base}/manga-list?sort=update&page=2`], referer: `${base}/` }
      : { primary: [`${base}/manga-list?sort=top`, `${base}/`], page2: [`${base}/manga-list?sort=top&page=2`], referer: `${base}/` };
  }

  if (host.includes('manhwa18.net') || s === 'manhwa18net') {
    const base = cleanHome || 'https://manhwa18.net';
    if (q) {
      return {
        primary: [`${base}/tim-kiem?q=${encodeURIComponent(q)}`],
        page2: [`${base}/tim-kiem?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return {
      primary: [`${base}/`],
      page2: [],
      referer: `${base}/`,
    };
  }

  if (host.includes('manhwa18.cc') || s === 'manhwa18cc') {
    const base = cleanHome || 'https://manhwa18.cc';
    if (q) {
      return {
        primary: [`${base}/search?q=${encodeURIComponent(q)}`],
        page2: [`${base}/search?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return isLatest
      ? { primary: [`${base}/`, `${base}/webtoons`], page2: [`${base}/webtoons/page/2/`], referer: `${base}/` }
      : { primary: [`${base}/`, `${base}/webtoons?m_orderby=views`], page2: [`${base}/webtoons/page/2/?m_orderby=views`], referer: `${base}/` };
  }

  if (host.includes('hentaifox') || s.includes('hentaifox')) {
    const base = cleanHome || 'https://hentaifox.com';
    if (q) {
      return {
        primary: [`${base}/search/?q=${encodeURIComponent(q)}`],
        page2: [`${base}/search/?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return { primary: [`${base}/`], page2: [`${base}/pag/2/`], referer: `${base}/` };
  }

  if (host.includes('asmhentai') || s.includes('asmhentai')) {
    const base = cleanHome || 'https://asmhentai.com';
    if (q) {
      return {
        primary: [`${base}/search/?q=${encodeURIComponent(q)}`],
        page2: [`${base}/search/?q=${encodeURIComponent(q)}&page=2`],
        referer: `${base}/`,
      };
    }
    return isLatest
      ? { primary: [`${base}/`], page2: [`${base}/pag/2/`], referer: `${base}/` }
      : { primary: [`${base}/popular/`, `${base}/`], page2: [`${base}/pag/2/`], referer: `${base}/` };
  }

  if (host.includes('e-hentai') || s.includes('ehentai')) {
    const base = cleanHome || 'https://e-hentai.org';
    if (q) {
      return { primary: [`${base}/?f_search=${encodeURIComponent(q)}`], page2: [], referer: `${base}/` };
    }
    return isLatest
      ? { primary: [`${base}/`], page2: [], referer: `${base}/` }
      : { primary: [`${base}/popular`, `${base}/`], page2: [], referer: `${base}/` };
  }

  if (host.includes('nhentai.to')) {
    const base = cleanHome || 'https://nhentai.to';
    if (q) return { primary: [`${base}/search?q=${encodeURIComponent(q)}`], page2: [`${base}/search?q=${encodeURIComponent(q)}&page=2`], referer: `${base}/` };
    return { primary: isLatest ? [`${base}/`] : [`${base}/popular`, `${base}/`], page2: [`${base}/?page=2`], referer: `${base}/` };
  }

  if (host.includes('nhentai.xxx')) {
    const base = cleanHome || 'https://nhentai.xxx';
    if (q) return { primary: [`${base}/search/?key=${encodeURIComponent(q)}`], page2: [`${base}/search/?key=${encodeURIComponent(q)}&page=2`], referer: `${base}/` };
    return { primary: [`${base}/`], page2: [`${base}/?page=2`], referer: `${base}/` };
  }

  const primary = q
    ? [
        `${cleanHome}/?s=${encodeURIComponent(q)}&post_type=wp-manga`,
        `${cleanHome}/search?q=${encodeURIComponent(q)}`,
        `${cleanHome}/search/?q=${encodeURIComponent(q)}`,
        `${cleanHome}/?s=${encodeURIComponent(q)}`,
      ]
    : isLatest
      ? [`${cleanHome}/manga/?m_orderby=latest`, `${cleanHome}/latest-updates/`, `${cleanHome}/latest`, `${cleanHome}/`]
      : [`${cleanHome}/manga/?m_orderby=views`, `${cleanHome}/popular`, `${cleanHome}/`];
  return { primary, page2: [], referer: `${cleanHome}/` };
}

/**
 * Unified HTML & Inertia listing parser across all NSFW sources.
 */
export function parseNsfwListingHtml(html = '', baseHome = '', sourceMeta = {}, options = {}) {
  if (!html || typeof html !== 'string') return [];
  const cleanHome = String(baseHome || sourceMeta?.homeUrl || '').trim().replace(/\/+$/, '');
  const limit = Number(options.limit) || 40;
  const wrapCover = typeof options.wrapCover === 'function' ? options.wrapCover : (u => u);
  let baseHost = '';
  try { baseHost = new URL(cleanHome).hostname.replace(/^www\./, '').toLowerCase(); } catch { return []; }

  const sourceName = sourceMeta?.name || baseHost;
  const items = [];
  const seenKeys = new Set();

  // 1. Inertia JSON (manhwa18.net)
  const inertia = extractInertiaDataPage(html);
  if (inertia?.props) {
    const p = inertia.props;
    const isLatestFeed = options?.mode === 'latest';
    const combinedPools = [
      ...(Array.isArray(p?.mangas?.data) ? p.mangas.data : []),
      ...(Array.isArray(p?.mangas) ? p.mangas : []),
      ...(isLatestFeed
        ? [
            ...(Array.isArray(p?.latestManhwaMain) ? p.latestManhwaMain : []),
            ...(Array.isArray(p?.latestUncensored) ? p.latestUncensored : []),
            ...(Array.isArray(p?.latest) ? p.latest : []),
            ...(Array.isArray(p?.popularManga) ? p.popularManga : []),
          ]
        : [
            ...(Array.isArray(p?.popularManga) ? p.popularManga : []),
            ...(Array.isArray(p?.popular) ? p.popular : []),
            ...(Array.isArray(p?.latestManhwaMain) ? p.latestManhwaMain : []),
            ...(Array.isArray(p?.latestUncensored) ? p.latestUncensored : []),
          ]),
    ];
    if (combinedPools.length > 0) {
      for (const m of combinedPools) {
        if (items.length >= limit) break;
        const slug = String(m?.slug || '').trim();
        const title = cleanTitle(decodeHtml(String(m?.name || m?.title || slug.replace(/[-_]+/g, ' '))));
        if (!slug || !title || isBadTitle(title) || isBadTitle(slug)) continue;
        const mangaUrl = `${cleanHome}/manga/${slug}`;
        if (seenKeys.has(mangaUrl)) continue;
        const rawCover = resolveIsoUrl(m?.cover_url || m?.thumb_url || m?.cover_image?.src || '', cleanHome);
        if (rawCover && isGarbageImageUrl(rawCover)) continue;
        seenKeys.add(mangaUrl);
        const latestCh = Array.isArray(m?.latest_chapters) && m.latest_chapters[0]
          ? (m.latest_chapters[0].name || m.latest_chapters[0].slug || null)
          : (m?.latest_chapter?.name || m?.latest_chapter?.slug || null);
        items.push({
          id: makeExtMangaId(cleanHome, mangaUrl),
          rawId: slug,
          title,
          englishTitle: title,
          coverUrl: rawCover ? wrapCover(rawCover) : getFallbackCover(title),
          rawCoverUrl: rawCover,
          sourceName,
          homeUrl: cleanHome,
          mangaUrl,
          status: m?.status_id === 1 ? 'Completed' : 'Ongoing',
          latestChapter: latestCh,
          score: m?.rating_average ? String(m.rating_average) : '9.2',
          tags: ['18+ Adult', 'Manhwa', sourceName],
          contentWarning: 'CONTENT_WARNING_NSFW',
          isNsfw: true,
        });
      }
      if (items.length > 0) return items;
    }
  }

  // 2. E-Hentai table / thumbnail view
  if (baseHost.includes('e-hentai.org')) {
    const rowBlocks = html.split(/<tr[^>]*>\s*<td[^>]+class=["'][^"']*gl1c/i).slice(1);
    for (const rawRow of rowBlocks) {
      if (items.length >= limit) break;
      const row = rawRow.slice(0, 4000);
      const hrefMatch = row.match(/<a[^>]+href=["'](https:\/\/e-hentai\.org\/g\/\d+\/[a-f0-9]+\/?)["']/i);
      const glinkMatch = row.match(/<div[^>]+class=["'][^"']*glink[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      if (!hrefMatch || !glinkMatch) continue;
      const mangaUrl = hrefMatch[1];
      if (seenKeys.has(mangaUrl)) continue;
      seenKeys.add(mangaUrl);
      const title = cleanTitle(decodeHtml(glinkMatch[1].replace(/<[^>]+>/g, ' ').trim()));
      const imgMatch = row.match(/<div[^>]+class=["'][^"']*glthumb[^"']*["'][^>]*>[\s\S]*?<img[^>]+(?:data-src|src)=["']([^"']+)["']/i)
        || row.match(/<img[^>]+src=["'](https:\/\/ehgt\.org\/[^"']+)["']/i);
      const rawCover = resolveIsoUrl(imgMatch?.[1] || '', cleanHome);
      items.push({
        id: makeExtMangaId(cleanHome, mangaUrl),
        title: title || 'E-Hentai Gallery',
        englishTitle: title || 'E-Hentai Gallery',
        coverUrl: rawCover ? wrapCover(rawCover) : getFallbackCover(title),
        rawCoverUrl: rawCover,
        sourceName: sourceMeta?.name || 'E-Hentai',
        homeUrl: cleanHome,
        mangaUrl,
        status: 'Completed',
        totalChapters: 1,
        tags: ['18+ Adult', 'Doujinshi', 'E-Hentai'],
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
      });
    }
    if (items.length > 0) return items;
  }

  // 3. Manga18fx fast-path (preserves native m18: slugs)
  if (baseHost.includes('manga18fx.com')) {
    const mBlocks = html.split(/<div\s+class=["'][^"']*(?:bsx-item|page-item-detail|page-item|bixbox)[^"']*["']/i).slice(1);
    for (const rawBlock of mBlocks) {
      if (items.length >= limit) break;
      const block = rawBlock.slice(0, 2200);
      const hrefM = block.match(/<a[^>]+href=["'](?:https?:\/\/(?:www\.)?manga18fx\.com)?\/manga\/([^"#?/]+)\/?["']([^>]*)>([\s\S]{0,400}?)<\/a>/i);
      if (!hrefM) continue;
      const slug = hrefM[1];
      if (!slug || seenKeys.has(slug)) continue;
      seenKeys.add(slug);
      const rawCover = extractBestImageFromBlock(block, cleanHome);
      const titleAttr = hrefM[2]?.match(/\btitle=["']([^"']+)["']/i)?.[1];
      const hMatch = block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
      const title = cleanTitle(decodeHtml((hMatch?.[1] || titleAttr || slug.replace(/-/g, ' ')).replace(/<[^>]+>/g, ' ').trim()));
      if (!title) continue;
      items.push({
        id: `m18:${slug}`,
        rawId: slug,
        title,
        englishTitle: title,
        coverUrl: rawCover ? wrapCover(rawCover) : getFallbackCover(title),
        rawCoverUrl: rawCover,
        sourceName: 'Manga18fx',
        homeUrl: 'https://manga18fx.com',
        mangaUrl: `https://manga18fx.com/manga/${slug}`,
        status: 'Ongoing',
        score: '9.5',
        tags: ['18+ Adult', 'Manhwa', 'Webtoon'],
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
      });
    }
    if (items.length > 0) return items;
  }

  const isInvalidNavUrl = (urlStr) => {
    try {
      const u = new URL(urlStr);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      if (!host.endsWith(baseHost)) return true;
      const p = u.pathname.toLowerCase();
      if (!p || p === '/') return true;
      if (/^\/(?:search|popular|recent|random|top|latest|explore|browse|filter)(?:\/|$)/i.test(p)) {
        return true;
      }
      if (/\/(genre|genres|tag|tags|author|authors|artist|artists|language|parody|character|category|login|register|signup|wp-admin|wp-login|wp-content|wp-json|privacy|dmca|contact|terms|about|faq|user|account|bookmarks|history|discord|donate|shop|cart|feed|rss|page\/\d+\/?$)/i.test(p)) {
        return true;
      }
      if (/\.(css|js|png|jpe?g|webp|gif|svg|ico|xml|json)$/i.test(p)) return true;
      return false;
    } catch {
      return true;
    }
  };

  const pushCandidate = (href, blockHtml, rawTitleCandidate, forcedCover = '') => {
    if (items.length >= limit) return;
    const mangaUrl = resolveIsoUrl(href, cleanHome);
    if (!mangaUrl || isInvalidNavUrl(mangaUrl)) return;
    if (/\/chapter[-_]?\d+/i.test(mangaUrl) && !/\/(?:manga|webtoon)\/[^/]+\/?$/i.test(mangaUrl)) return;
    const canonical = mangaUrl.replace(/\/+$/, '');
    if (seenKeys.has(canonical)) return;

    const rawCover = forcedCover || extractBestImageFromBlock(blockHtml, cleanHome);
    if (!rawCover) return;

    const slugTitle = canonical.split('/').pop()?.replace(/[-_]+/g, ' ') || '';
    const altMatch = blockHtml.match(/<img[^>]+alt=["']([^"']+)["']/i)?.[1];
    const chosenTitle = [rawTitleCandidate, altMatch, slugTitle].find(t => t && !isBadTitle(String(t).replace(/<[^>]+>/g, ' ').trim()));
    if (!chosenTitle) return;
    const title = cleanTitle(decodeHtml(String(chosenTitle).replace(/<[^>]+>/g, ' ').trim()));
    if (isBadTitle(title)) return;

    seenKeys.add(canonical);
    items.push({
      id: makeExtMangaId(cleanHome, mangaUrl),
      title,
      englishTitle: title,
      coverUrl: wrapCover(rawCover),
      rawCoverUrl: rawCover,
      sourceName,
      homeUrl: cleanHome,
      mangaUrl,
      status: /completed/i.test(blockHtml) ? 'Completed' : 'Ongoing',
      score: '9.2',
      tags: ['18+ Adult', sourceName],
      contentWarning: 'CONTENT_WARNING_NSFW',
      isNsfw: true,
    });
  };

  // 4. Unified container card pass (Manhwa18.com .thumb-item-flow, HentaiFox .thumb, AsmHentai .preview_item, nhentai.xxx .gallery_item, nhentai .gallery, Madara .bsx/.page-item-detail)
  const cardSelectorRegex = baseHost.includes('hentaifox')
    ? /<div[^>]+class=["'][^"']*\bthumb\b[^"']*["'][^>]*>/i
    : /<div[^>]+class=["'][^"']*(?:thumb-item-flow|preview_item|gallery_item|page-item-detail|c-tabs-item__content|bsx\b|manga-item|book-item|itemupdate|series-card|gallery\b)[^"']*["'][^>]*>|<article\b[^>]*>/i;
  const cardBlocks = html.split(cardSelectorRegex).slice(1);

  for (const rawBlock of cardBlocks) {
    if (items.length >= limit) break;
    const cleanRawBlock = rawBlock.split(/<(?:footer\b|nav\b|section[^>]+(?:id=["']footer["']|class=["'][^"']*pagination)|div[^>]+(?:id=["']footer["']|class=["'][^"']*pagination)|ul[^>]+class=["'][^"']*pagination)/i)[0] || rawBlock;
    const block = cleanRawBlock.slice(0, 2800);
    const links = [...block.matchAll(/<a\b[^>]*href=["']([^"']+)["']([^>]*)>([\s\S]{0,2000}?)<\/a>/gi)];
    const preferredLink =
      links.find(l => /\/(?:manga|series|comic|webtoon|manhwa|doujin|book|title|gallery|g)\//i.test(l[1])) ||
      links.find(l => !/\/(?:chapter|category|tag|language)\b/i.test(l[1]) && !isInvalidNavUrl(resolveIsoUrl(l[1], cleanHome))) ||
      links[0];
    if (!preferredLink) continue;

    // For HentaiFox/AsmHentai/Manhwa18.com prefer explicit title links/headings (.g_title / .series-title / .post-title) before generic headings (.g_cat)
    const cleanCandidate = (raw) => {
      const stripped = decodeHtml(String(raw || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      return stripped && !isBadTitle(stripped) ? stripped : '';
    };
    const captionTitleLink = links.find(l => {
      const txt = l[3]?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || '';
      return /\/(?:g|gallery|manga|webtoon)\//i.test(l[1])
        && !/\/(?:chap(?:ter)?|ep(?:isode)?|ch)[-_]?\d/i.test(l[1])
        && txt.length > 2
        && !/^\d+$/.test(txt)
        && !isBadTitle(txt);
    });
    const explicitHeadingMatch = block.match(/<h[1-5][^>]+class=["'][^"']*(?:g_title|series-title|post-title|manga-name|title)[^"']*["'][^>]*>([\s\S]*?)<\/h[1-5]>/i);
    const captionDivMatch = block.match(/<div[^>]+class=["'][^"']*(?:series-title|g_title|post-title)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const headingMatch = explicitHeadingMatch || captionDivMatch || block.match(/<h[1-5][^>]*>([\s\S]*?)<\/h[1-5]>/i);
    const titleAttrMatch = preferredLink[2]?.match(/\btitle=["']([^"']+)["']/i);
    const rawTitleCandidate =
      cleanCandidate(explicitHeadingMatch?.[1]) ||
      cleanCandidate(captionTitleLink?.[3]) ||
      cleanCandidate(captionDivMatch?.[1]) ||
      cleanCandidate(titleAttrMatch?.[1]) ||
      cleanCandidate(headingMatch?.[1]) ||
      cleanCandidate(preferredLink[3]);

    pushCandidate(preferredLink[1], block, rawTitleCandidate);
  }

  // 5. Fallback anchor+image pass if structural containers matched < 3 items
  if (items.length < 3) {
    for (const m of html.matchAll(/<a\b([^>]*href=["']([^"']+)["'][^>]*)>([\s\S]{0,1200}?<img\b[^>]*>[\s\S]{0,400}?)<\/a>/gi)) {
      if (items.length >= limit) break;
      const attrs = m[1] || '';
      const href = m[2] || '';
      const inner = m[3] || '';
      const titleAttrMatch = attrs.match(/\btitle=["']([^"']+)["']/i);
      const capText = inner.match(/<div[^>]+class=["'][^"']*caption[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || inner.replace(/<[^>]+>/g, ' ').trim();
      pushCandidate(href, inner, titleAttrMatch?.[1] || capText);
    }
  }

  return items;
}

/**
 * Parse detail metadata & chapters (supports Inertia manhwa18.net & gallery sources: HentaiFox, AsmHentai, nhentai.to/xxx, E-Hentai)
 */
export function parseNsfwGalleryOrInertiaDetails(html = '', targetUrl = '', mangaId = '', wrapCover = u => u) {
  if (!html || typeof html !== 'string') return null;
  let origin = '';
  try { origin = new URL(targetUrl).origin; } catch { return null; }
  const lowerUrl = targetUrl.toLowerCase();

  // 1. Manhwa18.net Inertia Detail JSON
  if (lowerUrl.includes('manhwa18.net')) {
    const inertia = extractInertiaDataPage(html);
    const m = inertia?.props?.manga;
    const chs = inertia?.props?.chapters || [];
    if (m) {
      const title = cleanTitle(decodeHtml(m.name || m.title || 'Manhwa18.net'));
      const rawCover = resolveIsoUrl(m.cover_url || m.thumb_url || '', origin);
      const chapters = deduplicateChapters(chs.map((c, idx) => ({
        id: makeExtChapterId(origin, `${origin}/manga/${m.slug}/${c.slug}`),
        chapter: String(c.slug?.match(/([0-9]+(?:\.[0-9]+)?)/)?.[1] || c.order || (chs.length - idx)),
        title: c.name || `Chapter ${chs.length - idx}`,
      })));
      return {
        id: mangaId,
        title,
        englishTitle: title,
        coverUrl: rawCover ? wrapCover(rawCover) : getFallbackCover(title),
        rawCoverUrl: rawCover,
        description: decodeHtml(String(m.pilot || m.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) || `Read ${title} on Manhwa18.net.`,
        author: 'Manhwa18.net',
        status: m.status_id === 1 ? 'Completed' : 'Ongoing',
        tags: ['18+ Adult', 'Manhwa', 'Manhwa18.net'],
        sourceName: 'Manhwa18.net',
        homeUrl: origin,
        mangaUrl: targetUrl,
        contentWarning: 'CONTENT_WARNING_NSFW',
        isNsfw: true,
        chapters,
        totalChapters: chapters.length,
        latestChapter: chapters[0]?.chapter || null,
      };
    }
  }

  // 2. Single-gallery sites: HentaiFox, AsmHentai, nhentai.to, nhentai.xxx, E-Hentai, IMHentai
  const isGallery = /(?:hentaifox\.com\/gallery\/\d+|asmhentai\.com\/g\/\d+|nhentai\.(?:net|to|xxx)\/g\/\d+|imhentai\.xxx\/gallery\/\d+|e-hentai\.org\/g\/\d+)/i.test(targetUrl);
  if (!isGallery) return null;

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1];
  const rawTitle = (h1Match ? h1Match[1].replace(/<[^>]+>/g, ' ') : ogTitle || 'Gallery').replace(/\s*[|»-]\s*(?:nhentai|HentaiFox|AsmHentai|E-Hentai).*$/i, '').trim();
  const title = cleanTitle(decodeHtml(rawTitle)) || 'Doujin Gallery';

  const rawCover =
    resolveIsoUrl(html.match(/<div[^>]+class=["'][^"']*(?:cover|left_cover|poster)[^"']*["'][^>]*>[\s\S]*?<img[^>]+(?:data-src|src)=["']([^"']+)["']/i)?.[1] || '', origin) ||
    resolveIsoUrl(html.match(/<img[^>]+(?:data-src|src)=["']([^"']*\/(?:cover|thumb)\.[a-z0-9]+)["']/i)?.[1] || '', origin) ||
    resolveIsoUrl(html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '', origin);

  let readUrl = targetUrl;
  const idNum = targetUrl.match(/\/(?:g|gallery)\/(\d+)/i)?.[1] || '';
  if (lowerUrl.includes('hentaifox.com') && idNum) {
    readUrl = `https://hentaifox.com/g/${idNum}/1/`;
  } else if (lowerUrl.includes('asmhentai.com') && idNum) {
    readUrl = `https://asmhentai.com/gallery/${idNum}/1/`;
  } else if (lowerUrl.includes('nhentai.xxx') && idNum) {
    readUrl = `https://nhentai.xxx/g/${idNum}/1/`;
  }

  const pagesInput = html.match(/\b(?:id=["'](?:t_pages|pages)["']|name=["']pages["'])[^>]+value=["'](\d+)["']/i)?.[1]
    || html.match(/(\d+)\s*(?:Pages|pages)/)?.[1];
  const pageLabel = pagesInput ? `Full Gallery (${pagesInput} pages)` : 'Full Gallery';

  let sourceLabel = 'Extension Source';
  try { sourceLabel = new URL(origin).hostname.replace(/^www\./, ''); } catch {}

  return {
    id: mangaId,
    title,
    englishTitle: title,
    coverUrl: rawCover ? wrapCover(rawCover) : getFallbackCover(title),
    rawCoverUrl: rawCover,
    description: `${title} (${pageLabel}).`,
    author: sourceLabel,
    status: 'Completed',
    tags: ['18+ Adult', 'Doujinshi', sourceLabel],
    sourceName: sourceLabel,
    homeUrl: origin,
    mangaUrl: targetUrl,
    contentWarning: 'CONTENT_WARNING_NSFW',
    isNsfw: true,
    chapters: [{ id: makeExtChapterId(origin, readUrl), chapter: '1', title: pageLabel }],
    totalChapters: 1,
    latestChapter: '1',
  };
}

/**
 * Parse full-resolution reader pages for Inertia & Gallery sites (Manhwa18.net, HentaiFox, AsmHentai, nhentai.xxx, nhentai.to)
 */
export function parseNsfwSpecialChapterImages(html = '', targetUrl = '') {
  if (!html || typeof html !== 'string') return [];
  const lowerUrl = targetUrl.toLowerCase();
  let origin = '';
  try { origin = new URL(targetUrl).origin; } catch {}

  // 1. Manhwa18.net Inertia JSON chapterImages / chapterContent
  if (lowerUrl.includes('manhwa18.net')) {
    const inertia = extractInertiaDataPage(html);
    if (inertia?.props) {
      const imgs = [];
      const seen = new Set();
      for (const item of (inertia.props.chapterImages || [])) {
        const src = resolveIsoUrl(typeof item === 'string' ? item : item?.src, origin);
        if (src && !isGarbageImageUrl(src) && !seen.has(src)) {
          seen.add(src);
          imgs.push(src);
        }
      }
      if (imgs.length === 0 && typeof inertia.props.chapterContent === 'string') {
        for (const m of inertia.props.chapterContent.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
          const src = resolveIsoUrl(m[1], origin);
          if (src && !isGarbageImageUrl(src) && !seen.has(src)) {
            seen.add(src);
            imgs.push(src);
          }
        }
      }
      if (imgs.length > 0) return imgs;
    }
  }

  // 2. HentaiFox /g/<id>/1/ & nhentai.xxx /g/<id>/1/ g_th map
  if (lowerUrl.includes('hentaifox.com') || lowerUrl.includes('nhentai.xxx')) {
    const gthMatch = html.match(/g_th\s*=\s*\$\.parseJSON\(\s*'([^']+)'\s*\)/i);
    const dir = html.match(/id=["']image_dir["'][^>]+value=["']([^"']+)["']/i)?.[1];
    const gid = html.match(/id=["']gallery_id["'][^>]+value=["']([^"']+)["']/i)?.[1];
    if (gthMatch?.[1] && dir && gid) {
      try {
        const rawObj = JSON.parse(gthMatch[1]);
        const map = rawObj?.fl && typeof rawObj.fl === 'object' ? rawObj.fl : rawObj;
        const extLookup = { j: 'jpg', p: 'png', g: 'gif', w: 'webp' };
        let cdnHost = '';
        if (lowerUrl.includes('hentaifox.com')) {
          cdnHost = html.match(/https:\/\/i\d*\.hentaifox\.com/i)?.[0] || 'https://i3.hentaifox.com';
        } else {
          const srvId = html.match(/id=["']server_id["'][^>]+value=["']([^"']+)["']/i)?.[1] || '5';
          cdnHost = html.match(/https:\/\/i\d*\.nhentaimg\.com/i)?.[0] || `https://i${srvId}.nhentaimg.com`;
        }
        const entries = Object.entries(map)
          .sort((a, b) => (parseInt(a[0], 10) || 0) - (parseInt(b[0], 10) || 0));
        if (entries.length > 0) {
          return entries.map(([pageNo, meta]) => {
            const typeCode = String(meta || 'j').split(',')[0].trim().toLowerCase();
            const ext = extLookup[typeCode] || 'jpg';
            return `${cdnHost}/${dir}/${gid}/${pageNo}.${ext}`;
          });
        }
      } catch {}
    }
  }

  // 3. AsmHentai /gallery/<id>/1/ (uses hidden gallery_id, image_dir, pages + #fimg host/ext)
  if (lowerUrl.includes('asmhentai.com')) {
    const dir = html.match(/id=["']image_dir["'][^>]+value=["']([^"']+)["']/i)?.[1];
    const gid = html.match(/id=["']gallery_id["'][^>]+value=["']([^"']+)["']/i)?.[1];
    const pages = parseInt(html.match(/id=["']pages["'][^>]+value=["'](\d+)["']/i)?.[1] || '0', 10);
    const sampleImg = html.match(/id=["']fimg["'][^>]+(?:data-src|src)=["']([^"']+)["']/i)?.[1] || '';
    const ext = sampleImg.match(/\.([a-z0-9]+)(?:\?|$)/i)?.[1] || 'jpg';
    if (dir && gid && pages > 0) {
      return Array.from({ length: Math.min(pages, 400) }, (_, idx) => `https://images.asmhentai.com/${dir}/${gid}/${idx + 1}.${ext}`);
    }
  }

  // 4. nhentai.to /g/<id>/ (lists all 1t.ext..Nt.ext thumbnails directly on gallery page)
  if (lowerUrl.includes('nhentai.to') || lowerUrl.includes('nhentai.net')) {
    const imgs = [];
    const seen = new Set();
    for (const m of html.matchAll(/(?:https?:)?\/\/supercdn\.site\/galleries\/(\d+)\/(\d+)t\.([a-z0-9]+)/gi)) {
      const fullUrl = `https://supercdn.site/galleries/${m[1]}/${m[2]}.${m[3]}`;
      if (!seen.has(fullUrl)) {
        seen.add(fullUrl);
        imgs.push(fullUrl);
      }
    }
    if (imgs.length > 0) return imgs;
  }

  return [];
}

export function extractEHentaiPageLinks(galleryHtml = '') {
  const seen = new Set();
  const links = [];
  for (const m of String(galleryHtml || '').matchAll(/https:\/\/e-hentai\.org\/s\/[a-f0-9]+\/\d+-\d+/gi)) {
    if (!seen.has(m[0])) {
      seen.add(m[0]);
      links.push(m[0]);
    }
  }
  return links;
}

export function extractEHentaiReaderImg(pageHtml = '') {
  return String(pageHtml || '').match(/<img[^>]+id=["']img["'][^>]+src=["']([^"']+)["']/i)?.[1] || '';
}

/**
 * Shared isomorphic extractor for extension chapter lists (supports Madara, MangaStream, Manhwa18.com /chap-N, etc.).
 */
export function extractGenericChapterLinksFromHtml(sourceHtml = '', options = {}) {
  const {
    targetUrl = '',
    homeUrl = '',
    isFragment = false,
    resolveUrl = null,
    formatTitle = null,
    makeChapterId = null,
  } = options;
  if (!sourceHtml || !targetUrl) return [];

  let targetHost = '';
  try {
    targetHost = new URL(targetUrl).hostname.replace(/^www\./, '').toLowerCase();
  } catch {}
  const targetSeriesMatch = targetUrl.match(/\/(?:manga|series|comic|webtoon|manhwa|title)\/([^/?#]+)/i);
  const targetSeriesSlug = targetSeriesMatch ? targetSeriesMatch[1].toLowerCase() : '';

  const scanHtml = (scopeHtml) => {
    const found = [];
    const seenUrls = new Set();
    const linkRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;

    for (const m of String(scopeHtml || '').matchAll(linkRegex)) {
      const chUrl = typeof resolveUrl === 'function'
        ? resolveUrl(m[1], targetUrl)
        : resolveIsoUrl(m[1], targetUrl);
      if (!chUrl || seenUrls.has(chUrl)) continue;

      try {
        const uHost = new URL(chUrl).hostname.replace(/^www\./, '').toLowerCase();
        if (targetHost && !uHost.endsWith(targetHost)) continue;
      } catch {
        continue;
      }

      if (chUrl.replace(/\/+$/, '') === targetUrl.replace(/\/+$/, '')) continue;
      if (/\/(?:genre|tag|author|artist|login|register|wp-admin|wp-login|user|comment)/i.test(chUrl)) continue;

      if (targetSeriesSlug) {
        const chSeriesMatch = chUrl.match(/\/(?:manga|series|comic|webtoon|manhwa|title)\/([^/?#]+)\//i);
        if (chSeriesMatch && chSeriesMatch[1].toLowerCase() !== targetSeriesSlug) continue;
      }

      const rawText = decodeHtml(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      const cleanedText = rawText
        .replace(/\s+(?:\d[\d,.]*(?:\s*[kKmM])?)\s+views?(?:\s*[-–|]\s*[^-\n]{3,25})?$/i, '')
        .trim();
      const looksLikeChapter = /(?:chapter|chap[-_/]|ch[-_/]|\/c[0-9]|ep[-_]|\/read\/|\/view\/|\/g\/\d+\/\d+)/i.test(chUrl)
        || /\b(?:chapter|chap\.?|ch\.?|ep\.?|episode)\s*[0-9]+/i.test(cleanedText);
      if (!looksLikeChapter) continue;

      seenUrls.add(chUrl);
      const numMatch = cleanedText.match(/(?:chapter|chap\.?|ch\.?|ep\.?|episode)\s*([0-9]+(?:\.[0-9]+)?)/i)
        || chUrl.match(/(?:chapter|chap|ch|ep)[-_]?([0-9]+(?:\.[0-9]+)?)/i)
        || chUrl.match(/\/c([0-9]+(?:\.[0-9]+)?)/i);
      const chNum = numMatch ? numMatch[1] : String(found.length + 1);
      const chTitle = typeof formatTitle === 'function' ? formatTitle(cleanedText, chNum) : cleanedText;

      found.push({
        id: typeof makeChapterId === 'function'
          ? makeChapterId(homeUrl || targetUrl, chUrl)
          : makeExtChapterId(homeUrl || targetUrl, chUrl),
        chapter: chNum,
        title: chTitle,
      });
    }
    return found;
  };

  if (!isFragment) {
    const containerMatch = sourceHtml.match(/<ul[^>]+class=["'][^"']*(?:row-content-chapter|list-chapters)[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)
      || sourceHtml.match(/<div[^>]+class=["'][^"']*(?:listing-chapters_wrap|version-chap|eplister|chapter-list|chapters-list)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)
      || sourceHtml.match(/<div[^>]+id=["']chapterlist["'][^>]*>([\s\S]*?)<\/div>/i);
    if (containerMatch && /<a\b/i.test(containerMatch[1])) {
      const scoped = scanHtml(containerMatch[1]);
      if (scoped.length > 0) return scoped;
    }
  }

  return scanHtml(sourceHtml);
}

/**
 * Shared isomorphic extractor for generic manga/extension chapter reader images.
 */
export function extractGenericReaderImagesFromHtml(html = '', options = {}) {
  const { targetUrl = '', resolveUrl = null } = options;
  if (!html || !targetUrl) return [];

  const rawImages = [];
  const seen = new Set();
  const pushImg = (src) => {
    const resolved = typeof resolveUrl === 'function'
      ? resolveUrl(src, targetUrl)
      : resolveIsoUrl(src, targetUrl);
    if (!resolved || resolved.startsWith('data:')) return;
    const lower = resolved.toLowerCase();
    if (isGarbageImageUrl(lower) || lower.includes('banner')) return;
    if (!seen.has(resolved)) {
      seen.add(resolved);
      rawImages.push(resolved);
    }
  };

  const tsMatch = html.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\)/i)
    || html.match(/"images"\s*:\s*(\[[^\]]+\])/i);
  if (tsMatch) {
    for (const um of tsMatch[1].matchAll(/["'](https?:[^"']+\.(?:jpg|jpeg|png|webp|avif|gif)[^"']*)["']/gi)) {
      pushImg(um[1].replace(/\\\//g, '/'));
    }
  }

  if (rawImages.length === 0) {
    const containerMatch = html.match(/<div[^>]+(?:class|id)=["'][^"']*(?:reading-content|readerarea|container-chapter-reader|chapter-content|chapter_content|read-content|page-break|image-container|gdt)[^"']*["'][^>]*>([\s\S]{0,160000})/i);
    const scanFromScope = (scopeHtml, strictFilter) => {
      for (const m of scopeHtml.matchAll(/<img\b[^>]*>/gi)) {
        const src = extractBestImgUrlFromTag(m[0], targetUrl);
        if (!src) continue;
        const looksLikePage = /\.(?:jpg|jpeg|png|webp|avif)/i.test(src)
          || /\/(?:chapter|galleries|manga|comic|webtoon|uploads|media|cdn|images)\//i.test(src);
        if (!strictFilter || looksLikePage) {
          pushImg(src);
        }
      }
    };

    if (containerMatch) {
      const trimmedContainer = containerMatch[1].split(/<(?:footer\b|div[^>]+(?:class=["'][^"']*(?:related-manga|c-comments|chapter-warning|entry-footer)|id=["'](?:comments|footer)["']))/i)[0] || containerMatch[1];
      scanFromScope(trimmedContainer, false);
    }
    if (rawImages.length === 0) {
      scanFromScope(html, true);
    }
  }

  return rawImages;
}
