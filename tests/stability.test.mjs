import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cleanTitle,
  deduplicateChapters,
  sanitizeSafeUrl,
  createBoundedCache,
  firstParam,
  parseBoundedLimit,
  isPublicIpLiteral,
} from '../server/htmlUtils.js';
import {
  isValidProxyTarget,
  resolveVerifiedImageContentType,
  resolveImageRefererForUrl,
} from '../server/ssrfGuard.js';
import { computeSearchRelevance } from '../server/mangaProvider.js';
import { resolveBackendApiUrl } from '../src/services/mangaApi.js';
import {
  extractGenericChapterLinksFromHtml,
  extractGenericReaderImagesFromHtml,
  getNsfwSourceUrls,
  isSameSiteDomain,
  parseNsfwListingHtml,
} from '../server/nsfwParsers.js';
import { isNsfwSource } from '../src/services/extensionManager.js';
import { getOfflineStorageStats } from '../src/services/downloadManager.js';

test('cleanTitle preserves intra-word hyphens and strips chapter/manga suffixes', () => {
  assert.equal(cleanTitle('D.Gray-man'), 'D.Gray-man');
  assert.equal(cleanTitle('Yu-Gi-Oh!'), 'Yu-Gi-Oh!');
  assert.equal(cleanTitle('One Piece Chapter 1100 manga'), 'One Piece');
});

test('deduplicateChapters preserves Chapter 0 and orders numerically descending', () => {
  const input = [
    { id: 'c0', chapter: '0', title: 'Prologue' },
    { id: 'c1', chapter: '1', title: 'Chapter 1' },
    { id: 'c1b', chapter: '1', title: '' },
    { id: 'c10', chapter: '10', title: 'Chapter 10' },
    { id: 'c2', chapter: '2.5', title: 'Chapter 2.5' },
  ];
  const deduped = deduplicateChapters(input);
  assert.equal(deduped.length, 4);
  assert.deepEqual(
    deduped.map((c) => c.chapter),
    ['10', '2.5', '1', '0']
  );
  assert.equal(deduped.find((c) => c.chapter === '1')?.title, 'Chapter 1');
});

