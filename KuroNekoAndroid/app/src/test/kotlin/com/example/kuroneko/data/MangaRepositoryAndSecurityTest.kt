package com.example.kuroneko.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MangaRepositoryAndSecurityTest {

    @Test
    fun isSafePublicHttpUrl_blocksPrivateLoopbackMetadataAndBadSchemes() {
        val blocked = listOf(
            "",
            "javascript:alert(1)",
            "file:///android_asset/www/index.html",
            "http://127.0.0.1:8080/api",
            "http://localhost/admin",
            "http://0177.0.0.1/",
            "https://169.254.169.254/latest/meta-data/",
            "https://10.0.0.1/secret",
            "https://172.16.5.1/internal",
            "https://192.168.1.10/router",
            "https://[::1]/",
            "https://[::ffff:127.0.0.1]/",
            "https://user:pass@example.com/a.jpg",
            "https://service.local/api",
            "https://metadata.google.internal/computeMetadata/v1/"
        )
        for (url in blocked) {
            assertFalse("Expected URL to be blocked: $url", MangaRepository.isSafePublicHttpUrl(url))
        }

        assertTrue(MangaRepository.isSafePublicHttpUrl("https://weebcentral.com/series/01J76XY7E9FNDZ1DBBM6PBJPFK"))
        assertTrue(MangaRepository.isSafePublicHttpUrl("https://toonily.com/webtoon/sample/chapter-1/"))
        assertTrue(MangaRepository.isSafePublicHttpUrl("http://127.0.0.1:3001/download.apk", allowLocalhost = true))
    }

    @Test
    fun resolveImageReferer_mapsKnownCdnHostsToCanonicalOrigins() {
        assertEquals("https://weebcentral.com/", MangaRepository.resolveImageReferer("https://hot.planeptune.us/01.png"))
        assertEquals("https://weebcentral.com/", MangaRepository.resolveImageReferer("https://cdn.leanbox.us/02.png"))
        assertEquals("https://toonily.com/", MangaRepository.resolveImageReferer("https://cdn.tnlycdn.com/01.jpg"))
        assertEquals("https://www.webtoons.com/", MangaRepository.resolveImageReferer("https://webtoon-phinf.pstatic.net/img.jpg"))
        assertEquals("https://nhentai.to/", MangaRepository.resolveImageReferer("https://img.supercdn.site/1.jpg"))
        assertEquals("https://www.kakamanga.com/", MangaRepository.resolveImageReferer("https://s1.mkklcdnv6temp.com/img.jpg"))
    }

    @Test
    fun hasImageMagicBytes_andDetectMimeType_identifyFormatsSafely() {
        val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())
        val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
        val webp = "RIFF\u0024\u0000\u0000\u0000WEBPVP8 ".toByteArray(Charsets.ISO_8859_1)
        val avif = byteArrayOf(0, 0, 0, 0x1C, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66)
        val html = "<!DOCTYPE html><html>blocked</html>".toByteArray(Charsets.UTF_8)

        assertTrue(MangaRepository.hasImageMagicBytes(jpeg))
        assertTrue(MangaRepository.hasImageMagicBytes(png))
        assertTrue(MangaRepository.hasImageMagicBytes(webp))
        assertTrue(MangaRepository.hasImageMagicBytes(avif))
        assertFalse(MangaRepository.hasImageMagicBytes(html))

        assertEquals("image/jpeg", MangaRepository.detectImageMimeType("https://cdn.test/x", "application/octet-stream", jpeg))
        assertEquals("image/png", MangaRepository.detectImageMimeType("https://cdn.test/x", "", png))
        assertEquals("image/webp", MangaRepository.detectImageMimeType("https://cdn.test/x", "", webp))
        assertEquals("image/avif", MangaRepository.detectImageMimeType("https://cdn.test/x", "", avif))
    }

    @Test
    fun extractBestImgUrlFromTag_prefersLazyAttributesAndNormalizesRelativeUrls() {
        val lazyTag = """src="data:image/gif;base64,AAA" data-src="//cdn.example.com/p1.jpg" """
        assertEquals("https://cdn.example.com/p1.jpg", MangaRepository.extractBestImgUrlFromTag(lazyTag, "https://toonily.com"))

        val relTag = """data-lazy-src="/wp-content/uploads/page2.webp" """
        assertEquals("https://toonily.com/wp-content/uploads/page2.webp", MangaRepository.extractBestImgUrlFromTag(relTag, "https://toonily.com/"))

        val dataOnly = """src="data:image/svg+xml;base64,AAA" """
        assertEquals("", MangaRepository.extractBestImgUrlFromTag(dataOnly, "https://toonily.com"))
    }

    @Test
    fun offlineStorageHelpers_hashKeysValidateSegmentsAndInferMime() {
        val hashA = MangaRepository.hashChapterKey("ext_ch:home:ch1")
        val hashB = MangaRepository.hashChapterKey("ext_ch:home:ch1")
        assertEquals(64, hashA.length)
        assertEquals(hashA, hashB)
        assertTrue(MangaRepository.isSafeOfflinePathSegment(hashA, hex64 = true))
        assertFalse(MangaRepository.isSafeOfflinePathSegment("../etc", hex64 = false))
        assertFalse(MangaRepository.isSafeOfflinePathSegment("short_hash", hex64 = true))
        assertTrue(MangaRepository.isSafeOfflinePathSegment("page_0001.webp", hex64 = false))
        assertEquals("image/webp", MangaRepository.mimeTypeFromExtension("page_0001.webp"))
        assertEquals("image/avif", MangaRepository.mimeTypeFromExtension("page_0002.avif"))
    }
}
