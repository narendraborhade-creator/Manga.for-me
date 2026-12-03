/**
 * Shared Node/Netlify SSRF, DNS-rebinding, Redirect-hop, and Image Streaming Guards.
 * Contains node:dns imports — keep isolated from Vite browser bundles.
 */

import dns from 'node:dns/promises';
import net from 'node:net';
import { isPublicIpLiteral } from './htmlUtils.js';

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const MAX_IMAGE_PROXY_BYTES = 15 * 1024 * 1024; // 15MB cap

export function isAllowedRepoHost(rawUrlOrParsed) {
  try {
    const parsed = typeof rawUrlOrParsed === 'string' ? new URL(rawUrlOrParsed) : rawUrlOrParsed;
    const host = String(parsed?.hostname || '').toLowerCase().replace(/\.+$/, '');
    return host === 'raw.githubusercontent.com' || host === 'cdn.jsdelivr.net' || host.endsWith('.github.io');
  } catch {
    return false;
  }
}

/**
 * Validates that a proxy URL uses http/https, default ports, public hostname syntax, and non-private IPs.
 */
export function isValidProxyTarget(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) return false;
  for (let i = 0; i < rawUrl.length; i++) {
    const code = rawUrl.charCodeAt(i);
    if ((code >= 0 && code <= 31) || code === 127) return false;
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return false;

  // Strip trailing DNS root dots so "localhost." or "metadata.google.internal." cannot bypass checks
  const hostname = parsed.hostname.toLowerCase().trim().replace(/\.+$/, '');
  if (!hostname || (!hostname.includes('.') && !hostname.includes(':'))) {
    return false;
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan') ||
    hostname.endsWith('.corp') ||
    hostname.endsWith('.home') ||
    hostname.endsWith('.onion') ||
    hostname.endsWith('.arpa')
  ) {
    return false;
  }

  // Block integer/octal/hex single-token or legacy IPv4 forms
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname) || /^0\d+\./.test(hostname)) {
    return false;
  }

  const unbracketed = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(unbracketed)) {
    return isPublicIpLiteral(unbracketed);
  }
  if (hostname.startsWith('[') || hostname.includes(':')) {
    return isPublicIpLiteral(unbracketed);
  }

  return true;
}

/**
 * Resolves DNS records for a hostname and rejects if any returned address is loopback, private, link-local, or reserved.
 */
export async function assertPublicDnsHost(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid target URL');
  }
  const hostname = parsed.hostname.toLowerCase().trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!hostname) throw new Error('Empty hostname');

  if (net.isIP(hostname)) {
    if (!isPublicIpLiteral(hostname)) {
      throw new Error(`Blocked non-public IP literal: ${hostname}`);
    }
    return;
  }

  let records = [];
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: false });
  } catch {
    // Allow callers to handle normal unreachable/NXDOMAIN later, unless explicitly private
    return;
  }
  if (Array.isArray(records) && records.length > 0) {
    for (const rec of records) {
      if (!rec?.address || !isPublicIpLiteral(rec.address)) {
        throw new Error(`Blocked non-public resolved address for ${hostname}`);
      }
    }
  }
}

/**
 * Fetch with SSRF target validation, DNS check, manual redirect validation (maxRedirects),
 * body stream cleanup on redirects, and strict timeout cancellation.
 */