test('sanitizeSafeUrl enforces protocol allowlists and image data URLs', () => {
  assert.equal(sanitizeSafeUrl('https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(sanitizeSafeUrl('http://example.com/a.jpg', { allowHttp: false }), '');
  assert.equal(sanitizeSafeUrl('http://example.com/a.jpg', { allowHttp: true }), 'http://example.com/a.jpg');
  assert.equal(sanitizeSafeUrl('javascript:alert(1)', { allowHttp: true, allowSafeImageData: true }), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>', { allowSafeImageData: true }), '');
  assert.equal(
    sanitizeSafeUrl('data:image/png;base64,iVBORw0KGgo=', { allowSafeImageData: true }),
    'data:image/png;base64,iVBORw0KGgo='
  );
});

test('createBoundedCache enforces LRU eviction beyond maxEntries', () => {
  const cache = createBoundedCache({ maxEntries: 2, ttlMs: 60_000 });
  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  cache.set('c', 3);
  assert.equal(cache.get('b'), null);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('firstParam and parseBoundedLimit prevent HPP array crashes and out-of-range limits', () => {
  assert.equal(firstParam(['alpha', 'beta']), 'alpha');
  assert.equal(firstParam(undefined, 'fallback'), 'fallback');
  assert.equal(parseBoundedLimit(['9999', '10'], 24, 1, 100), 100);
  assert.equal(parseBoundedLimit('-5', 24, 1, 100), 1);
  assert.equal(parseBoundedLimit('not-a-number', 24, 1, 100), 24);
});

test('isPublicIpLiteral blocks loopback, RFC1918, CGNAT, link-local, and IPv6 ULA', () => {
  for (const blocked of [
    '127.0.0.1',
    '10.20.30.40',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.50',
    '100.64.0.5',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
  ]) {
    assert.equal(isPublicIpLiteral(blocked), false, `expected ${blocked} to be rejected`);
  }
  assert.equal(isPublicIpLiteral('1.1.1.1'), true);
  assert.equal(isPublicIpLiteral('8.8.8.8'), true);
  assert.equal(isPublicIpLiteral('2606:4700:4700::1111'), true);
});

test('isValidProxyTarget blocks internal hostnames, trailing dots, credentials, and non-HTTP schemes', () => {
  assert.equal(isValidProxyTarget('https://localhost./secret'), false);
  assert.equal(isValidProxyTarget('http://127.0.0.1:8080/test'), false);
  assert.equal(isValidProxyTarget('https://metadata.google.internal/computeMetadata/v1/'), false);
  assert.equal(isValidProxyTarget('https://user:pass@toonily.com/cover.jpg'), false);
  assert.equal(isValidProxyTarget('file:///etc/passwd'), false);
  assert.equal(isValidProxyTarget('https://toonily.com/wp-content/uploads/cover.jpg'), true);
});

test('resolveVerifiedImageContentType validates image magic bytes and rejects HTML/JSON payloads', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const html = Buffer.from('<!DOCTYPE html><html>Just a moment...</html>', 'utf8');

  assert.equal(resolveVerifiedImageContentType(jpeg, 'application/octet-stream'), 'image/jpeg');
  assert.equal(resolveVerifiedImageContentType(png, ''), 'image/png');
  assert.equal(resolveVerifiedImageContentType(webp, ''), 'image/webp');
  assert.equal(resolveVerifiedImageContentType(html, 'text/html'), '');
});

test('resolveImageRefererForUrl resolves canonical site referers for CDN hosts', () => {
  assert.equal(resolveImageRefererForUrl('https://hot.planeptune.us/manga/1.png').primaryReferer, 'https://weebcentral.com/');
  assert.equal(resolveImageRefererForUrl('https://cdn.tnlycdn.com/chapters/1.jpg').primaryReferer, 'https://toonily.com/');
  assert.equal(resolveImageRefererForUrl('https://webtoon-phinf.pstatic.net/img.jpg').primaryReferer, 'https://www.webtoons.com/');
});

test('computeSearchRelevance handles non-ASCII queries without spurious exact scores', () => {
  const score = computeSearchRelevance('ワンピース', 'Solo Leveling');
  assert.ok(score < 0, `expected negative score for non-matching non-ASCII query, got ${score}`);
});

test('isNsfwSource uses word boundaries cleanly without false positives', () => {
  assert.equal(isNsfwSource({ id: 'youngadult', name: 'YoungAdult Reads' }), false);
  assert.equal(isNsfwSource({ id: 'src-2018', name: 'Archive 2018' }), false);
  assert.equal(isNsfwSource({ id: 'manga18fx', name: 'Manga18fx' }), true);
  assert.equal(isNsfwSource({ id: 'manhwa18cc', name: 'Manhwa18.cc' }), true);
  assert.equal(isNsfwSource('toonily'), true);
  assert.equal(isNsfwSource('https://nhentai.to/'), true);
  assert.equal(isNsfwSource({ id: 'custom', nsfw: true, name: 'Tagged' }), true);
});

test('nsfwParsers extracts Manhwa18.net Inertia props, HentaiFox g_title headings, and filters malformed covers/redirects', () => {
  const urls = getNsfwSourceUrls('manhwa18net', 'https://manhwa18.net', 'popular', '');
  assert.equal(urls.primary[0], 'https://manhwa18.net/');

  const inertiaPayload = JSON.stringify({
    props: {
      popularManga: [
        { name: 'Secret Class', slug: 'secret-class', thumb_url: 'https://manhwa18.net/uploads/secret.jpg', views: 1200 },
      ],
      latestManhwaMain: [
        { name: 'Pentest SSRF', slug: 'pentest-ssrf-32188', thumb_url: 'https://manhwa18.net/uploads/valid.jpg' },
        { name: 'Bad Cover Entry', slug: 'bad-cover-entry', thumb_url: 'https://manhwa18.net/http://attacker.example/s.jpg' },
      ],
    },
  }).replace(/"/g, '&quot;');
  const inertiaHtml = `<div id="app" data-page="${inertiaPayload}"></div>`;
  const inertiaItems = parseNsfwListingHtml(inertiaHtml, 'https://manhwa18.net', { id: 'manhwa18net', name: 'Manhwa18.net' }, { mode: 'popular' });
  assert.equal(inertiaItems.length, 1);
  assert.equal(inertiaItems[0].title, 'Secret Class');
  assert.equal(inertiaItems[0].coverUrl, 'https://manhwa18.net/uploads/secret.jpg');

  const hfHtml = `
    <div class="thumb">
      <a href="/gallery/178875/"><img src="/thumb/178875.jpg" alt="thumb" /></a>
      <div class="caption">
        <h3 class="g_cat">Manga</h3>
        <h2 class="g_title"><a href="/gallery/178875/">Campus Secret Lesson</a></h2>
      </div>
    </div>
  `;
  const hfItems = parseNsfwListingHtml(hfHtml, 'https://hentaifox.com', { id: 'hentaifox', name: 'HentaiFox' });
  assert.equal(hfItems.length, 1);
  assert.equal(hfItems[0].title, 'Campus Secret Lesson');

  assert.equal(isSameSiteDomain('https://manytoon.com/', 'https://superchatlive.com/girls'), false);
  assert.equal(isSameSiteDomain('https://nhentai.to/', 'https://nhentai.to/g/12345/'), true);

  const m18SeriesHtml = `<ul class="list-chapters at-series"><a href="https://manhwa18.com/manga/sextudy-group/chap-110-49"><li><div class="chapter-name">chap 110</div><div class="chapter-time">30124 view - 31/03/2024</div></li></a></ul>`;
  const m18Chs = extractGenericChapterLinksFromHtml(m18SeriesHtml, {
    targetUrl: 'https://manhwa18.com/manga/sextudy-group',
    homeUrl: 'https://manhwa18.com',
  });
  assert.equal(m18Chs.length, 1);
  assert.equal(m18Chs[0].chapter, '110');
  assert.equal(m18Chs[0].title, 'chap 110');

  const m18ReaderHtml = `<img src="https://manhwa18.com/favicon1.ico"><div id="chapter-content"><img class="lazy" data-src="https://min.manhwa18.net/manhwa18/vnwa/chapters/99846/page1.jpg"></div>`;
  const m18Imgs = extractGenericReaderImagesFromHtml(m18ReaderHtml, {
    targetUrl: 'https://manhwa18.com/manga/sextudy-group/chap-110-49',
  });
  assert.deepEqual(m18Imgs, ['https://min.manhwa18.net/manhwa18/vnwa/chapters/99846/page1.jpg']);
});

test('getOfflineStorageStats returns numeric defaults safely in headless environments', async () => {
  const stats = await getOfflineStorageStats();
  assert.equal(typeof stats.chapters, 'number');
  assert.equal(typeof stats.pages, 'number');
  assert.equal(typeof stats.nativeBytes, 'number');
  assert.equal(typeof stats.freeBytes, 'number');
});

test('resolveBackendApiUrl prefixes /api/ paths only when baseUrl is provided', () => {
  assert.equal(
    resolveBackendApiUrl('/api/image-proxy?url=https%3A%2F%2Fexample.com%2Fa.jpg', 'https://manga-for-me.vercel.app'),
    'https://manga-for-me.vercel.app/api/image-proxy?url=https%3A%2F%2Fexample.com%2Fa.jpg'
  );
  assert.equal(resolveBackendApiUrl('/api/manga/popular', ''), '/api/manga/popular');
  assert.equal(resolveBackendApiUrl('https://cdn.example.com/a.jpg', 'https://manga-for-me.vercel.app'), 'https://cdn.example.com/a.jpg');
});
