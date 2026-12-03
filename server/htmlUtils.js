/**
 * Comprehensive HTML Entity Decoder and Title Cleaner for Manga Providers
 */

export function decodeHtml(str) {
  if (!str || typeof str !== 'string') return '';
  let decoded = str
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    // Hex entities like &#x27; or &#X27;
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    // Decimal entities like &#8217; or &#39;
    .replace(/&#([0-9]+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    });

  // Handle double encoded entities like &amp;#x27; or &amp;amp;
  if (decoded.includes('&amp;') || decoded.includes('&#')) {
    decoded = decoded
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&#039;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch {
          return '';
        }
      })
      .replace(/&#([0-9]+);/g, (_, dec) => {
        try {
          return String.fromCodePoint(parseInt(dec, 10));
        } catch {
          return '';
        }
      });
  }
  return decoded;
}

export function isMachineId(str) {
  if (!str || typeof str !== 'string') return false;
  const s = str.trim();
  if (/^01[0-9A-HJKMNP-TV-Z]{24}$/i.test(s)) return true;
  if (/^wc:01[0-9A-HJKMNP-TV-Z]{24}$/i.test(s)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  if (/^(kat|mk|webtoon|asura|thunder|flame|vortex):[0-9a-z_.-]+$/i.test(s)) return true;
  if (s.length >= 22 && /^[0-9A-Z]{22,}$/.test(s)) return true;
  return false;
}

export function cleanTitle(raw) {
  if (!raw || typeof raw !== 'string') return 'Manga';
  let t = decodeHtml(raw);

  // Strip source provider prefixes like "vortex:", "asura:", "webtoon:", "weebcentral:", "mangadex:", "mk:", "wc:"
  t = t.replace(/^(vortex|asura|webtoon|weebcentral|mangadex|mangakakalot|kakamanga|mangapill|wc|mk|md)\s*:\s*/i, '');

  // Strip Chapter trailing text or manga suffix
  t = t
    .replace(/Chapter\s+[0-9.]+/i, '')
    .replace(/\s+manga$/i, '')
    .trim();

  // Deduplicate repeating title segments like "Solo Leveling Solo Leveling"
  const words = t.split(/\s+/);
  const half = Math.floor(words.length / 2);
  if (words.length >= 2 && words.length % 2 === 0) {
    const firstHalf = words.slice(0, half).join(' ');
    const secondHalf = words.slice(half).join(' ');
    if (firstHalf.toLowerCase() === secondHalf.toLowerCase()) {
      t = firstHalf;
    }
  }

  // Normalize dashed URL slugs (keep real hyphenated titles like "D.Gray-man" and "Yu-Gi-Oh!")
  if (t.includes('-') && !t.includes(' ') && (t === t.toLowerCase() || ((t.match(/-/g) || []).length >= 3 && !/[!?]/.test(t)))) {
    t = t.replace(/-/g, ' ');
  }
  t = t.replace(/\s+/g, ' ').trim();

  // Capitalize properly if all lowercase
  if (t === t.toLowerCase()) {
    t = t.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  return t || 'Manga';
}

/**
 * Deduplicate chapter lists by normalized chapter number and ID
 * Filters out non-story half-chapters (promos, teasers, hiatuses, delay notices)
 * Prevents "double chapters" and guarantees only full story chapters sorted descending
 */
export function deduplicateChapters(chapters) {
  if (!Array.isArray(chapters)) return [];
  const seenNumbers = new Map();
  const seenIds = new Set();
  const result = [];

  const NON_STORY_PATTERN = /\b(recap|promo|teaser|preview|announcement|notice|delay|author's note|hiatus|special notice)\b/i;

  for (const ch of chapters) {
    if (!ch || (!ch.id && !ch.chapter)) continue;

    // Filter out non-story half-chapters and notices (e.g. "Chapter 10.5 - Hiatus Notice", "Promo")
    const titleLower = String(ch.title || '').toLowerCase();
    const chStr = String(ch.chapter || '').toLowerCase();
    if (NON_STORY_PATTERN.test(titleLower) || NON_STORY_PATTERN.test(chStr)) {
      // If it has no valid number or is a fractional/teaser filler, exclude it
      const parsedNum = parseFloat(ch.chapter);
      if (isNaN(parsedNum) || parsedNum === 0 || chStr.includes('.') || titleLower.includes('notice') || titleLower.includes('hiatus')) {
        continue;
      }
      if (parsedNum >= 1990 && parsedNum <= 2030 && !titleLower.includes('chapter')) {
        continue;
      }
    }

    // Check unique ID
    if (ch.id && seenIds.has(ch.id)) continue;
    if (ch.id) seenIds.add(ch.id);

    // Normalize chapter key
    let normKey = null;
    const parsedNum = parseFloat(ch.chapter);
    if (!isNaN(parsedNum)) {
      normKey = `num:${parsedNum}`;
    } else if (ch.chapter) {
      normKey = `str:${String(ch.chapter).toLowerCase().trim()}`;
    } else if (ch.title) {
      normKey = `title:${String(ch.title).toLowerCase().trim()}`;
    }

    if (normKey) {
      if (seenNumbers.has(normKey)) {
        // Double chapter found! Pick the latest or highest quality release
        const existingIdx = seenNumbers.get(normKey);
        const existing = result[existingIdx];
        const existingTitle = (existing.title || '').toLowerCase();
        const curTitle = (ch.title || '').toLowerCase();
        const genericTitle = `chapter ${ch.chapter}`.toLowerCase();

        // If current has a newer published date or a richer title, replace existing
        const curTime = ch.publishedAt ? new Date(ch.publishedAt).getTime() : 0;
        const existTime = existing.publishedAt ? new Date(existing.publishedAt).getTime() : 0;

        if (curTime > existTime || (existTime === 0 && (existingTitle === genericTitle || !existingTitle) && curTitle && curTitle !== genericTitle)) {
          result[existingIdx] = ch;
        }
        continue;
      }
      seenNumbers.set(normKey, result.length);
    }

    result.push(ch);
  }

  // Sort descending by chapter number cleanly (numeric descending first, then deterministic string order)
  result.sort((a, b) => {
    const rawA = String(a.chapter || '').match(/([0-9]+(?:\.[0-9]+)?)/)?.[1] ?? '';
    const rawB = String(b.chapter || '').match(/([0-9]+(?:\.[0-9]+)?)/)?.[1] ?? '';
    const numA = rawA ? parseFloat(rawA) : NaN;
    const numB = rawB ? parseFloat(rawB) : NaN;
    const hasA = !Number.isNaN(numA);
    const hasB = !Number.isNaN(numB);
    if (hasA && hasB) return numB - numA;
    if (hasA !== hasB) return hasB ? 1 : -1;
    return String(b.chapter || b.title || '').localeCompare(String(a.chapter || a.title || ''));
  });

  return result;
}

export function getFallbackCover(_title = 'Manga') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
    <defs>
      <linearGradient id="cyberBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#080c16"/>
        <stop offset="40%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e1338"/>
      </linearGradient>
      <linearGradient id="neonGlow" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#06b6d4"/>
        <stop offset="50%" stop-color="#8b5cf6"/>
        <stop offset="100%" stop-color="#f43f5e"/>
      </linearGradient>
      <radialGradient id="aura" cx="50%" cy="42%" r="50%">
        <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.35"/>
        <stop offset="60%" stop-color="#06b6d4" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
      <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#38bdf8" stroke-width="0.5" stroke-opacity="0.08"/>
      </pattern>
    </defs>
    <rect width="400" height="600" fill="url(#cyberBg)"/>
    <rect width="400" height="600" fill="url(#grid)"/>
    <circle cx="200" cy="250" r="140" fill="url(#aura)"/>
    <rect x="22" y="22" width="356" height="556" rx="20" fill="none" stroke="url(#neonGlow)" stroke-width="2" stroke-opacity="0.4"/>
    <rect x="30" y="30" width="340" height="540" rx="16" fill="none" stroke="#38bdf8" stroke-width="0.8" stroke-opacity="0.2" stroke-dasharray="4 6"/>
    <!-- Cyber Manga Emblem & Seal -->
    <circle cx="200" cy="240" r="70" fill="#0f172a" stroke="url(#neonGlow)" stroke-width="3" stroke-opacity="0.8"/>
    <circle cx="200" cy="240" r="54" fill="none" stroke="#06b6d4" stroke-width="1.2" stroke-opacity="0.5" stroke-dasharray="6 4"/>
    <!-- Stylized Katana & Manga Seal Glyph -->
    <path d="M165 240 L235 240 M200 205 L200 275 M175 215 L225 265 M175 265 L225 215" stroke="url(#neonGlow)" stroke-width="3" stroke-linecap="round"/>
    <polygon points="200,185 240,240 200,295 160,240" fill="none" stroke="#f43f5e" stroke-width="2" stroke-opacity="0.75"/>
    <circle cx="200" cy="240" r="10" fill="#38bdf8"/>
    <!-- Top & Bottom HUD Tech Decals -->
    <text x="40" y="55" fill="#06b6d4" font-family="'JetBrains Mono', monospace" font-size="10" font-weight="700" letter-spacing="2">SYS::ARCHIVE</text>
    <text x="360" y="55" text-anchor="end" fill="#f43f5e" font-family="'JetBrains Mono', monospace" font-size="10" font-weight="700" letter-spacing="2">VERIFIED</text>
    <text x="200" y="380" text-anchor="middle" fill="#f8fafc" font-family="'Plus Jakarta Sans', system-ui, sans-serif" font-size="20" font-weight="900" letter-spacing="3">MANGA ARCHIVE</text>
    <text x="200" y="405" text-anchor="middle" fill="#06b6d4" font-family="'JetBrains Mono', monospace" font-size="11" font-weight="700" letter-spacing="3">AUTHENTIC EDITION</text>
    <line x1="120" y1="425" x2="280" y2="425" stroke="url(#neonGlow)" stroke-width="2" stroke-linecap="round"/>
    <text x="200" y="535" text-anchor="middle" fill="#64748b" font-family="'JetBrains Mono', monospace" font-size="9" letter-spacing="4">KURONEKO // WEBTOON NETWORK</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}


/**
 * Detect large skips or cutoffs between chapters (e.g. from Ch 20 skipping directly to Ch 60)
 */
export function detectChapterGaps(chapters) {
  if (!Array.isArray(chapters) || chapters.length < 2) return [];
  const valid = chapters
    .map((c) => ({ ...c, num: parseFloat(String(c.chapter || '').replace(/[^0-9.]/g, '')) }))
    .filter((c) => !isNaN(c.num) && c.num > 0 && !(c.num >= 1990 && c.num <= 2030))
    .sort((a, b) => b.num - a.num);

  if (valid.length < 2) return [];
  const gaps = [];
  for (let i = 0; i < valid.length - 1; i++) {
    const diff = valid[i].num - valid[i + 1].num;
    // Missing 3 or more chapters between consecutive entries (e.g. 20 to 60)
    if (diff >= 3) {
      gaps.push({
        from: valid[i + 1].num,
        to: valid[i].num,
        missingCount: Math.round(diff - 1),
      });
    }
  }
  return gaps;
}

/**
 * Merge chapters from multiple sources to fill in missing chapters and bridge gaps
 */
export function mergeAndDeduplicateChapters(primaryChapters = [], secondaryChapters = []) {
  if (!Array.isArray(primaryChapters) || primaryChapters.length === 0) {
    return deduplicateChapters(secondaryChapters || []);
  }
  if (!Array.isArray(secondaryChapters) || secondaryChapters.length === 0) {
    return deduplicateChapters(primaryChapters);
  }

  const map = new Map();

  // Secondary chapters serve as filler for missing numbers
  secondaryChapters.forEach((ch) => {
    if (!ch || (!ch.id && !ch.chapter)) return;
    const num = parseFloat(ch.chapter);
    const key = !isNaN(num) ? `num:${num}` : `str:${String(ch.chapter || ch.title).toLowerCase().trim()}`;
    map.set(key, ch);
  });

  // Primary chapters take precedence for existing chapter numbers
  primaryChapters.forEach((ch) => {
    if (!ch || (!ch.id && !ch.chapter)) return;
    const num = parseFloat(ch.chapter);
    const key = !isNaN(num) ? `num:${num}` : `str:${String(ch.chapter || ch.title).toLowerCase().trim()}`;
    map.set(key, ch);
  });

  return deduplicateChapters(Array.from(map.values()));
}

/**
 * Detect Cloudflare / anti-bot HTML challenge interstitials cleanly without false-positives.
 */
export function isBlockedHtml(html = '', status = 200) {
  const code = Number(status) || 0;
  if (!html || typeof html !== 'string') {
    return code === 403 || code === 503 || code === 429;
  }
  const head = html.slice(0, 6000).toLowerCase();
  const hasChallengeTitle = /<title>\s*(?:just a moment|attention required|ddos-guard|access denied|checking your browser|cloudflare)/i.test(head);
  if (hasChallengeTitle) return true;

  const hasInterstitialMarker =
    head.includes('cf-browser-verification') ||
    head.includes('window._cf_chl_opt') ||
    head.includes('checking your browser before accessing') ||
    head.includes('enable javascript and cookies to continue') ||
    head.includes('verify you are human') ||
    head.includes('attention required! | cloudflare') ||
    head.includes('ddos-guard');

  if (hasInterstitialMarker && (code === 403 || code === 503 || code === 429 || html.length < 24000)) {
    return true;
  }
  return (code === 403 || code === 503 || code === 429) && html.length < 24000;
}

/**
 * Validate external/UI URLs safely across browser, Node, and Netlify runtimes.
 * Allows only http(s) (optionally https-only), or raster data:image/* base64 payloads when opted in.
 */
export function sanitizeSafeUrl(rawUrl, { allowHttp = true, allowSafeImageData = false, baseUrl = '' } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) return '';
  }

  if (allowSafeImageData && /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalizedInput = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    const parsed = baseUrl ? new URL(normalizedInput, baseUrl) : new URL(normalizedInput);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'https:' || (allowHttp && proto === 'http:')) {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

/**
 * Bounded LRU-ish / FIFO in-memory cache with per-entry TTL and hard cap.
 */
export function createBoundedCache({ maxEntries = 400, ttlMs = 15 * 60 * 1000 } = {}) {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() - entry.time > ttlMs) {
        store.delete(key);
        return null;
      }
      store.delete(key);
      store.set(key, entry);
      return entry.data;
    },
    set(key, data) {
      if (data === undefined || data === null) return;
      if (store.has(key)) store.delete(key);
      while (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
      }
      store.set(key, { data, time: Date.now() });
    },
    delete(key) {
      return store.delete(key);
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    },
  };
}