export async function safeFetchWithRedirectGuard(
  rawUrl,
  options = {},
  { timeoutMs = 8000, maxRedirects = 3, allowHostFn = null, checkDns = true } = {}
) {
  let currentUrl = String(rawUrl || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      if (!isValidProxyTarget(currentUrl)) {
        throw new Error('Blocked proxy destination');
      }
      const parsed = new URL(currentUrl);
      if (allowHostFn && !allowHostFn(parsed)) {
        throw new Error('Forbidden host');
      }
      if (checkDns) {
        await assertPublicDnsHost(currentUrl);
      }

      const res = await fetch(currentUrl, {
        ...options,
        redirect: 'manual',
        signal: options.signal || controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        try { await res.body?.cancel?.(); } catch {}
        if (!location || hop === maxRedirects) {
          return res;
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      return res;
    }
    throw new Error('Too many redirects');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Stream a Response body cleanly into a Buffer while aborting immediately if bytes exceed maxBytes.
 */
export async function readResponseBufferWithLimit(response, maxBytes = MAX_IMAGE_PROXY_BYTES) {
  if (!response?.body) {
    return Buffer.alloc(0);
  }
  const clHeader = parseInt(response.headers?.get('content-length') || '0', 10);
  if (clHeader > maxBytes) {
    try { await response.body.cancel(); } catch {}
    throw new Error(`Payload size ${clHeader} exceeds limit ${maxBytes}`);
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel('Response exceeded maximum size limit'); } catch {}
          throw new Error(`Streaming payload exceeded limit ${maxBytes}`);
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return Buffer.concat(chunks, total);
}

/**
 * Sniff image magic bytes and return a validated image MIME type, or '' if non-image/SVG.
 */
export function resolveVerifiedImageContentType(buf, rawContentTypeHeader = '') {
  const rawCt = String(rawContentTypeHeader || '').split(';')[0].trim();
  const lowerCt = rawCt.toLowerCase();

  let magicType = '';
  if (buf && buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
    magicType = 'image/jpeg';
  } else if (buf && buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    magicType = 'image/png';
  } else if (buf && buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    magicType = 'image/webp';
  } else if (buf && buf.length >= 4 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
    magicType = 'image/gif';
  } else if (buf && buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.slice(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1' || brand === 'heic') {
      magicType = 'image/avif';
    }
  }

  const isAllowedImageCt = lowerCt.startsWith('image/') && !lowerCt.includes('svg');
  if (isAllowedImageCt) return rawCt;
  const isOctetOrBlank = lowerCt === '' || lowerCt === 'application/octet-stream' || lowerCt === 'binary/octet-stream';
  if (isOctetOrBlank && magicType) return magicType;
  return '';
}

export function resolveImageRefererForUrl(imageUrl = '', fallbackReferer = 'https://mangapill.com/') {
  let primaryReferer = fallbackReferer;
  let parsedOrigin = '';
  try {
    const parsed = new URL(imageUrl);
    parsedOrigin = parsed.origin + '/';
    const host = parsed.hostname.toLowerCase();

    if (host.includes('kakamanga') || host.includes('2xstorage') || host.includes('mangakakalot') || host.includes('chapmanganato') || host.includes('mkklcdnv') || host.includes('manganato')) {
      primaryReferer = 'https://www.kakamanga.com/';
    } else if (host.includes('weebcentral') || host.includes('planeptune') || host.includes('compsci88') || host.includes('lastation') || host.includes('lowee.us') || host.includes('leanbox.us')) {
      primaryReferer = 'https://weebcentral.com/';
    } else if (host.includes('asurascans') || host.includes('asuracomic')) {
      primaryReferer = 'https://asuracomic.net/';
    } else if (host.includes('flamecomics')) {
      primaryReferer = 'https://flamecomics.me/';
    } else if (host.includes('thunderscans')) {
      primaryReferer = 'https://en-thunderscans.com/';
    } else if (host.includes('vortexscans')) {
      primaryReferer = 'https://vortexscans.org/';
    } else if (host.includes('webtoons.com') || host.includes('pstatic.net')) {
      primaryReferer = 'https://www.webtoons.com/';
    } else if (host.includes('omniscientreadersviewpoint') || host.includes('mangaclash')) {
      primaryReferer = 'https://w1.omniscientreadersviewpoint.com/';
    } else if (host.includes('afortunetellingprincess')) {
      primaryReferer = 'https://afortunetellingprincess.com/';
    } else if (host.includes('readsololeveling')) {
      primaryReferer = 'https://readsololeveling.org/';
    } else if (host.includes('kingofshojo')) {
      primaryReferer = 'https://kingofshojo.com/';
    } else if (host.includes('manga18fx')) {
      primaryReferer = 'https://manga18fx.com/';
    } else if (host.includes('nhentai.to') || host.includes('supercdn.site')) {
      primaryReferer = 'https://nhentai.to/';
    } else if (host.includes('nhentai.xxx') || host.includes('nhentaimg.com')) {
      primaryReferer = 'https://nhentai.xxx/';
    } else if (host.includes('nhentai')) {
      primaryReferer = 'https://nhentai.net/';
    } else if (host.includes('toonily') || host.includes('tnlycdn')) {
      primaryReferer = 'https://toonily.com/';
    } else if (host.includes('hiperdex')) {
      primaryReferer = 'https://hiperdex.com/';
    } else if (host.includes('pornwa.club') || host.includes('manhwa18.net')) {
      primaryReferer = 'https://manhwa18.net/';
    } else if (host.includes('pornwa.us')) {
      primaryReferer = 'https://manhwa18.com/';
    } else if (host.includes('manhwa18')) {
      primaryReferer = host.includes('manhwa18.cc') ? 'https://manhwa18.cc/' : 'https://manhwa18.com/';
    } else if (host.includes('manytoon')) {
      primaryReferer = 'https://manytoon.com/';
    } else if (host.includes('hentairead')) {
      primaryReferer = 'https://hentairead.com/';
    } else if (host.includes('doujindesu')) {
      primaryReferer = 'https://doujindesu.tv/';
    } else if (host.includes('asmhentai')) {
      primaryReferer = 'https://asmhentai.com/';
    } else if (host.includes('hentaifox')) {
      primaryReferer = 'https://hentaifox.com/';
    } else if (host.includes('imhentai')) {
      primaryReferer = 'https://imhentai.xxx/';
    } else if (host.includes('allporncomic')) {
      primaryReferer = 'https://allporncomic.com/';
    } else if (host.includes('e-hentai') || host.includes('ehgt.org') || host.includes('hath.network')) {
      primaryReferer = 'https://e-hentai.org/';
    } else if (host.includes('mangadex')) {
      primaryReferer = 'https://mangadex.org/';
    } else if (host.includes('mangapill') || host.includes('readdetectiveconan')) {
      primaryReferer = 'https://mangapill.com/';
    } else if (host.includes('mangakatana')) {
      primaryReferer = 'https://mangakatana.com/';
    } else {
      primaryReferer = parsedOrigin || fallbackReferer;
    }
  } catch {}
  return { primaryReferer, parsedOrigin };
}

/**
 * Shared SSRF-safe, redirect-validated, streaming image fetcher for Node & Netlify proxies.
 */
export async function fetchVerifiedProxiedImage(imageUrl, { timeoutMs = 4500, maxBytes = MAX_IMAGE_PROXY_BYTES, userAgent = DEFAULT_USER_AGENT } = {}) {
  if (!isValidProxyTarget(imageUrl)) {
    return { ok: false, status: 403, error: 'Forbidden: Invalid image proxy target' };
  }

  const { primaryReferer, parsedOrigin } = resolveImageRefererForUrl(imageUrl);
  const isMangaDex = parsedOrigin.includes('mangadex.org') || parsedOrigin.includes('mangadex.network') || primaryReferer.includes('mangadex.org');
  const candidates = [
    primaryReferer,
    ...(parsedOrigin && parsedOrigin !== primaryReferer ? [parsedOrigin] : []),
  ].filter((v, idx, arr) => v && arr.indexOf(v) === idx).slice(0, 2);

  let lastStatus = 502;
  for (const ref of candidates) {
    try {
      const fetchHeaders = {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: ref,
        ...(primaryReferer.includes('toonily.com') ? { Cookie: 'toonily-mature=1' } : {}),
      };
      if (!isMangaDex) fetchHeaders['User-Agent'] = userAgent;

      const upstreamRes = await safeFetchWithRedirectGuard(imageUrl, { headers: fetchHeaders }, { timeoutMs, maxRedirects: 3 });
      lastStatus = upstreamRes.status || 502;

      if (!upstreamRes.ok) {
        try { await upstreamRes.body?.cancel?.(); } catch {}
        continue;
      }

      const buf = await readResponseBufferWithLimit(upstreamRes, maxBytes);
      const verifiedCt = resolveVerifiedImageContentType(buf, upstreamRes.headers.get('content-type') || '');
      if (!verifiedCt) {
        return { ok: false, status: 502, error: 'Non-image response from upstream' };
      }

      return { ok: true, status: 200, buffer: buf, contentType: verifiedCt };
    } catch (err) {
      if (err?.message?.includes('Blocked') || err?.message?.includes('exceeded')) {
        return { ok: false, status: 403, error: err.message };
      }
    }
  }
  return { ok: false, status: lastStatus >= 400 ? lastStatus : 502, error: 'Image proxy upstream fetch failed' };
}