/**
 * Coerce query parameter arrays / non-strings into a single bounded string.
 */
export function firstParam(val, fallback = '') {
  if (Array.isArray(val)) return String(val[0] ?? fallback);
  if (val === undefined || val === null) return String(fallback);
  return String(val);
}

export function parseBoundedLimit(raw, defaultVal = 12, minVal = 1, maxVal = 30) {
  const str = firstParam(raw, '');
  const n = parseInt(str, 10);
  if (Number.isNaN(n)) return defaultVal;
  return Math.min(Math.max(minVal, n), maxVal);
}

/**
 * Verify a resolved or literal IPv4/IPv6 address is strictly public/routable.
 */
export function isPublicIpLiteral(rawIp = '') {
  if (!rawIp || typeof rawIp !== 'string') return false;
  let ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);
  if (!ip) return false;

  // Handle IPv4-mapped IPv6 forms (::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.includes(':')) {
    const dottedMatch = ip.match(/^(?:.*:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (dottedMatch) {
      return isPublicIpLiteral(dottedMatch[1]);
    }
    if (ip.startsWith('::ffff:')) {
      const hexTail = ip.slice('::ffff:'.length).split(':');
      if (hexTail.length === 2) {
        const hi = parseInt(hexTail[0], 16);
        const lo = parseInt(hexTail[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo) && hi <= 0xffff && lo <= 0xffff) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPublicIpLiteral(ipv4);
        }
      }
      return false;
    }
    if (ip === '::' || ip === '::1') return false;
    if (/^fe[89ab][0-9a-f]?:/i.test(ip) || /^fe[89ab][0-9a-f]/i.test(ip)) return false; // fe80::/10 link-local
    if (/^f[cd][0-9a-f]{0,2}:/i.test(ip)) return false; // fc00::/7 ULA
    if (ip.startsWith('64:ff9b:') || ip.startsWith('100::')) return false; // NAT64 / Discard-Only
    if (ip.startsWith('ff')) return false; // multicast
    if (ip.startsWith('2001:db8:') || ip.startsWith('2001:0db8:')) return false; // documentation
    return true;
  }

  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const o = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10), parseInt(m[4], 10)];
  if (o.some(n => Number.isNaN(n) || n < 0 || n > 255)) return false;
  if (o[0] === 0 || o[0] === 10 || o[0] === 127) return false;
  if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return false;
  if (o[0] === 169 && o[1] === 254) return false;
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return false;
  if (o[0] === 192 && o[1] === 168) return false;
  if (o[0] === 192 && o[1] === 0 && (o[2] === 0 || o[2] === 2)) return false;
  if (o[0] === 198 && (o[1] === 18 || o[1] === 19 || o[1] === 51)) return false;
  if (o[0] === 203 && o[1] === 0 && o[2] === 113) return false;
  if (o[0] >= 224) return false;
  return true;
}
