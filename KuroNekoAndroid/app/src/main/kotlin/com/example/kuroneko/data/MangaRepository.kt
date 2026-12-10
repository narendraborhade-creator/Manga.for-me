package com.example.kuroneko.data

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cache
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.io.SequenceInputStream
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.regex.Pattern

class MangaRepository(context: Context) {

    private val appContext = context.applicationContext

    private val prefs: SharedPreferences =
        appContext.getSharedPreferences("kuroneko_prefs", Context.MODE_PRIVATE)

    private val webViewUserAgent: String = try {
        WebSettings.getDefaultUserAgent(appContext).takeIf { it.isNotBlank() } ?: MODERN_USER_AGENT
    } catch (_: Exception) {
        MODERN_USER_AGENT
    }

    private fun requestUserAgent(url: String): String {
        val isMangaDex = url.contains("mangadex.org", ignoreCase = true) ||
            url.contains("mangadex.network", ignoreCase = true)
        return if (isMangaDex) "KuroNekoMobile/1.0" else webViewUserAgent
    }

    private val httpClient: OkHttpClient = getOrCreateHttpClient(appContext)
    private val fastImageClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .callTimeout(12, TimeUnit.SECONDS)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()
    }
    private val liveClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .cache(null)
            .callTimeout(18, TimeUnit.SECONDS)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .build()
    }
    private val fastNetworkClient: OkHttpClient by lazy {
        liveClient.newBuilder()
            .callTimeout(12, TimeUnit.SECONDS)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()
    }

    private val slugMap: Map<String, String> = mapOf(
        "01J76XY7E9FNDZ1DBBM6PBJPFK" to "one-piece.49",
        "01J76XY7KT7J224EBK6J816Y1Q" to "one-punch-man.163",
        "01J76XYD7E91K8QP6CY0Y53900" to "blue-lock.20912",
        "01J76XYE3130E1W5HKTJ7VD912" to "sakamoto-days.25555",
        "01J76XYE23859ZWDP7BJ520AKY" to "the-beginning-after-the-end.20235",
        "01J76XYDQ9JTWW4THBJWPXNJ9H" to "a-stepmothers-fairy-tale.23902",
        "webtoon:solo-leveling" to "solo-leveling.20815",
        "01J76XYEMWA55C7XTZHP1HNARM" to "dandadan.25883",
        "01J76XYFD97DRQQKK75FZB7PQH" to "gachiakuta.26574",
        "01J76XYCVRSNNY2C2QH721967B" to "mato-seihei-no-slave.22152",
        "01J76XYCYJ0P680SKX3QZ0NQD7" to "spy-x-family.21980",
        "01J76XYFHFZ88R32BW3RXHN1WP" to "the-fragrant-flower-blooms-with-dignity.26462",
        "01J76XY7EF75DJNQCV04HTPDZK" to "berserk.1087",
        "01J76XYCERXE60T7FKXVCCAQ0H" to "jujutsu-kaisen.20224",
        "01J76XYCRVY3QGYAMRR3STW941" to "chainsaw-man.21890",
        "kat:lookism.693" to "lookism.693",
        "kat:tower-of-god.465" to "tower-of-god.465",
        "kat:worlds-strongest-troll.26644" to "worlds-strongest-troll.26644",
        "2/one-piece" to "one-piece.49",
        "3262/one-punch-man" to "one-punch-man.163",
        "1/berserk" to "berserk.1087",
        "723/chainsaw-man" to "chainsaw-man.21890",
        "938/death-note" to "death-note.235",
        "3/bleach" to "bleach.47",
        "5/naruto" to "naruto.1205",
        "17/hunter-x-hunter" to "hunter-x-hunter.102",
        "2085/jujutsu-kaisen" to "jujutsu-kaisen.20224",
        "467/demon-slayer" to "demon-slayer-kimetsu-no-yaiba.1293",
        "50/attack-on-titan" to "shingeki-no-kyojin.131",
        "60/vinland-saga" to "vinland-saga.81",
        "4/vagabond" to "vagabond.84",
        "8/kingdom" to "kingdom.92",
        "asura:surviving-game-barbarian" to "surviving-the-game-as-a-barbarian.27138",
        "asura:reincarnation-of-the-suicidal-battle-god-ab39de10" to "reincarnation-of-the-suicidal-battle-god.25816",
        "asura:nano-machine-ab39de10" to "nano-machine.25193",
        "asura:greatest-estate-developer" to "the-greatest-estate-developer.26244",
        "asura:return-of-the-mount-hua-sect-ab39de10" to "return-of-the-blossoming-blade.25807",
        "kat:wind-breaker.467" to "wind-breaker.467",
        "kat:eleceed.115" to "eleceed.115"
    )

    private val wcSeriesMap: Map<String, String> = mapOf(
        "01J76XY7E9FNDZ1DBBM6PBJPFK" to "01J76XY7E9FNDZ1DBBM6PBJPFK",
        "01J76XY7KT7J224EBK6J816Y1Q" to "01J76XY7KT7J224EBK6J816Y1Q",
        "01J76XYD7E91K8QP6CY0Y53900" to "01J76XYD7E91K8QP6CY0Y53900",
        "01J76XYE3130E1W5HKTJ7VD912" to "01J76XYE3130E1W5HKTJ7VD912",
        "01J76XYE23859ZWDP7BJ520AKY" to "01J76XYE23859ZWDP7BJ520AKY",
        "01J76XYDQ9JTWW4THBJWPXNJ9H" to "01J76XYDQ9JTWW4THBJWPXNJ9H",
        "01J76XYEMWA55C7XTZHP1HNARM" to "01J76XYEMWA55C7XTZHP1HNARM",
        "01J76XYFD97DRQQKK75FZB7PQH" to "01J76XYFD97DRQQKK75FZB7PQH",
        "01J76XYCVRSNNY2C2QH721967B" to "01J76XYCVRSNNY2C2QH721967B",
        "01J76XYCYJ0P680SKX3QZ0NQD7" to "01J76XYCYJ0P680SKX3QZ0NQD7",
        "01J76XYFHFZ88R32BW3RXHN1WP" to "01J76XYFHFZ88R32BW3RXHN1WP",
        "01J76XY7EF75DJNQCV04HTPDZK" to "01J76XY7EF75DJNQCV04HTPDZK",
        "01J76XYCERXE60T7FKXVCCAQ0H" to "01J76XYCERXE60T7FKXVCCAQ0H",
        "01J76XYCRVY3QGYAMRR3STW941" to "01J76XYCRVY3QGYAMRR3STW941",
        "01J76XYFAESZTJT5AQ1SPFKYXR" to "01J76XYFAESZTJT5AQ1SPFKYXR",
        "01J76XYGVNHEER7G6M90C6YCTW" to "01J76XYGVNHEER7G6M90C6YCTW",
        "01J76XYBD282Y3XKX0KRGD64Q5" to "01J76XYBD282Y3XKX0KRGD64Q5",
        "01J76XY7M0W9WWJ55VJYYB2J1S" to "01J76XY7M0W9WWJ55VJYYB2J1S",
        "01J76XYA1TQYKV6W4BCMR2WD5M" to "01J76XYA1TQYKV6W4BCMR2WD5M",
        "01J76XYDT7H7ANER8KJG5R9SJV" to "01J76XYDT7H7ANER8KJG5R9SJV",
        "01J76XYEVCSS5ANBCJZ4ZF9P65" to "01J76XYEVCSS5ANBCJZ4ZF9P65",
        "01J76XYF6V9BDFSRRTY2C65SBS" to "01J76XYF6V9BDFSRRTY2C65SBS",
        "01J76XYCPSY3C4BNPBRY8JMCBE" to "01J76XYCPSY3C4BNPBRY8JMCBE",
        "01J76XYDMWWJX3T4BFWR84FQQK" to "01J76XYDMWWJX3T4BFWR84FQQK",
        "01J76XYEZ1BQJM22H3RREE1XMG" to "01J76XYEZ1BQJM22H3RREE1XMG",
        "01J76XYG976314R2DM2DKQRBGS" to "01J76XYG976314R2DM2DKQRBGS",
        "01J76XYG12YTB3J27FVBM256V8" to "01J76XYG12YTB3J27FVBM256V8",
        "webtoon:ks:my-in-laws-are-obsessed-with-me" to "01J76XYFAESZTJT5AQ1SPFKYXR",
        "my-in-laws-are-obsessed-with-me" to "01J76XYFAESZTJT5AQ1SPFKYXR",
        "kat:worlds-strongest-troll.26644" to "01J76XYGVNHEER7G6M90C6YCTW",
        "worlds-strongest-troll" to "01J76XYGVNHEER7G6M90C6YCTW",
        "lookism" to "01J76XYBD282Y3XKX0KRGD64Q5",
        "tower-of-god" to "01J76XY7M0W9WWJ55VJYYB2J1S",
        "wind-breaker" to "01J76XYA1TQYKV6W4BCMR2WD5M",
        "webtoon:solo-leveling" to "01J76XYCPSY3C4BNPBRY8JMCBE",
        "solo-leveling" to "01J76XYCPSY3C4BNPBRY8JMCBE",
        "webtoon:omniscient-reader" to "01J76XYDMWWJX3T4BFWR84FQQK",
        "omniscient-reader" to "01J76XYDMWWJX3T4BFWR84FQQK",
        "asura:nano-machine-ab39de10" to "01J76XYDT7H7ANER8KJG5R9SJV",
        "nano-machine" to "01J76XYDT7H7ANER8KJG5R9SJV",
        "asura:greatest-estate-developer" to "01J76XYF6V9BDFSRRTY2C65SBS",
        "the-greatest-estate-developer" to "01J76XYF6V9BDFSRRTY2C65SBS",
        "estate-developer" to "01J76XYF6V9BDFSRRTY2C65SBS",
        "asura:return-of-the-mount-hua-sect-ab39de10" to "01J76XYEVCSS5ANBCJZ4ZF9P65",
        "return-of-the-mount-hua-sect" to "01J76XYEVCSS5ANBCJZ4ZF9P65",
        "mount-hua" to "01J76XYEVCSS5ANBCJZ4ZF9P65",
        "doom-breaker" to "01J76XYEZ1BQJM22H3RREE1XMG",
        "asura:reincarnation-of-the-suicidal-battle-god-ab39de10" to "01J76XYEZ1BQJM22H3RREE1XMG",
        "barbarian" to "01J76XYG976314R2DM2DKQRBGS",
        "surviving-the-game-as-a-barbarian" to "01J76XYG976314R2DM2DKQRBGS",
        "asura:surviving-game-barbarian" to "01J76XYG976314R2DM2DKQRBGS",
        "damn-reincarnation" to "01J76XYG12YTB3J27FVBM256V8",
        "my-blasted-reincarnated-life" to "01J76XYG12YTB3J27FVBM256V8"
    )

    private val wcChapterCache = ConcurrentHashMap<String, ConcurrentHashMap<String, String>>()
    private val imageStreamSemaphore = Semaphore(6)

    private fun getOrCreateWcChapterMap(seriesId: String): ConcurrentHashMap<String, String> {
        synchronized(wcChapterCache) {
            if (wcChapterCache.size >= 500 && !wcChapterCache.containsKey(seriesId)) {
                wcChapterCache.clear()
            }
            return wcChapterCache.computeIfAbsent(seriesId) { ConcurrentHashMap() }
        }
    }

    private data class ImagePayload(val bytes: ByteArray, val mimeType: String)

    companion object {
        const val MODERN_USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        const val MAX_OFFLINE_IMAGE_BYTES = 45 * 1024 * 1024
        const val MAX_STREAM_IMAGE_BYTES = 60 * 1024 * 1024
        const val MAX_TEXT_RESPONSE_BYTES = 16 * 1024 * 1024
        private val safeSegmentRegex = Regex("^[a-zA-Z0-9._-]+$")
        private val hex64Regex = Regex("^[a-f0-9]{64}$")
        private val ipv4LiteralRegex = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$")

        @Volatile
        private var sharedHttpClient: OkHttpClient? = null
        private val lastCookieFlushAt = AtomicLong(0L)

        private val webViewCookieJar = object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                if (cookies.isEmpty()) return
                try {
                    val cm = CookieManager.getInstance()
                    val urlStr = url.toString()
                    for (cookie in cookies) {
                        cm.setCookie(urlStr, cookie.toString())
                    }
                    val now = System.currentTimeMillis()
                    val prev = lastCookieFlushAt.get()
                    if (now - prev >= 10_000L && lastCookieFlushAt.compareAndSet(prev, now)) {
                        cm.flush()
                    }
                } catch (_: Exception) {}
            }

            override fun loadForRequest(url: HttpUrl): List<Cookie> {
                return try {
                    val cm = CookieManager.getInstance()
                    val rawHeader = cm.getCookie(url.toString()) ?: return emptyList()
                    rawHeader.split(";").mapNotNull { pair ->
                        val trimmed = pair.trim()
                        val eqIdx = trimmed.indexOf('=')
                        if (eqIdx <= 0) return@mapNotNull null
                        val name = trimmed.substring(0, eqIdx).trim()
                        val value = trimmed.substring(eqIdx + 1).trim()
                        try {
                            Cookie.Builder()
                                .name(name)
                                .value(value)
                                .domain(url.host)
                                .path("/")
                                .build()
                        } catch (_: Exception) {
                            null
                        }
                    }
                } catch (_: Exception) {
                    emptyList()
                }
            }
        }

        private fun getOrCreateHttpClient(appCtx: Context): OkHttpClient {
            return sharedHttpClient ?: synchronized(this) {
                sharedHttpClient ?: OkHttpClient.Builder()
                    .cookieJar(webViewCookieJar)
                    .cache(Cache(File(appCtx.cacheDir, "kuroneko_http_cache"), 350L * 1024L * 1024L))
                    .callTimeout(25, TimeUnit.SECONDS)
                    .connectTimeout(15, TimeUnit.SECONDS)
                    .readTimeout(20, TimeUnit.SECONDS)
                    .writeTimeout(15, TimeUnit.SECONDS)
                    .followRedirects(true)
                    .build()
                    .also { sharedHttpClient = it }
            }
        }

        private fun isPublicIpv4(host: String, allowLoopback: Boolean): Boolean {
            if (host.all { it.isDigit() }) return false
            if (Regex("^(?:0[xX][0-9a-fA-F]+|0[0-7]+|\\d+)(?:\\.(?:0[xX][0-9a-fA-F]+|0[0-7]+|\\d+)){1,3}$").matches(host)) {
                val segs = host.split('.')
                if (segs.any { s -> s.startsWith("0x", ignoreCase = true) || (s.length > 1 && s.startsWith('0')) } || segs.size != 4) {
                    return false
                }
            }
            val match = ipv4LiteralRegex.matchEntire(host) ?: return true
            val octets = (1..4).map { match.groupValues[it].toIntOrNull() ?: return false }
            if (octets.any { it < 0 || it > 255 }) return false
            val a = octets[0]
            val b = octets[1]
            if (a == 127) return allowLoopback && b == 0 && octets[2] == 0 && octets[3] == 1
            if (a == 0 || a == 10 || a >= 224) return false
            if (a == 169 && b == 254) return false
            if (a == 172 && b in 16..31) return false
            if (a == 192 && b == 168) return false
            if (a == 100 && b in 64..127) return false
            return true
        }

        fun isSafePublicHttpUrl(rawUrl: String?, allowLocalhost: Boolean = false): Boolean {
            val trimmed = rawUrl?.trim().orEmpty()
            if (trimmed.isBlank()) return false
            val parsed = trimmed.toHttpUrlOrNull() ?: return false
            if (parsed.scheme != "http" && parsed.scheme != "https") return false
            if (parsed.username.isNotBlank() || parsed.password.isNotBlank()) return false
            val host = parsed.host.trimEnd('.').lowercase()
            if (host.isBlank()) return false
            if (host == "localhost" || host.endsWith(".localhost")) {
                return allowLocalhost
            }
            if (host.endsWith(".local") || host.endsWith(".internal") || host == "metadata.google.internal") {
                return false
            }
            if (host.contains(':')) {
                if (host == "::" || host.startsWith("fe80:") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb")) {
                    return false
                }
                if (host == "::1") return allowLocalhost
                if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("ff")) return false
                if (host.startsWith("::ffff:")) {
                    return isPublicIpv4(host.removePrefix("::ffff:"), allowLocalhost)
                }
                return true
            }
            if (!isPublicIpv4(host, allowLocalhost)) {
                return false
            }
            return host.contains('.')
        }

        fun resolveImageReferer(url: String): String {
            return when {
                url.contains("mangakatana.com", ignoreCase = true) -> "https://mangakatana.com/"
                url.contains("lowee.us", ignoreCase = true) ||
                    url.contains("compsci88.com", ignoreCase = true) ||
                    url.contains("planeptune", ignoreCase = true) ||
                    url.contains("lastation", ignoreCase = true) ||
                    url.contains("leanbox.us", ignoreCase = true) ||
                    url.contains("nepgear.us", ignoreCase = true) ||
                    url.contains("weebcentral.com", ignoreCase = true) -> "https://weebcentral.com/"
                url.contains("mangadex.org", ignoreCase = true) ||
                    url.contains("mangadex.network", ignoreCase = true) -> "https://mangadex.org/"
                url.contains("mangapill.com", ignoreCase = true) ||
                    url.contains("readdetectiveconan.com", ignoreCase = true) -> "https://mangapill.com/"
                url.contains("asuracomic", ignoreCase = true) ||
                    url.contains("asurascans", ignoreCase = true) -> "https://asurascans.com/"
                url.contains("flamecomics", ignoreCase = true) -> "https://flamecomics.xyz/"
                url.contains("thunderscans", ignoreCase = true) -> "https://thunderscans.com/"
                url.contains("vortexscans", ignoreCase = true) -> "https://vortexscans.org/"
                url.contains("webtoons.com", ignoreCase = true) ||
                    url.contains("pstatic.net", ignoreCase = true) -> "https://www.webtoons.com/"
                url.contains("afortunetellingprincess.com", ignoreCase = true) -> "https://afortunetellingprincess.com/"
                url.contains("kingofshojo.com", ignoreCase = true) -> "https://kingofshojo.com/"
                url.contains("readsololeveling.org", ignoreCase = true) -> "https://readsololeveling.org/"
                url.contains("manga18fx.com", ignoreCase = true) -> "https://manga18fx.com/"
                url.contains("kakamanga.com", ignoreCase = true) ||
                    url.contains("2xstorage", ignoreCase = true) ||
                    url.contains("mkklcdnv", ignoreCase = true) ||
                    url.contains("chapmanganato.com", ignoreCase = true) ||
                    url.contains("mangakakalot.com", ignoreCase = true) -> "https://www.kakamanga.com/"
                url.contains("nhentai.to", ignoreCase = true) ||
                    url.contains("supercdn.site", ignoreCase = true) -> "https://nhentai.to/"
                url.contains("nhentai.xxx", ignoreCase = true) ||
                    url.contains("nhentaimg.com", ignoreCase = true) -> "https://nhentai.xxx/"
                url.contains("nhentai", ignoreCase = true) -> "https://nhentai.net/"
                url.contains("toonily", ignoreCase = true) ||
                    url.contains("tnlycdn", ignoreCase = true) -> "https://toonily.com/"
                url.contains("hiperdex", ignoreCase = true) -> "https://hiperdex.com/"
                url.contains("pornwa.club", ignoreCase = true) ||
                    url.contains("manhwa18.net", ignoreCase = true) -> "https://manhwa18.net/"
                url.contains("pornwa.us", ignoreCase = true) -> "https://manhwa18.com/"
                url.contains("manhwa18.cc", ignoreCase = true) -> "https://manhwa18.cc/"
                url.contains("manhwa18", ignoreCase = true) -> "https://manhwa18.com/"
                url.contains("doujindesu", ignoreCase = true) -> "https://doujindesu.tv/"
                url.contains("manytoon", ignoreCase = true) -> "https://manytoon.com/"
                url.contains("hentairead", ignoreCase = true) -> "https://hentairead.com/"
                url.contains("asmhentai", ignoreCase = true) -> "https://asmhentai.com/"
                url.contains("hentaifox", ignoreCase = true) -> "https://hentaifox.com/"
                url.contains("imhentai", ignoreCase = true) -> "https://imhentai.xxx/"
                url.contains("allporncomic", ignoreCase = true) -> "https://allporncomic.com/"
                url.contains("e-hentai", ignoreCase = true) ||
                    url.contains("ehgt.org", ignoreCase = true) ||
                    url.contains("hath.network", ignoreCase = true) -> "https://e-hentai.org/"
                else -> {
                    val parsed = url.toHttpUrlOrNull()
                    if (parsed != null) {
                        if ((parsed.scheme == "https" && parsed.port != 443) || (parsed.scheme == "http" && parsed.port != 80)) {
                            "${parsed.scheme}://${parsed.host}:${parsed.port}/"
                        } else {
                            "${parsed.scheme}://${parsed.host}/"
                        }
                    } else {
                        "https://mangakatana.com/"
                    }
                }
            }
        }

        fun hashChapterKey(chapterKey: String): String {
            val clean = chapterKey.trim()
            if (clean.isBlank()) return ""
            return try {
                val digest = MessageDigest.getInstance("SHA-256").digest(clean.toByteArray(Charsets.UTF_8))
                digest.joinToString("") { "%02x".format(it) }
            } catch (_: Exception) {
                ""
            }
        }

        fun isSafeOfflinePathSegment(segment: String, hex64: Boolean = false): Boolean {
            if (segment.isBlank() || segment == "." || segment == ".." || segment.contains("..")) return false
            return if (hex64) hex64Regex.matches(segment) else safeSegmentRegex.matches(segment)
        }

        fun mimeTypeFromExtension(fileName: String): String {
            val lower = fileName.lowercase()
            return when {
                lower.endsWith(".png") -> "image/png"
                lower.endsWith(".webp") -> "image/webp"
                lower.endsWith(".gif") -> "image/gif"
                lower.endsWith(".avif") -> "image/avif"
                else -> "image/jpeg"
            }
        }

        private fun extensionFromMime(mimeType: String): String {
            val lower = mimeType.lowercase()
            return when {
                lower.contains("png") -> "png"
                lower.contains("webp") -> "webp"
                lower.contains("gif") -> "gif"
                lower.contains("avif") -> "avif"
                else -> "jpg"
            }
        }

        fun hasImageMagicBytes(bytes: ByteArray, len: Int = bytes.size): Boolean {
            if (len <= 0 || bytes.isEmpty()) return false
            val n = minOf(len, bytes.size)
            val isJpeg = n >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte()
            val isPng = n >= 4 &&
                bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() &&
                bytes[2] == 0x4E.toByte() && bytes[3] == 0x47.toByte()
            val isWebp = n >= 12 &&
                bytes[0] == 0x52.toByte() && bytes[1] == 0x49.toByte() &&
                bytes[2] == 0x46.toByte() && bytes[3] == 0x46.toByte() &&
                bytes[8] == 0x57.toByte() && bytes[9] == 0x45.toByte() &&
                bytes[10] == 0x42.toByte() && bytes[11] == 0x50.toByte()
            val isGif = n >= 3 &&
                bytes[0] == 0x47.toByte() && bytes[1] == 0x49.toByte() && bytes[2] == 0x46.toByte()
            val isAvif = n >= 12 &&
                bytes[4] == 0x66.toByte() && bytes[5] == 0x74.toByte() &&
                bytes[6] == 0x79.toByte() && bytes[7] == 0x70.toByte() &&
                bytes[8] == 0x61.toByte() && bytes[9] == 0x76.toByte() &&
                bytes[10] == 0x69.toByte() && (bytes[11] == 0x66.toByte() || bytes[11] == 0x73.toByte())
            return isJpeg || isPng || isWebp || isGif || isAvif
        }

        fun detectImageMimeType(url: String, rawContentType: String, bytes: ByteArray, len: Int = bytes.size): String {
            if (rawContentType.startsWith("image/", ignoreCase = true) &&
                !rawContentType.contains("octet-stream", ignoreCase = true)
            ) {
                return rawContentType
            }
            val n = minOf(len, bytes.size)
            return when {
                n >= 2 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() -> "image/jpeg"
                n >= 4 && bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() &&
                    bytes[2] == 0x4E.toByte() && bytes[3] == 0x47.toByte() -> "image/png"
                n >= 12 && bytes[0] == 0x52.toByte() && bytes[1] == 0x49.toByte() &&
                    bytes[8] == 0x57.toByte() && bytes[9] == 0x45.toByte() -> "image/webp"
                n >= 3 && bytes[0] == 0x47.toByte() && bytes[1] == 0x49.toByte() && bytes[2] == 0x46.toByte() -> "image/gif"
                n >= 12 && bytes[4] == 0x66.toByte() && bytes[5] == 0x74.toByte() &&
                    bytes[8] == 0x61.toByte() && bytes[9] == 0x76.toByte() -> "image/avif"
                url.contains(".png", ignoreCase = true) -> "image/png"
                url.contains(".webp", ignoreCase = true) -> "image/webp"
                url.contains(".avif", ignoreCase = true) -> "image/avif"
                url.contains(".gif", ignoreCase = true) -> "image/gif"
                url.contains(".svg", ignoreCase = true) -> "image/svg+xml"
                else -> "image/jpeg"
            }
        }

        private val imageAttrOrder = listOf(
            "data-src",
            "data-lazy-src",
            "data-original",
            "data-cfsrc",
            "data-srcset",
            "src",
            "srcset"
        )

        fun extractBestImgUrlFromTag(attrs: String, baseOrigin: String): String {
            for (attrName in imageAttrOrder) {
                val match = Regex("(?:^|[\\s\"'])$attrName\\s*=\\s*[\"']([^\"']+)[\"']", RegexOption.IGNORE_CASE).find(attrs)
                    ?: continue
                var rawSrc = match.groupValues[1]
                    .split(",").firstOrNull()?.trim()?.split(Regex("\\s+"))?.firstOrNull().orEmpty()
                if (rawSrc.isBlank() || rawSrc.startsWith("data:", true)) continue
                if (rawSrc.startsWith("//")) {
                    rawSrc = "https:$rawSrc"
                } else if (rawSrc.startsWith("/")) {
                    val origin = baseOrigin.trimEnd('/')
                    if (origin.isNotBlank()) rawSrc = "$origin$rawSrc"
                }
                if (rawSrc.startsWith("http://", true) || rawSrc.startsWith("https://", true)) {
                    return rawSrc
                }
            }
            return ""
        }
    }

    // Pre-populated verified catalog with direct CDN URLs (zero Vercel load)
    val catalog: List<MangaItem> = listOf(
        MangaItem(
            id = "01J76XY7E9FNDZ1DBBM6PBJPFK",
            title = "One Piece",
            englishTitle = "One Piece",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30013-BeslEMqiPhlk.jpg",
            status = "Ongoing",
            score = "9.8",
            year = "1997",
            author = "Eiichiro Oda",
            tags = listOf("Action", "Adventure", "Fantasy", "Shounen"),
            sourceName = "MangaKatana",
            totalChapters = 1120,
            latestChapter = "1120",
            description = "Gol D. Roger was known as the 'Pirate King', the strongest and most infamous being to have sailed the Grand Line. Monkey D. Luffy sets sail in search of the legendary One Piece treasure!"
        ),
        MangaItem(
            id = "01J76XY7KT7J224EBK6J816Y1Q",
            title = "One-Punch Man",
            englishTitle = "One-Punch Man",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx74347-sZpmNJ5xLwRK.jpg",
            status = "Ongoing",
            score = "9.4",
            year = "2012",
            author = "ONE & Yusuke Murata",
            tags = listOf("Action", "Comedy", "Superhero", "Supernatural"),
            sourceName = "MangaKatana",
            totalChapters = 215,
            latestChapter = "215",
            description = "Saitama is a hero who only does it for fun. After three years of training, he has grown so strong that he can defeat any enemy with a single punch."
        ),
        MangaItem(
            id = "01J76XYD7E91K8QP6CY0Y53900",
            title = "Blue Lock",
            englishTitle = "Blue Lock",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx106130-yPNeuSu75ey1.jpg",
            status = "Ongoing",
            score = "9.3",
            year = "2018",
            author = "Muneyuki Kaneshiro & Yusuke Nomura",
            tags = listOf("Action", "Sports", "Drama", "Shounen"),
            sourceName = "MangaKatana",
            totalChapters = 280,
            latestChapter = "280",
            description = "Japan's desire for World Cup glory leads the Japanese Football Association to launch a new rigorous training program to find the national team's next star striker. Three hundred high school strikers enter the Blue Lock facility!"
        ),
        MangaItem(
            id = "01J76XYE3130E1W5HKTJ7VD912",
            title = "Sakamoto Days",
            englishTitle = "Sakamoto Days",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx125828-p78Z8SflkfmO.jpg",
            status = "Ongoing",
            score = "9.4",
            year = "2020",
            author = "Yuto Suzuki",
            tags = listOf("Action", "Comedy", "Supernatural", "Shounen"),
            sourceName = "MangaKatana",
            totalChapters = 195,
            latestChapter = "195",
            description = "Taro Sakamoto was an unrivaled hitman, earning legendary status in the underworld until he fell in love, married, retired, and gained weight running a convenience store. But the criminal underworld has not forgotten him!"
        ),
        MangaItem(
            id = "01J76XYE23859ZWDP7BJ520AKY",
            title = "The Beginning After the End",
            englishTitle = "The Beginning After the End",
            coverUrl = "https://temp.compsci88.com/cover/fallback/01J76XYE23859ZWDP7BJ520AKY.jpg",
            status = "Ongoing",
            score = "9.6",
            year = "2018",
            author = "TurtleMe & Fuyuki23",
            tags = listOf("Action", "Adventure", "Fantasy", "Manhwa", "Webtoon"),
            sourceName = "WeebCentral",
            totalChapters = 185,
            latestChapter = "185",
            description = "King Grey has unrivaled strength, wealth, and prestige in a world governed by martial ability. Reincarnated into a new world filled with magic and monsters, the king has a second chance to relive his life!"
        ),
        MangaItem(
            id = "01J76XYDQ9JTWW4THBJWPXNJ9H",
            title = "A Stepmother's Fairy Tale",
            englishTitle = "The Fantasie of a Stepmother",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx111075-ZSqT1Z2XASRp.jpg",
            status = "Ongoing",
            score = "9.7",
            year = "2019",
            author = "Spice&Kitty & ORKA",
            tags = listOf("Fantasy", "Romance", "Drama", "Regression", "Manhwa"),
            sourceName = "WeebCentral",
            totalChapters = 173,
            latestChapter = "172",
            description = "The iron widow, the spider widow, male hunter, the witch of Neuwanstein Castle... Shuri Von Neuwanstein raised children who were not related to her by blood. When she was killed, she woke up seven years in the past."
        ),
        MangaItem(
            id = "webtoon:solo-leveling",
            title = "Solo Leveling",
            englishTitle = "Only I Level Up",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx105398-b673Vt5ZSuz3.jpg",
            status = "Completed",
            score = "9.7",
            year = "2018",
            author = "Chugong & DUBU",
            tags = listOf("Action", "Fantasy", "Monsters", "Manhwa", "Webtoon"),
            sourceName = "Webtoon",
            totalChapters = 200,
            latestChapter = "200",
            description = "In a world where hunters must battle deadly monsters, weak hunter Sung Jin-woo finds himself in a mysterious dual dungeon that grants him the unique ability to level up infinitely!"
        ),
        MangaItem(
            id = "01J76XYEMWA55C7XTZHP1HNARM",
            title = "Dandadan",
            englishTitle = "Dandadan",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx132029-prGF4gePdSKv.jpg",
            status = "Ongoing",
            score = "9.5",
            year = "2021",
            author = "Yukinobu Tatsu",
            tags = listOf("Action", "Comedy", "Supernatural", "Sci-Fi"),
            sourceName = "MangaKatana",
            totalChapters = 180,
            latestChapter = "180",
            description = "Momo Ayase strikes up an unusual friendship with her school's UFO fanatic, whom she nicknames 'Okarun' because he won't say his real name. Soon, ghosts, aliens, and occult battles explode!"
        ),
        MangaItem(
            id = "01J76XYFD97DRQQKK75FZB7PQH",
            title = "Gachiakuta",
            englishTitle = "Gachiakuta",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx144946-cscic3n2SwdY.jpg",
            status = "Ongoing",
            score = "9.3",
            year = "2022",
            author = "Kei Urana",
            tags = listOf("Action", "Drama", "Supernatural", "Shounen"),
            sourceName = "MangaKatana",
            totalChapters = 110,
            latestChapter = "110",
            description = "Rudo lives in the slums of a floating sphere city, despised as tribal trash. Framed for murder, he is cast down into the Abyss—a colossal garbage dump where he awakens the power to breathe life into discarded objects."
        ),
        MangaItem(
            id = "01J76XYCVRSNNY2C2QH721967B",
            title = "Chained Soldier",
            englishTitle = "Mato Seihei no Slave",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx106064-WBMhTOo7UQ20.png",
            status = "Ongoing",
            score = "9.2",
            year = "2019",
            author = "Takahiro & Yohei Takemura",
            tags = listOf("Action", "Fantasy", "Ecchi", "Supernatural"),
            sourceName = "MangaKatana",
            totalChapters = 145,
            latestChapter = "145",
            description = "When entrances to a demon realm called 'Mato' open across Japan, a special fruit gives women superpowers. Yuuki Wakura is saved by Kyouka Uzen, captain of the 7th Anti-Demon Corps, and becomes her bonded warrior."
        ),
        MangaItem(
            id = "01J76XYCYJ0P680SKX3QZ0NQD7",
            title = "Spy x Family",
            englishTitle = "Spy x Family",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx108556-NHjkz0BNJhLx.jpg",
            status = "Ongoing",
            score = "9.5",
            year = "2019",
            author = "Tatsuya Endo",
            tags = listOf("Comedy", "Action", "Supernatural", "Shounen"),
            sourceName = "MangaKatana",
            totalChapters = 108,
            latestChapter = "108",
            description = "Master spy 'Twilight' must create a fake family for an undercover peace mission. Unknown to him, his adopted daughter Anya is a telepath, and his fake wife Yor is an elite assassin!"
        ),
        MangaItem(
            id = "01J76XYFHFZ88R32BW3RXHN1WP",
            title = "The Fragrant Flower Blooms with Dignity",
            englishTitle = "Kaoru Hana wa Rin to Saku",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx140475-QEGtrmdvbpOv.jpg",
            status = "Ongoing",
            score = "9.6",
            year = "2021",
            author = "Saka Mikami",
            tags = listOf("Romance", "Slice of Life", "School", "Drama"),
            sourceName = "MangaKatana",
            totalChapters = 140,
            latestChapter = "140",
            description = "Rintaro Tsumugi, an intimidating boy from the bottom-tier Chidori High, meets Kaoruko Wakaguri, a warm customer at his family's cake shop who attends the prestigious neighboring girls' school."
        ),
        MangaItem(
            id = "01J76XY7EF75DJNQCV04HTPDZK",
            title = "Berserk",
            englishTitle = "Berserk",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30002-Cul4OeN7bYtn.jpg",
            status = "Ongoing",
            score = "9.9",
            year = "1989",
            author = "Kentaro Miura",
            tags = listOf("Action", "Dark Fantasy", "Horror", "Seinen"),
            sourceName = "MangaKatana",
            totalChapters = 376,
            latestChapter = "376",
            description = "Guts, a former mercenary known as the 'Black Swordsman', seeks vengeance against his former comrade Griffith, who sacrificed their band of brothers to become a demonic god."
        ),
        MangaItem(
            id = "01J76XYGVNHEER7G6M90C6YCTW",
            title = "World's Strongest Troll",
            englishTitle = "World's Strongest Troll",
            coverUrl = "https://mangakatana.com/imgs/cover/04e/1f/7b189.jpg",
            status = "Completed",
            score = "9.5",
            year = "2022",
            author = "Dex",
            tags = listOf("Action", "Comedy", "Fantasy", "Virtual Reality", "Manhwa"),
            sourceName = "WeebCentral",
            totalChapters = 198,
            latestChapter = "198",
            description = "Jaeyeong's chaotic VR gaming adventures in Arcadia as the legendary troll DEX who overcomes every insurmountable obstacle through sheer game knowledge and unconventional tactics!"
        ),
        MangaItem(
            id = "01J76XYFAESZTJT5AQ1SPFKYXR",
            title = "My In-Laws Are Obsessed With Me",
            englishTitle = "My In-Laws Are Obsessed With Me",
            coverUrl = "https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx142894-SRinclU1kzu9.jpg",
            status = "Ongoing",
            score = "9.6",
            year = "2021",
            author = "Seungu & Han Yoon-seol",
            tags = listOf("Fantasy", "Romance", "Reincarnation", "Drama", "Manhwa"),
            sourceName = "WeebCentral",
            totalChapters = 130,
            latestChapter = "130",
            description = "Pereshati regresses after being betrayed and poisoned by her family. To safeguard her second life, she proposes a contract marriage with the cursed Grand Duke Therdeo Lapileon."
        )
    )

    suspend fun getPopularManga(): List<MangaItem> = withContext(Dispatchers.IO) {
        catalog
    }

    suspend fun searchManga(
        query: String = "",
        source: String = "All",
        genre: String = "All"
    ): List<MangaItem> = withContext(Dispatchers.IO) {
        val q = query.trim().lowercase()
        catalog.filter { item ->
            val matchesQuery = q.isEmpty() ||
                item.title.lowercase().contains(q) ||
                (item.englishTitle?.lowercase()?.contains(q) == true) ||
                item.author.lowercase().contains(q)

            val matchesSource = source == "All" || item.sourceName.equals(source, ignoreCase = true)
            val matchesGenre = genre == "All" || item.tags.any { it.equals(genre, ignoreCase = true) }

            matchesQuery && matchesSource && matchesGenre
        }
    }

    suspend fun getMangaDetails(mangaId: String): MangaDetail = withContext(Dispatchers.IO) {
        val manga = catalog.find { it.id == mangaId }
            ?: return@withContext MangaDetail(
                manga = MangaItem(
                    id = mangaId,
                    title = mangaId,
                    englishTitle = null,
                    coverUrl = "",
                    status = "Ongoing",
                    score = "0.0",
                    year = "",
                    author = "",
                    tags = emptyList(),
                    sourceName = "",
                    totalChapters = 0,
                    latestChapter = "",
                    description = ""
                ),
                chapters = emptyList()
            )

        val chapters = (manga.totalChapters downTo 1).map { chNum ->
            ChapterItem(
                id = "${manga.id}_ch_$chNum",
                chapterNumber = chNum.toString(),
                title = "Chapter $chNum",
                releaseDate = if (chNum == manga.totalChapters) "Latest Release" else "Archived"
            )
        }

        MangaDetail(manga = manga, chapters = chapters)
    }

    private fun isAuthenticSeriesMatch(query: String, candidateTitle: String): Boolean {
        if (query.isBlank() || candidateTitle.isBlank()) return false
        val qLower = query.lowercase().trim()
        val cLower = candidateTitle.lowercase().trim()

        // Distinct series guard: 'beloved' vs 'obsessed'
        if ((qLower.contains("beloved") && cLower.contains("obsessed")) || (qLower.contains("obsessed") && cLower.contains("beloved"))) {
            return false
        }

        val qNorm = qLower.replace(Regex("[^a-z0-9]"), "")
        val cNorm = cLower.replace(Regex("[^a-z0-9]"), "")
        if (qNorm.isBlank() || cNorm.isBlank()) return false
        if (qLower == cLower || qNorm == cNorm) return true

        val minLen = Math.min(qNorm.length, cNorm.length)
        val maxLen = Math.max(qNorm.length, cNorm.length)
        if (minLen >= 8 && (cNorm.contains(qNorm) || qNorm.contains(cNorm)) && (minLen.toDouble() / maxLen) >= 0.72) {
            if ((qLower.contains("beloved") && !cLower.contains("beloved")) || (cLower.contains("beloved") && !qLower.contains("beloved"))) {
                return false
            }
            return true
        }

        val stopWords = setOf("the", "a", "an", "and", "or", "of", "in", "to", "for", "with", "are", "is", "my", "her", "his", "manga", "series")
        val qTokens = qLower.replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
            .filter { it.isNotBlank() && it.length > 1 && it !in stopWords }
        val cTokens = cLower.replace(Regex("[^a-z0-9\\s]"), " ")
            .split(Regex("\\s+"))
            .filter { it.isNotBlank() && it.length > 1 && it !in stopWords }
        if (qTokens.isEmpty() || cTokens.isEmpty()) return false

        val cTokenSet = cTokens.toSet()
        val matchedTokens = qTokens.count { token -> token in cTokenSet }
        if (qTokens.size <= 2 || cTokens.size <= 2) {
            return matchedTokens == qTokens.size && matchedTokens == cTokens.size
        }
        val denom = Math.max(qTokens.size, cTokens.size)
        val threshold = Math.max(2, Math.ceil(denom * 0.72).toInt())
        return matchedTokens >= threshold
    }

    private fun searchWeebCentralSeries(title: String): String? {
        if (title.isBlank()) return null
        return try {
            val q = URLEncoder.encode(title.trim(), "UTF-8")
            val url = "https://weebcentral.com/search/data?text=$q"
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://weebcentral.com/")
                .build()
            liveClient.newCall(request).execute().use { resp ->
                if (resp.isSuccessful) {
                    val html = resp.body?.string().orEmpty()
                    val articles = html.split("<article class=\"bg-base-300").drop(1)
                    for (art in articles) {
                        val idMatcher = Pattern.compile("/series/([0-9A-Z]{26})(?:/([^\"/?#\\s]+))?", Pattern.CASE_INSENSITIVE).matcher(art)
                        if (!idMatcher.find()) continue
                        val seriesId = idMatcher.group(1).orEmpty()
                        val slugTitle = idMatcher.group(2)?.replace("-", " ")?.replace("_", " ") ?: ""

                        val titleMatcher = Pattern.compile("alt=\"([^\"]+)\\s+cover\"", Pattern.CASE_INSENSITIVE).matcher(art)
                        val foundTitle = if (titleMatcher.find()) titleMatcher.group(1).orEmpty().trim() else slugTitle

                        if (isAuthenticSeriesMatch(title, foundTitle) || (slugTitle.isNotBlank() && isAuthenticSeriesMatch(title, slugTitle))) {
                            return seriesId
                        }
                    }
                }
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun searchKatanaSlug(query: String): String? {
        if (query.isBlank()) return null
        return try {
            val q = URLEncoder.encode(query.trim(), "UTF-8")
            val searchUrl = "https://mangakatana.com/?search=$q&search_by=book_name"
            val sReq = Request.Builder()
                .url(searchUrl)
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://mangakatana.com/")
                .build()
            liveClient.newCall(sReq).execute().use { sResp ->
                if (sResp.isSuccessful) {
                    val sHtml = sResp.body?.string().orEmpty()
                    val cardPattern = Pattern.compile("<h3 class=\"title\"[^>]*>\\s*<a[^>]*href=\"https?://mangakatana\\.com/manga/([^\"/?#]+)\"[^>]*>([\\s\\S]*?)</a>", Pattern.CASE_INSENSITIVE)
                    val cardMatcher = cardPattern.matcher(sHtml)
                    while (cardMatcher.find()) {
                        val candidateSlug = cardMatcher.group(1).orEmpty()
                        val candidateTitle = cardMatcher.group(2).orEmpty().replace(Regex("<[^>]+>"), "").trim()
                        if (isAuthenticSeriesMatch(query, candidateTitle) || isAuthenticSeriesMatch(query, candidateSlug.replace(Regex("[-.]"), " "))) {
                            return candidateSlug
                        }
                    }
                }
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private data class AniListMeta(val isAdult: Boolean, val titles: List<String>)

    private fun fetchAniListMeta(mangaId: String, title: String): AniListMeta {
        val results = mutableListOf<String>()
        var isAdult = false
        try {
            val cleanId = mangaId.replace(Regex("^anilist:"), "").toIntOrNull()
            val bodyObj = if (cleanId != null) {
                JSONObject().apply {
                    put("query", "query (\$id: Int) { Media(id: \$id, type: MANGA) { isAdult title { romaji english native userPreferred } synonyms } }")
                    put("variables", JSONObject().apply { put("id", cleanId) })
                }
            } else if (title.isNotBlank()) {
                JSONObject().apply {
                    put("query", "query (\$search: String) { Media(search: \$search, type: MANGA) { isAdult title { romaji english native userPreferred } synonyms } }")
                    put("variables", JSONObject().apply { put("search", title) })
                }
            } else {
                return AniListMeta(false, emptyList())
            }

            val reqBody = bodyObj.toString().toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
            val req = Request.Builder()
                .url("https://graphql.anilist.co")
                .post(reqBody)
                .build()
            liveClient.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) {
                    val json = JSONObject(resp.body?.string().orEmpty())
                    val media = json.optJSONObject("data")?.optJSONObject("Media")
                    if (media != null) {
                        isAdult = media.optBoolean("isAdult", false)
                        val tObj = media.optJSONObject("title")
                        tObj?.optString("romaji")?.takeIf { it.isNotBlank() }?.let { results.add(it) }
                        tObj?.optString("english")?.takeIf { it.isNotBlank() }?.let { results.add(it) }
                        tObj?.optString("userPreferred")?.takeIf { it.isNotBlank() }?.let { results.add(it) }
                        val syns = media.optJSONArray("synonyms")
                        if (syns != null) {
                            for (i in 0 until syns.length()) {
                                val s = syns.optString(i)
                                if (s.isNotBlank()) results.add(s)
                            }
                        }
                    }
                }
            }
        } catch (_: Exception) {}
        return AniListMeta(isAdult, results.distinct().take(4))
    }

    private fun fetchAniListSynonyms(mangaId: String, title: String): List<String> =
        fetchAniListMeta(mangaId, title).titles.take(3)

    private fun resolveWeebCentralSeries(mangaId: String, requestedTitle: String): String? {
        if (mangaId.startsWith("m18:") || mangaId.startsWith("manga18:") || mangaId.startsWith("toonily:") || mangaId.startsWith("ext:") || mangaId.startsWith("md:") || mangaId.startsWith("anilist:")) {
            return null
        }
        val cleanMid = mangaId.replace(Regex("^(wc:|wc_)"), "").trim()
        if (cleanMid.matches(Regex("^[0-9A-Za-z]{26}$"))) return cleanMid

        val direct = wcSeriesMap[mangaId] ?: wcSeriesMap[cleanMid]
        if (direct != null) return direct

        val t = requestedTitle.lowercase().trim()
        val m = mangaId.lowercase().trim()
        return when {
            t == "my in-laws are obsessed with me" || m.contains("obsessed-with-me") -> "01J76XYFAESZTJT5AQ1SPFKYXR"
            t.contains("hole is open") || t.contains("seitokai") -> "01J76XYHGCQ2A1VG5KYTNHEHKF"
            t.contains("strongest troll") || m.contains("strongest-troll") -> "01J76XYGVNHEER7G6M90C6YCTW"
            t == "solo leveling" || t == "only i level up" || m == "webtoon:solo-leveling" || m.contains("solo-leveling") -> "01J76XYCPSY3C4BNPBRY8JMCBE"
            t.contains("omniscient reader") || m.contains("omniscient-reader") -> "01J76XYDMWWJX3T4BFWR84FQQK"
            t == "nano machine" || m.contains("nano-machine") -> "01J76XYDT7H7ANER8KJG5R9SJV"
            t.contains("greatest estate developer") || m.contains("estate-developer") -> "01J76XYF6V9BDFSRRTY2C65SBS"
            t.contains("mount hua") || t.contains("blossoming blade") -> "01J76XYEVCSS5ANBCJZ4ZF9P65"
            t.contains("doom breaker") || t.contains("suicidal battle god") -> "01J76XYEZ1BQJM22H3RREE1XMG"
            t.contains("surviving the game as a barbarian") || m.contains("surviving-game-barbarian") -> "01J76XYG976314R2DM2DKQRBGS"
            t.contains("damn reincarnation") || t.contains("blasted reincarnated") -> "01J76XYG12YTB3J27FVBM256V8"
            t.contains("stepmother's fairy tale") || t.contains("fantasie of a stepmother") || m.contains("a-stepmothers-fairy-tale") -> "01J76XYDQ9JTWW4THBJWPXNJ9H"
            t == "lookism" || m.contains("lookism") -> "01J76XYBD282Y3XKX0KRGD64Q5"
            t == "tower of god" || m.contains("tower-of-god") -> "01J76XY7M0W9WWJ55VJYYB2J1S"
            t == "wind breaker" || m.contains("wind-breaker") -> "01J76XYA1TQYKV6W4BCMR2WD5M"
            t == "one piece" || m.contains("one-piece") -> "01J76XY7E9FNDZ1DBBM6PBJPFK"
            t == "berserk" || m.contains("berserk") -> "01J76XY7EF75DJNQCV04HTPDZK"
            else -> null
        }
    }

    private fun findWeebCentralChapterId(seriesId: String, chNum: String): String? {
        val seriesCache = wcChapterCache[seriesId]
        val cleanChNum = chNum.replace(Regex("[^0-9.]"), "")
        if (seriesCache != null) {
            val direct = seriesCache[cleanChNum] ?: seriesCache[chNum]
            if (direct != null) return direct
            val dbl = cleanChNum.toDoubleOrNull()
            if (dbl != null) {
                val matched = seriesCache.entries.find { it.key.toDoubleOrNull() == dbl }?.value
                if (matched != null) return matched
            }
        }
        try {
            val url = "https://weebcentral.com/series/$seriesId/full-chapter-list"
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://weebcentral.com/")
                .build()

            liveClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val html = response.body?.string().orEmpty()
                    val chPattern = Pattern.compile(
                        "<a[^>]+href=\"[^\"]*chapters/([0-9A-Z]{26})\"[^>]*>([\\s\\S]*?)</a>",
                        Pattern.CASE_INSENSITIVE
                    )
                    val matcher = chPattern.matcher(html)
                    val map = getOrCreateWcChapterMap(seriesId)

                    while (matcher.find()) {
                        val chapId = matcher.group(1).orEmpty()
                        val rawText = matcher.group(2).orEmpty().replace(Regex("<[^>]+>"), " ").trim()
                        val cleanText = rawText.replace(Regex("\\s+"), " ").replace(Regex("Last Read.*", RegexOption.IGNORE_CASE), "").trim()
                        val numMatch = Regex("(?:Chapter|Ch\\.?|Episode|Ep\\.?)\\s*([0-9.]+)", RegexOption.IGNORE_CASE).find(cleanText)
                            ?: Regex("([0-9.]+)").find(cleanText)
                        val num = numMatch?.groupValues?.getOrNull(1)
                        if (!num.isNullOrBlank()) {
                            map[num] = chapId
                        }
                    }
                    val direct = map[cleanChNum] ?: map[chNum]
                    if (direct != null) return direct
                    val dbl = cleanChNum.toDoubleOrNull()
                    if (dbl != null) {
                        return map.entries.find { it.key.toDoubleOrNull() == dbl }?.value
                    }
                }
            }
        } catch (_: Exception) {}
        return null
    }

    private fun resolveKatanaSlug(mangaId: String, requestedTitle: String): String? {
        if (mangaId.startsWith("m18:") || mangaId.startsWith("manga18:") || mangaId.startsWith("toonily:") || mangaId.startsWith("ext:") || mangaId.startsWith("md:") || mangaId.startsWith("anilist:")) {
            return null
        }
        val direct = slugMap[mangaId]
        if (direct != null) return direct

        val t = requestedTitle.lowercase().trim()
        val m = mangaId.lowercase().trim()
        return when {
            t == "one piece" || m.contains("one-piece") -> "one-piece.49"
            t == "one-punch man" || t == "one punch man" || m.contains("one-punch") -> "one-punch-man.163"
            t == "blue lock" || m.contains("blue-lock") -> "blue-lock.20912"
            t == "sakamoto days" || m.contains("sakamoto-days") -> "sakamoto-days.25555"
            t == "the beginning after the end" || m.contains("beginning-after-the-end") -> "the-beginning-after-the-end.20235"
            t.contains("stepmother's fairy tale") || t.contains("fantasie of a stepmother") || m.contains("a-stepmothers-fairy-tale") -> "a-stepmothers-fairy-tale.23902"
            t == "solo leveling" || t == "only i level up" || m.contains("solo-leveling") -> "solo-leveling.20815"
            t == "dandadan" || m.contains("dandadan") -> "dandadan.25883"
            t == "gachiakuta" || m.contains("gachiakuta") -> "gachiakuta.26574"
            t == "chained soldier" || t.contains("mato seihei no slave") -> "mato-seihei-no-slave.22152"
            t == "spy x family" || m.contains("spy-x-family") -> "spy-x-family.21980"
            t.contains("fragrant flower blooms") -> "the-fragrant-flower-blooms-with-dignity.26462"
            t == "berserk" || m.contains("berserk") -> "berserk.1087"
            t == "lookism" || m.contains("lookism") -> "lookism.693"
            t == "tower of god" || m.contains("tower-of-god") -> "tower-of-god.465"
            t.contains("strongest troll") || m.contains("strongest-troll") -> "worlds-strongest-troll.26644"
            t == "death note" || m.contains("death-note") -> "death-note.235"
            t == "chainsaw man" || m.contains("chainsaw-man") -> "chainsaw-man.21890"
            t == "jujutsu kaisen" || m.contains("jujutsu-kaisen") -> "jujutsu-kaisen.20224"
            t == "wind breaker" || m.contains("wind-breaker") -> "wind-breaker.467"
            t == "eleceed" || m.contains("eleceed") -> "eleceed.115"
            t == "naruto" || m.contains("naruto") -> "naruto.1205"
            t == "bleach" || m.contains("bleach") -> "bleach.47"
            t.contains("demon slayer") || m.contains("demon-slayer") -> "demon-slayer-kimetsu-no-yaiba.1293"
            t == "hunter x hunter" || m.contains("hunter-x-hunter") -> "hunter-x-hunter.102"
            t == "vinland saga" || m.contains("vinland-saga") -> "vinland-saga.81"
            t == "kingdom" || m.contains("kingdom") -> "kingdom.92"
            t == "vagabond" || m.contains("vagabond") -> "vagabond.84"
            t.contains("kaiju no") || m.contains("kaiju-no-8") -> "kaiju-no-8.25203"
            t == "black clover" || m.contains("black-clover") -> "black-clover.15582"
            t == "my hero academia" || m.contains("boku-no-hero-academia") -> "boku-no-hero-academia.1325"
            t.contains("omniscient reader") || m.contains("omniscient-reader") -> "omniscient-readers-viewpoint.24837"
            t == "nano machine" || m.contains("nano-machine") -> "nano-machine.25193"
            t.contains("greatest estate developer") || m.contains("greatest-estate-developer") -> "the-greatest-estate-developer.26244"
            t == "magic emperor" || m.contains("magic-emperor") -> "magic-emperor.23439"
            t.contains("mount hua") || t.contains("blossoming blade") -> "return-of-the-blossoming-blade.25807"
            t.contains("doom breaker") || t.contains("suicidal battle god") -> "reincarnation-of-the-suicidal-battle-god.25816"
            t.contains("surviving the game as a barbarian") || m.contains("surviving-game-barbarian") -> "surviving-the-game-as-a-barbarian.27138"
            t.contains("damn reincarnation") || t.contains("blasted reincarnated") -> "damn-reincarnation.26360"
            else -> null
        }
    }

    private fun isBackendManagedPrefix(id: String): Boolean =
        Regex("^(?:asura|flame|thunder|mk|vortex|webtoon)(?:_ch)?:", RegexOption.IGNORE_CASE).containsMatchIn(id)

    suspend fun getChapterPages(
        mangaId: String,
        chapterId: String,
        requestedChNum: String = "",
        requestedTitle: String = ""
    ): List<ReaderPage> = withContext(Dispatchers.IO) {
        if (isBackendManagedPrefix(chapterId)) {
            return@withContext emptyList()
        }
        val num = if (requestedChNum.isNotBlank()) {
            requestedChNum.replace(Regex("[^0-9.]"), "").ifEmpty { "1" }
        } else {
            Regex("(?:chapter-|:c|:ch|:ep|:)([0-9.]+)").find(chapterId)?.groupValues?.get(1)
                ?: Regex("([0-9.]+)").findAll(chapterId).lastOrNull()?.value
                ?: "1"
        }

        val isAniListTarget = mangaId.startsWith("anilist:") || chapterId.startsWith("anilist_ch:")
        val prefetchedAniMeta = if (isAniListTarget && requestedTitle.isNotBlank()) {
            fetchAniListMeta(mangaId, requestedTitle)
        } else {
            null
        }

        val isExplicitNsfw = mangaId.startsWith("m18:") || mangaId.startsWith("manga18:") ||
            mangaId.startsWith("toonily:") || chapterId.startsWith("toonily_ch:") ||
            chapterId.startsWith("toonily:") || mangaId.startsWith("ext:") ||
            chapterId.startsWith("m18_ch:") || chapterId.startsWith("ext_ch:")

        // 0a. Toonily direct adult chapter resolution (handled before any SFW fallback)
        if (chapterId.startsWith("toonily_ch:") || chapterId.startsWith("toonily:") || mangaId.startsWith("toonily:")) {
            try {
                val targetUrl = resolveToonilyChapterUrl(chapterId, mangaId, num)
                if (targetUrl.isNotBlank()) {
                    ensureToonilyMatureCookie(targetUrl)
                    val request = Request.Builder()
                        .url(targetUrl)
                        .header("User-Agent", webViewUserAgent)
                        .header("Referer", "https://toonily.com/")
                        .header("Cookie", "toonily-mature=1")
                        .build()
                    liveClient.newCall(request).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val html = readBoundedBody(resp.body)
                            val pageList = extractToonilyReaderImages(html, targetUrl)
                            if (pageList.isNotEmpty()) {
                                return@withContext pageList
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        // 0. Manga18fx direct adult chapter resolution (handled before any SFW fallback)
        if (chapterId.startsWith("m18_ch:") || chapterId.startsWith("m18:") || mangaId.startsWith("m18:") || mangaId.startsWith("manga18:")) {
            try {
                val parts = chapterId.replace(Regex("^(m18_ch:|m18:)"), "").split(":")
                val m18Slug = parts.getOrNull(0)?.takeIf { it.isNotBlank() }
                    ?: mangaId.replace(Regex("^(m18:|manga18:|manga18fx:)"), "").trimEnd('/')
                val chSlug = if (parts.size > 1 && parts[1].isNotBlank()) parts[1] else "chapter-$num"
                if (m18Slug.isNotBlank()) {
                    val url = "https://manga18fx.com/manga/$m18Slug/$chSlug"
                    val request = Request.Builder()
                        .url(url)
                        .header("User-Agent", webViewUserAgent)
                        .header("Referer", "https://manga18fx.com/")
                        .build()
                    liveClient.newCall(request).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val html = readBoundedBody(resp.body)
                            val containerMatch = Pattern.compile("<div[^>]+class=[\"'][^\"']*(?:reading-content|read-content|chapter-content|wp-manga-chapter)[^\"']*[\"'][^>]*>([\\s\\S]{0,120000})", Pattern.CASE_INSENSITIVE).matcher(html)
                            val scanHtml = if (containerMatch.find()) containerMatch.group(1).orEmpty() else html
                            val hasContainer = scanHtml != html
                            val pageList = extractHtmlImagePages(scanHtml, "https://manga18fx.com") { lower ->
                                hasContainer || lower.contains("/online/") || lower.contains("/webtoon/") || lower.contains("/wp-manga/") || Regex("\\.(jpg|jpeg|png|webp|avif)").containsMatchIn(lower)
                            }
                            if (pageList.isNotEmpty()) {
                                return@withContext pageList
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        if (isExplicitNsfw) {
            return@withContext emptyList()
        }

        val allowSfwFallback = prefetchedAniMeta?.isAdult != true

        // 1. Direct MangaPill Scraper (One Piece, Berserk, Death Note, Bleach, Naruto, Chainsaw Man, Jujutsu Kaisen, etc.)
        if (allowSfwFallback && (chapterId.matches(Regex("^[0-9]+-[0-9]+/.*")) || chapterId.startsWith("mp:") || mangaId.matches(Regex("^[0-9]+/[a-z0-9-]+")))) {
            try {
                var mpPath = chapterId.replace(Regex("^mp:"), "").trim()
                if (!mpPath.contains("/")) {
                    val pMatch = Regex("^([0-9]+)").find(mangaId)?.value
                    val slugMatch = Regex("/([a-z0-9-]+)").find(mangaId)?.groupValues?.get(1)
                    if (pMatch != null && slugMatch != null) {
                        val parsedN = num.toDoubleOrNull() ?: 1.0
                        val code = 10000000 + (parsedN * 1000).toInt()
                        mpPath = "$pMatch-$code/$slugMatch-chapter-$num"
                    }
                }
                val url = "https://mangapill.com/chapters/$mpPath"
                val request = Request.Builder()
                    .url(url)
                    .header("User-Agent", webViewUserAgent)
                    .header("Referer", "https://mangapill.com/")
                    .build()

                liveClient.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        val html = response.body?.string().orEmpty()
                        val imgPattern = Pattern.compile("<img[^>]+(?:data-src|src)=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE)
                        val matcher = imgPattern.matcher(html)
                        val pageList = mutableListOf<ReaderPage>()
                        var pageCount = 1
                        while (matcher.find()) {
                            val src = matcher.group(1).orEmpty()
                            if (src.contains("mangapill.com") || src.contains("readdetectiveconan.com")) {
                                pageList.add(ReaderPage(pageNumber = pageCount++, imageUrl = src))
                            }
                        }
                        if (pageList.isNotEmpty()) {
                            return@withContext pageList
                        }
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }

        // 2. WeebCentral direct or resolved chapter fetch
        var wcChapId: String? = null
        val rawWc = chapterId.replace(Regex("^(wc_ch:|wc:)"), "").trim()
        if (rawWc.contains(":")) {
            val potSeries = rawWc.substringBefore(":")
            val potNum = rawWc.substringAfter(":").replace(Regex("[^0-9.]"), "").ifEmpty { num }
            if (potSeries.matches(Regex("^[0-9A-Za-z]{26}$"))) {
                wcChapId = findWeebCentralChapterId(potSeries, potNum)
            }
        } else if (rawWc.matches(Regex("^[0-9A-Za-z]{26}$"))) {
            if (wcSeriesMap.values.contains(rawWc)) {
                wcChapId = findWeebCentralChapterId(rawWc, num)
            } else {
                wcChapId = rawWc
            }
        }

        val candidateTitles = mutableListOf<String>()
        if (requestedTitle.isNotBlank()) candidateTitles.add(requestedTitle)
        if (mangaId.isNotBlank() && !mangaId.startsWith("anilist:") && !mangaId.startsWith("wc:") && !mangaId.startsWith("kat:")) {
            candidateTitles.add(mangaId.replace(Regex("[-_:]"), " "))
        }

        if (allowSfwFallback && (wcChapId.isNullOrBlank() || !wcChapId.matches(Regex("^[0-9A-Za-z]{26}$")))) {
            var wcSeriesId = resolveWeebCentralSeries(mangaId, requestedTitle)
            if (wcSeriesId == null) {
                for (cand in candidateTitles) {
                    val found = searchWeebCentralSeries(cand)
                    if (found != null) {
                        wcSeriesId = found
                        break
                    }
                }
            }
            if (wcSeriesId == null && (mangaId.startsWith("anilist:") || chapterId.startsWith("anilist_ch:"))) {
                val syns = fetchAniListSynonyms(mangaId, requestedTitle)
                for (s in syns) {
                    val found = searchWeebCentralSeries(s)
                    if (found != null) {
                        wcSeriesId = found
                        break
                    }
                }
            }
            if (wcSeriesId != null) {
                wcChapId = findWeebCentralChapterId(wcSeriesId, num)
            }
        }

        if (allowSfwFallback && !wcChapId.isNullOrBlank() && wcChapId.matches(Regex("^[0-9A-Za-z]{26}$"))) {
            try {
                val url = "https://weebcentral.com/chapters/$wcChapId/images?is_prev=False&current_page=1&reading_style=long_strip"
                val request = Request.Builder()
                    .url(url)
                    .header("User-Agent", webViewUserAgent)
                    .header("Referer", "https://weebcentral.com/")
                    .build()

                liveClient.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        val html = response.body?.string().orEmpty()
                        val imgPattern = Pattern.compile("<img[^>]+src=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE)
                        val matcher = imgPattern.matcher(html)
                        val pageList = mutableListOf<ReaderPage>()
                        var pageCount = 1

                        while (matcher.find()) {
                            val src = matcher.group(1).orEmpty()
                            if (src.isNotBlank() && !src.contains("brand") && !src.contains("logo") && !src.contains("favicon") && !src.contains("static")) {
                                pageList.add(ReaderPage(pageNumber = pageCount++, imageUrl = src))
                            }
                        }
                        if (pageList.isNotEmpty()) {
                            return@withContext pageList
                        }
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }

        // 3. MangaKatana resolution
        var slug: String? = null
        var specificChSlug: String? = null
        if (chapterId.startsWith("kat_ch:")) {
            val parts = chapterId.replace("kat_ch:", "").split(":")
            slug = parts.firstOrNull()
            specificChSlug = if (parts.size > 1) parts[1] else "c$num"
        } else {
            slug = resolveKatanaSlug(mangaId, requestedTitle)
            specificChSlug = "c$num"
        }

        if (allowSfwFallback && slug == null) {
            if (requestedTitle.isNotBlank()) {
                slug = searchKatanaSlug(requestedTitle)
            }
            if (slug == null) {
                for (cand in candidateTitles) {
                    val s = searchKatanaSlug(cand)
                    if (s != null) {
                        slug = s
                        break
                    }
                }
            }
            if (slug == null && (mangaId.startsWith("anilist:") || chapterId.startsWith("anilist_ch:"))) {
                val syns = fetchAniListSynonyms(mangaId, requestedTitle)
                for (s in syns) {
                    val sSlug = searchKatanaSlug(s)
                    if (sSlug != null) {
                        slug = sSlug
                        break
                    }
                }
            }
        }

        if (allowSfwFallback && slug != null) {
            try {
                val targetSlug = if (!specificChSlug.isNullOrBlank()) specificChSlug else "c$num"
                val url = "https://mangakatana.com/manga/$slug/$targetSlug"
                val request = Request.Builder()
                    .url(url)
                    .header("User-Agent", webViewUserAgent)
                    .header("Referer", "https://mangakatana.com/")
                    .build()

                liveClient.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        val html = readBoundedBody(response.body)
                        var bestUrls = emptyList<String>()

                        // Prioritize MangaKatana's primary `var thzq = [...]` image array first
                        val thzqPattern = Pattern.compile("var\\s+thzq\\s*=\\s*\\[([^\\]]+)\\]", Pattern.CASE_INSENSITIVE)
                        val thzqMatcher = thzqPattern.matcher(html)
                        if (thzqMatcher.find()) {
                            val content = thzqMatcher.group(1).orEmpty()
                            val urlPattern = Pattern.compile("['\"](https?://[^'\"]+)['\"]")
                            val urlMatcher = urlPattern.matcher(content)
                            val urls = mutableListOf<String>()
                            while (urlMatcher.find()) {
                                val u = urlMatcher.group(1)
                                if (!u.isNullOrBlank()) urls.add(u)
                            }
                            bestUrls = urls
                        }

                        if (bestUrls.isEmpty()) {
                            val anyArrPattern = Pattern.compile("var\\s+[a-zA-Z0-9_]+\\s*=\\s*\\[([^\\]]*https?:[^\\]]*)\\]", Pattern.CASE_INSENSITIVE)
                            val anyMatcher = anyArrPattern.matcher(html)
                            while (anyMatcher.find()) {
                                val content = anyMatcher.group(1).orEmpty()
                                val urlPattern = Pattern.compile("['\"](https?://[^'\"]+)['\"]")
                                val urlMatcher = urlPattern.matcher(content)
                                val urls = mutableListOf<String>()
                                while (urlMatcher.find()) {
                                    val u = urlMatcher.group(1)
                                    if (!u.isNullOrBlank()) urls.add(u)
                                }
                                if (urls.size > bestUrls.size) {
                                    bestUrls = urls
                                }
                            }
                        }

                        if (bestUrls.isNotEmpty()) {
                            val pageList = bestUrls.mapIndexed { idx, u ->
                                ReaderPage(pageNumber = idx + 1, imageUrl = u)
                            }
                            return@withContext pageList
                        }
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }

        // 4. A Fortune-Telling Princess direct CDN
        if (allowSfwFallback && !mangaId.startsWith("anilist:") && (mangaId.contains("fortune-telling") || chapterId.contains("ftp") || requestedTitle.contains("fortune-telling princess", true))) {
            val pageList = (1..28).map { p ->
                ReaderPage(pageNumber = p, imageUrl = "https://afortunetellingprincess.com/wp-content/uploads/manga/a-fortune-telling-princess-manhwa/chapter-$num/$p.jpg")
            }
            return@withContext pageList
        }

        // 4b. AniList 18+ Adult search on Manga18fx before MangaDex fallback
        if (isAniListTarget && requestedTitle.isNotBlank()) {
            val aniMeta = prefetchedAniMeta ?: fetchAniListMeta(mangaId, requestedTitle)
            if (aniMeta.isAdult) {
                for (candTitle in aniMeta.titles.take(2)) {
                    try {
                        val searchUrl = "https://manga18fx.com/search?q=${URLEncoder.encode(candTitle, "UTF-8")}"
                        val sReq = Request.Builder()
                            .url(searchUrl)
                            .header("User-Agent", webViewUserAgent)
                            .header("Referer", "https://manga18fx.com/")
                            .build()
                        liveClient.newCall(sReq).execute().use { sResp ->
                            if (sResp.isSuccessful) {
                                val sHtml = readBoundedBody(sResp.body)
                                val cardPat = Pattern.compile("<a[^>]+href=\"(?:https?://manga18fx\\.com)?/manga/([^\"#?/]+)/?\"[^>]*?(?:title=\"([^\"]+)\")?", Pattern.CASE_INSENSITIVE)
                                val cardM = cardPat.matcher(sHtml)
                                while (cardM.find()) {
                                    val slugFound = cardM.group(1).orEmpty()
                                    val titleFound = cardM.group(2).orEmpty().ifBlank { slugFound.replace("-", " ") }
                                    if (!isAuthenticSeriesMatch(candTitle, titleFound) && !isAuthenticSeriesMatch(requestedTitle, titleFound)) continue
                                    val chUrl = "https://manga18fx.com/manga/$slugFound/chapter-$num"
                                    val chReq = Request.Builder().url(chUrl).header("User-Agent", webViewUserAgent).header("Referer", "https://manga18fx.com/").build()
                                    liveClient.newCall(chReq).execute().use { chResp ->
                                        if (chResp.isSuccessful) {
                                            val chHtml = readBoundedBody(chResp.body)
                                            val pagesOut = extractHtmlImagePages(chHtml, "https://manga18fx.com") { lower ->
                                                lower.contains("/online/") || lower.contains("/webtoon/") || lower.contains("/wp-manga/")
                                            }
                                            if (pagesOut.isNotEmpty()) return@withContext pagesOut
                                        }
                                    }
                                }
                            }
                        }
                    } catch (_: Exception) {}
                }
                // Strictly check erotica/pornographic MangaDex only — never fall into SFW fallback for 18+ entries
                val cleanNum = num.replace(Regex("[^0-9.]"), "")
                for (candTitle in aniMeta.titles.take(2)) {
                    try {
                        val mdQ = URLEncoder.encode(candTitle.trim(), "UTF-8")
                        val mdUrl = "https://api.mangadex.org/manga?title=$mdQ&limit=3&contentRating[]=erotica&contentRating[]=pornographic"
                        val mdReq = Request.Builder().url(mdUrl).header("User-Agent", "KuroNekoMobile/1.0").build()
                        liveClient.newCall(mdReq).execute().use { mdResp ->
                            if (mdResp.isSuccessful) {
                                val mdJson = JSONObject(mdResp.body?.string().orEmpty())
                                val dataArr = mdJson.optJSONArray("data")
                                if (dataArr != null) {
                                    for (di in 0 until dataArr.length()) {
                                        val dObj = dataArr.getJSONObject(di)
                                        val mdTitle = dObj.optJSONObject("attributes")?.optJSONObject("title")?.optString("en").orEmpty()
                                        if (mdTitle.isNotBlank() && !isAuthenticSeriesMatch(candTitle, mdTitle) && !isAuthenticSeriesMatch(requestedTitle, mdTitle)) {
                                            continue
                                        }
                                        val mdId = dObj.optString("id")
                                        if (mdId.isNotBlank()) {
                                            val feedUrl = "https://api.mangadex.org/manga/$mdId/feed?translatedLanguage[]=en&order[chapter]=asc&limit=300&contentRating[]=erotica&contentRating[]=pornographic"
                                            val feedReq = Request.Builder().url(feedUrl).header("User-Agent", "KuroNekoMobile/1.0").build()
                                            liveClient.newCall(feedReq).execute().use { feedResp ->
                                                if (feedResp.isSuccessful) {
                                                    val chArr = JSONObject(feedResp.body?.string().orEmpty()).optJSONArray("data")
                                                    if (chArr != null) {
                                                        var targetMdChId: String? = null
                                                        for (ci in 0 until chArr.length()) {
                                                            val chObj = chArr.getJSONObject(ci)
                                                            val attrs = chObj.optJSONObject("attributes") ?: continue
                                                            if (attrs.optInt("pages", 0) == 0 || attrs.optString("externalUrl").isNotBlank()) continue
                                                            val chVal = attrs.optString("chapter").trim()
                                                            if (chVal == cleanNum || (chVal.toDoubleOrNull() != null && chVal.toDouble() == cleanNum.toDoubleOrNull())) {
                                                                targetMdChId = chObj.optString("id")
                                                                break
                                                            }
                                                        }
                                                        if (!targetMdChId.isNullOrBlank()) {
                                                            val atHomeReq = Request.Builder().url("https://api.mangadex.org/at-home/server/$targetMdChId").header("User-Agent", "KuroNekoMobile/1.0").build()
                                                            liveClient.newCall(atHomeReq).execute().use { atResp ->
                                                                if (atResp.isSuccessful) {
                                                                    val atJson = JSONObject(atResp.body?.string().orEmpty())
                                                                    val bUrl = atJson.optString("baseUrl")
                                                                    val chObj = atJson.optJSONObject("chapter")
                                                                    val hash = chObj?.optString("hash")
                                                                    val dataArr = chObj?.optJSONArray("data")
                                                                    val hasData = dataArr != null && dataArr.length() > 0
                                                                    val folder = if (hasData) "data" else "data-saver"
                                                                    val files = if (hasData) dataArr else (chObj?.optJSONArray("dataSaver") ?: dataArr)
                                                                    if (bUrl.isNotBlank() && !hash.isNullOrBlank() && files != null) {
                                                                        val pageList = (0 until files.length()).map { idx ->
                                                                            ReaderPage(pageNumber = idx + 1, imageUrl = "$bUrl/$folder/$hash/${files.getString(idx)}")
                                                                        }
                                                                        if (pageList.isNotEmpty()) return@withContext pageList
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    } catch (_: Exception) {}
                }
                return@withContext emptyList()
            }
        }

        // 3. MangaDex fallback
        if (chapterId.startsWith("md_ch:") || chapterId.startsWith("md:")) {
            val mdId = chapterId.replace(Regex("^(md_ch:|md:)"), "")
            try {
                val url = "https://api.mangadex.org/at-home/server/$mdId"
                val request = Request.Builder().url(url).header("User-Agent", "KuroNekoMobile/1.0").build()
                liveClient.newCall(request).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val body = resp.body?.string().orEmpty()
                        val json = JSONObject(body)
                        val bUrl = json.optString("baseUrl")
                        val chObj = json.optJSONObject("chapter")
                        val hash = chObj?.optString("hash")
                        val dataArr = chObj?.optJSONArray("data")
                        val hasData = dataArr != null && dataArr.length() > 0
                        val folder = if (hasData) "data" else "data-saver"
                        val files = if (hasData) dataArr else (chObj?.optJSONArray("dataSaver") ?: dataArr)
                        if (bUrl.isNotBlank() && !hash.isNullOrBlank() && files != null) {
                            val pageList = mutableListOf<ReaderPage>()
                            for (i in 0 until files.length()) {
                                val file = files.getString(i)
                                pageList.add(ReaderPage(pageNumber = i + 1, imageUrl = "$bUrl/$folder/$hash/$file"))
                            }
                            if (pageList.isNotEmpty()) {
                                return@withContext pageList
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        // 4. Dynamic MangaDex title search fallback
        if (requestedTitle.isNotBlank()) {
            try {
                val allCands = mutableListOf<String>()
                allCands.add(requestedTitle)
                allCands.addAll(candidateTitles)
                val cleanNum = num.replace(Regex("[^0-9.]"), "")
                for (cand in allCands.distinct().take(3)) {
                    val mdQ = URLEncoder.encode(cand.trim(), "UTF-8")
                    val mdUrl = "https://api.mangadex.org/manga?title=$mdQ&limit=3"
                    val mdReq = Request.Builder().url(mdUrl).header("User-Agent", "KuroNekoMobile/1.0").build()
                    liveClient.newCall(mdReq).execute().use { mdResp ->
                        if (mdResp.isSuccessful) {
                            val mdJson = JSONObject(mdResp.body?.string().orEmpty())
                            val dataArr = mdJson.optJSONArray("data")
                            if (dataArr != null && dataArr.length() > 0) {
                                for (di in 0 until dataArr.length()) {
                                    val dObj = dataArr.getJSONObject(di)
                                    val mdTitle = dObj.optJSONObject("attributes")?.optJSONObject("title")?.optString("en").orEmpty()
                                    if (mdTitle.isNotBlank() && !isAuthenticSeriesMatch(cand, mdTitle) && !isAuthenticSeriesMatch(requestedTitle, mdTitle)) {
                                        continue
                                    }
                                    val mdId = dObj.optString("id")
                                    if (mdId.isNotBlank()) {
                                        val feedUrl = "https://api.mangadex.org/manga/$mdId/feed?translatedLanguage[]=en&order[chapter]=asc&limit=500&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic"
                                        val feedReq = Request.Builder().url(feedUrl).header("User-Agent", "KuroNekoMobile/1.0").build()
                                        liveClient.newCall(feedReq).execute().use { feedResp ->
                                            if (feedResp.isSuccessful) {
                                                val feedJson = JSONObject(feedResp.body?.string().orEmpty())
                                                val chArr = feedJson.optJSONArray("data")
                                                if (chArr != null && chArr.length() > 0) {
                                                    var targetMdChId: String? = null
                                                    for (ci in 0 until chArr.length()) {
                                                        val chObj = chArr.getJSONObject(ci)
                                                        val attrs = chObj.optJSONObject("attributes") ?: continue
                                                        if (attrs.optInt("pages", 0) == 0 || attrs.optString("externalUrl").isNotBlank()) continue
                                                        val chVal = attrs.optString("chapter").trim()
                                                        if (chVal == cleanNum || (chVal.toDoubleOrNull() != null && chVal.toDouble() == cleanNum.toDoubleOrNull())) {
                                                            targetMdChId = chObj.optString("id")
                                                            break
                                                        }
                                                    }
                                                    if (!targetMdChId.isNullOrBlank()) {
                                                        val atHomeUrl = "https://api.mangadex.org/at-home/server/$targetMdChId"
                                                        val atHomeReq = Request.Builder().url(atHomeUrl).header("User-Agent", "KuroNekoMobile/1.0").build()
                                                        liveClient.newCall(atHomeReq).execute().use { atResp ->
                                                            if (atResp.isSuccessful) {
                                                                val atJson = JSONObject(atResp.body?.string().orEmpty())
                                                                val bUrl = atJson.optString("baseUrl")
                                                                val chObj = atJson.optJSONObject("chapter")
                                                                val hash = chObj?.optString("hash")
                                                                val innerDataArr = chObj?.optJSONArray("data")
                                                                val innerHasData = innerDataArr != null && innerDataArr.length() > 0
                                                                val innerFolder = if (innerHasData) "data" else "data-saver"
                                                                val files = if (innerHasData) innerDataArr else (chObj?.optJSONArray("dataSaver") ?: innerDataArr)
                                                                if (bUrl.isNotBlank() && !hash.isNullOrBlank() && files != null) {
                                                                    val pageList = mutableListOf<ReaderPage>()
                                                                    for (fi in 0 until files.length()) {
                                                                        val file = files.getString(fi)
                                                                        pageList.add(ReaderPage(pageNumber = fi + 1, imageUrl = "$bUrl/$innerFolder/$hash/$file"))
                                                                    }
                                                                    if (pageList.isNotEmpty()) {
                                                                        return@withContext pageList
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
        }

        emptyList()
    }

    private fun parseChapterNumber(ch: String): Double =
        ch.replace(Regex("[^0-9.]"), "").toDoubleOrNull() ?: 0.0

    private fun sortAndBuildLiveDetails(
        mangaId: String,
        title: String,
        chaptersList: MutableList<JSONObject>,
        coverUrl: String = "",
        isNsfw: Boolean = false
    ): String {
        if (chaptersList.isEmpty()) return ""
        chaptersList.sortWith(Comparator { a, b ->
            parseChapterNumber(b.optString("chapter")).compareTo(parseChapterNumber(a.optString("chapter")))
        })
        val json = JSONObject().apply {
            put("id", mangaId)
            put("title", title.ifBlank { "Manga" })
            if (coverUrl.isNotBlank()) put("coverUrl", coverUrl)
            put("totalChapters", chaptersList.size)
            put("latestChapter", chaptersList.firstOrNull()?.optString("chapter") ?: "")
            if (isNsfw) {
                put("contentWarning", "CONTENT_WARNING_NSFW")
                put("isNsfw", true)
            }
            val arr = JSONArray()
            chaptersList.forEach { arr.put(it) }
            put("chapters", arr)
        }
        return json.toString()
    }

    private fun fetchWeebCentralLiveChapters(mangaId: String, requestedTitle: String): MutableList<JSONObject> {
        var wcSeriesId = resolveWeebCentralSeries(mangaId, requestedTitle)
        if (wcSeriesId == null && requestedTitle.isNotBlank()) {
            wcSeriesId = searchWeebCentralSeries(requestedTitle)
            if (wcSeriesId == null) {
                for (s in fetchAniListSynonyms(mangaId, requestedTitle)) {
                    val found = searchWeebCentralSeries(s)
                    if (found != null) {
                        wcSeriesId = found
                        break
                    }
                }
            }
        }
        val chaptersList = mutableListOf<JSONObject>()
        if (wcSeriesId == null || !wcSeriesId.matches(Regex("^[0-9A-Za-z]{26}$"))) return chaptersList
        try {
            val request = Request.Builder()
                .url("https://weebcentral.com/series/$wcSeriesId/full-chapter-list")
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://weebcentral.com/")
                .header("Cache-Control", "no-cache")
                .build()
            liveClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return chaptersList
                val html = response.body?.string().orEmpty()
                val matcher = Pattern.compile(
                    "<a[^>]+href=\"[^\"]*chapters/([0-9A-Z]{26})\"[^>]*>([\\s\\S]*?)</a>",
                    Pattern.CASE_INSENSITIVE
                ).matcher(html)
                val seen = mutableSetOf<String>()
                val chCacheMap = getOrCreateWcChapterMap(wcSeriesId)
                while (matcher.find()) {
                    val chapId = matcher.group(1).orEmpty()
                    if (!seen.add(chapId)) continue
                    val cleanText = matcher.group(2).orEmpty()
                        .replace(Regex("<[^>]+>"), " ")
                        .replace(Regex("\\s+"), " ")
                        .replace(Regex("Last Read.*", RegexOption.IGNORE_CASE), "")
                        .trim()
                    val numMatch = Regex("(?:Chapter|Ch\\.?|Episode|Ep\\.?)\\s*([0-9.]+)", RegexOption.IGNORE_CASE).find(cleanText)
                        ?: Regex("([0-9.]+)").find(cleanText)
                    val parsedNum = numMatch?.groupValues?.getOrNull(1)
                    val chNum = parsedNum ?: "1"
                    if (!parsedNum.isNullOrBlank()) {
                        chCacheMap[parsedNum] = chapId
                    }
                    val isDuplicate = cleanText.equals("Chapter $chNum", true) ||
                        cleanText.equals("Episode $chNum", true) ||
                        cleanText.equals("Ch. $chNum", true) ||
                        cleanText.equals("Ch $chNum", true) ||
                        cleanText.equals(chNum, true)
                    chaptersList.add(JSONObject().apply {
                        put("id", "wc_ch:$chapId")
                        put("chapter", chNum)
                        put("title", if (cleanText.isNotBlank() && !isDuplicate) cleanText else "")
                    })
                }
            }
        } catch (_: Exception) {}
        return chaptersList
    }

    private fun fetchKatanaLiveChapters(mangaId: String, requestedTitle: String): MutableList<JSONObject> {
        var slug = resolveKatanaSlug(mangaId, requestedTitle)
        if (slug == null && requestedTitle.isNotBlank()) {
            slug = searchKatanaSlug(requestedTitle)
            if (slug == null) {
                for (s in fetchAniListSynonyms(mangaId, requestedTitle)) {
                    val found = searchKatanaSlug(s)
                    if (found != null) {
                        slug = found
                        break
                    }
                }
            }
        }
        val chaptersList = mutableListOf<JSONObject>()
        if (slug == null) return chaptersList
        try {
            val request = Request.Builder()
                .url("https://mangakatana.com/manga/$slug")
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://mangakatana.com/")
                .header("Cache-Control", "no-cache")
                .build()
            liveClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return chaptersList
                val html = response.body?.string().orEmpty()
                val matcher = Pattern.compile(
                    "<div class=\"chapter\"[^>]*>\\s*<a href=\"https://mangakatana\\.com/manga/[^/]+/([^\"]+)\"[^>]*>([\\s\\S]*?)</a>",
                    Pattern.CASE_INSENSITIVE
                ).matcher(html)
                val seen = mutableSetOf<String>()
                while (matcher.find()) {
                    val chSlug = matcher.group(1).orEmpty()
                    if (!seen.add(chSlug)) continue
                    val chRawText = matcher.group(2).orEmpty().replace(Regex("<[^>]+>"), "").trim()
                    val numMatch = Regex("(?:Chapter|Ch\\.?|Ep\\.?)\\s*([0-9.]+)", RegexOption.IGNORE_CASE).find(chRawText)
                        ?: Regex("^c([0-9.]+)", RegexOption.IGNORE_CASE).find(chSlug)
                        ?: Regex("([0-9.]+)").find(chRawText)
                    val chNum = numMatch?.groupValues?.get(1) ?: chSlug.replace("c", "")
                    val isDuplicate = chRawText.equals("Chapter $chNum", true) ||
                        chRawText.equals("Ch. $chNum", true) ||
                        chRawText.equals("Ch $chNum", true) ||
                        chRawText.equals(chNum, true)
                    chaptersList.add(JSONObject().apply {
                        put("id", "kat_ch:$slug:$chSlug")
                        put("chapter", chNum)
                        put("title", if (chRawText.isNotBlank() && !isDuplicate) chRawText else "")
                    })
                }
            }
        } catch (_: Exception) {}
        return chaptersList
    }

    private fun fetchMangaPillLiveChapters(mangaId: String): MutableList<JSONObject> {
        val chaptersList = mutableListOf<JSONObject>()
        if (!mangaId.matches(Regex("^[0-9]+/[a-z0-9-]+"))) return chaptersList
        try {
            val req = Request.Builder()
                .url("https://mangapill.com/manga/$mangaId")
                .header("User-Agent", webViewUserAgent)
                .header("Referer", "https://mangapill.com/")
                .header("Cache-Control", "no-cache")
                .build()
            liveClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return chaptersList
                val html = resp.body?.string().orEmpty()
                val matcher = Pattern.compile(
                    "<a[^>]+href=\"/chapters/([^\"]+)\"[^>]*>([\\s\\S]*?)</a>",
                    Pattern.CASE_INSENSITIVE
                ).matcher(html)
                val seen = mutableSetOf<String>()
                while (matcher.find()) {
                    val mpPath = matcher.group(1).orEmpty().trim()
                    if (!seen.add(mpPath)) continue
                    val rawText = matcher.group(2).orEmpty().replace(Regex("<[^>]+>"), " ").replace(Regex("\\s+"), " ").trim()
                    val chNum = Regex("([0-9]+(?:\\.[0-9]+)?)").find(rawText)?.groupValues?.get(1)
                        ?: Regex("chapter-([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE).find(mpPath)?.groupValues?.get(1)
                        ?: continue
                    chaptersList.add(JSONObject().apply {
                        put("id", "mp:$mpPath")
                        put("chapter", chNum)
                        put("title", rawText.takeIf { it.isNotBlank() && !it.equals("Chapter $chNum", true) } ?: "")
                    })
                }
            }
        } catch (_: Exception) {}
        return chaptersList
    }

    /**
     * Live upstream chapter synchronization.
     * Queries live sources uncached, compares WeebCentral vs MangaKatana to surface the newest chapter,
     * and handles Toonily, MangaDex (`md:`), Manga18fx (`m18:`), and MangaPill feeds natively.
     */
    fun getLiveMangaDetails(mangaId: String, requestedTitle: String): String {
        if (mangaId.startsWith("ext:") ||
            (isBackendManagedPrefix(mangaId) && !slugMap.containsKey(mangaId) && !wcSeriesMap.containsKey(mangaId))
        ) {
            return ""
        }

        // 0a. Toonily direct adult details (WordPress Madara + ajax/chapters fallback)
        if (mangaId.startsWith("toonily:")) {
            try {
                val url = resolveToonilySeriesUrl(mangaId)
                if (url.isNotBlank()) {
                    ensureToonilyMatureCookie(url)
                    val request = Request.Builder()
                        .url(url)
                        .header("User-Agent", webViewUserAgent)
                        .header("Referer", "https://toonily.com/")
                        .header("Cookie", "toonily-mature=1")
                        .header("Cache-Control", "no-cache")
                        .build()
                    liveClient.newCall(request).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val html = resp.body?.string().orEmpty()
                            if (!isCloudflareBlocked(resp.code, html)) {
                                val token = mangaId.removePrefix("toonily:").trim('/')
                                val titleMatcher = Pattern.compile("<div[^>]+class=[\"'][^\"']*post-title[^\"']*[\"'][^>]*>[\\s\\S]*?<h1[^>]*>([\\s\\S]*?)</h1>", Pattern.CASE_INSENSITIVE).matcher(html)
                                val h1Matcher = Pattern.compile("<h1[^>]*>([\\s\\S]*?)</h1>", Pattern.CASE_INSENSITIVE).matcher(html)
                                val rawTitle = when {
                                    titleMatcher.find() -> titleMatcher.group(1)
                                    h1Matcher.find() -> h1Matcher.group(1)
                                    else -> requestedTitle
                                }.orEmpty().replace(Regex("<[^>]+>"), " ").replace(Regex("\\s+"), " ").trim()
                                val title = rawTitle.replace(Regex("\\s*[|\\-–]\\s*Toonily.*$", RegexOption.IGNORE_CASE), "").ifBlank { token }

                                val coverMatcher = Pattern.compile("<div[^>]+class=[\"'][^\"']*summary_image[^\"']*[\"'][^>]*>[\\s\\S]*?<img[^>]+(?:data-src|data-lazy-src|data-original|src)=[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE).matcher(html)
                                var coverUrl = if (coverMatcher.find()) coverMatcher.group(1).orEmpty().trim() else ""
                                if (coverUrl.startsWith("//")) coverUrl = "https:$coverUrl"

                                val chaptersArr = extractToonilyChaptersJson(html, url, token)
                                if (chaptersArr.length() == 0) {
                                    try {
                                        val ajaxReq = Request.Builder()
                                            .url("${url.trimEnd('/')}/ajax/chapters/")
                                            .post("".toRequestBody("application/x-www-form-urlencoded; charset=utf-8".toMediaTypeOrNull()))
                                            .header("User-Agent", webViewUserAgent)
                                            .header("Referer", url)
                                            .header("X-Requested-With", "XMLHttpRequest")
                                            .header("Cache-Control", "no-cache")
                                            .build()
                                        liveClient.newCall(ajaxReq).execute().use { ajaxResp ->
                                            if (ajaxResp.isSuccessful) {
                                                val ajaxHtml = ajaxResp.body?.string().orEmpty()
                                                val extra = extractToonilyChaptersJson(ajaxHtml, url, token)
                                                for (i in 0 until extra.length()) chaptersArr.put(extra.getJSONObject(i))
                                            }
                                        }
                                    } catch (_: Exception) {}
                                }
                                if (chaptersArr.length() == 0) {
                                    val postIdMatch = Regex("manga-chapters-holder[\"'][^>]+data-id=[\"'](\\d+)[\"']|\\bpostid-(\\d+)\\b", RegexOption.IGNORE_CASE).find(html)
                                    val postId = postIdMatch?.groupValues?.drop(1)?.firstOrNull { it.isNotBlank() }.orEmpty()
                                    if (postId.isNotBlank()) {
                                        try {
                                            val adminReq = Request.Builder()
                                                .url("https://toonily.com/wp-admin/admin-ajax.php")
                                                .post("action=manga_get_chapters&manga=$postId".toRequestBody("application/x-www-form-urlencoded; charset=utf-8".toMediaTypeOrNull()))
                                                .header("User-Agent", webViewUserAgent)
                                                .header("Referer", url)
                                                .header("X-Requested-With", "XMLHttpRequest")
                                                .header("Cache-Control", "no-cache")
                                                .build()
                                            liveClient.newCall(adminReq).execute().use { adminResp ->
                                                if (adminResp.isSuccessful) {
                                                    val adminHtml = adminResp.body?.string().orEmpty()
                                                    val extra = extractToonilyChaptersJson(adminHtml, url, token)
                                                    for (i in 0 until extra.length()) chaptersArr.put(extra.getJSONObject(i))
                                                }
                                            }
                                        } catch (_: Exception) {}
                                    }
                                }

                                if (chaptersArr.length() > 0) {
                                    val resObj = JSONObject()
                                    resObj.put("id", mangaId)
                                    resObj.put("title", title)
                                    resObj.put("englishTitle", title)
                                    if (coverUrl.isNotBlank()) resObj.put("coverUrl", coverUrl)
                                    resObj.put("sourceName", "Toonily")
                                    resObj.put("homeUrl", "https://toonily.com")
                                    resObj.put("mangaUrl", url)
                                    resObj.put("chapters", chaptersArr)
                                    resObj.put("totalChapters", chaptersArr.length())
                                    resObj.put("latestChapter", chaptersArr.getJSONObject(0).optString("chapter"))
                                    resObj.put("contentWarning", "CONTENT_WARNING_NSFW")
                                    resObj.put("isNsfw", true)
                                    return resObj.toString()
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {}
            return ""
        }

        // 0b. Manga18fx direct adult details
        if (mangaId.startsWith("m18:") || mangaId.startsWith("manga18:")) {
            val slug = mangaId.replace(Regex("^(m18:|manga18:|manga18fx:)"), "").trimEnd('/').trim()
            try {
                val url = "https://manga18fx.com/manga/$slug"
                val request = Request.Builder()
                    .url(url)
                    .header("User-Agent", webViewUserAgent)
                    .header("Referer", "https://manga18fx.com/")
                    .header("Cache-Control", "no-cache")
                    .build()
                liveClient.newCall(request).execute().use { resp ->
                    if (resp.isSuccessful) {
                        val html = resp.body?.string().orEmpty()
                        val titleMatcher = Pattern.compile("<h1[^>]*>([\\s\\S]*?)</h1>", Pattern.CASE_INSENSITIVE).matcher(html)
                        val title = if (titleMatcher.find()) titleMatcher.group(1)?.replace(Regex("<[^>]+>"), "")?.trim().orEmpty() else slug

                        val coverMatcher = Pattern.compile("<div class=\"(?:manga-poster|summary_image)\"[^>]*>[\\s\\S]*?<img [^>]*(?:data-src|data-lazy-src|src)=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE).matcher(html)
                        var coverUrl = if (coverMatcher.find()) coverMatcher.group(1).orEmpty() else "https://manga18fx.com/webtoon/${slug}m.jpg"
                        if (coverUrl.startsWith("//")) coverUrl = "https:$coverUrl"

                        val chContainerMatcher = Pattern.compile("<(?:ul|div)[^>]+class=[\"'][^\"']*(?:row-content-chapter|listing-chapters_wrap|version-chap)[^\"']*[\"'][^>]*>([\\s\\S]*?)</(?:ul|div)>", Pattern.CASE_INSENSITIVE).matcher(html)
                        val chScanHtml = if (chContainerMatcher.find()) chContainerMatcher.group(1).orEmpty() else html
                        val quotedSlug = Pattern.quote(slug)
                        val chPattern = Pattern.compile("<a[^>]+href=\"(?:https?://manga18fx\\.com)?/manga/$quotedSlug/([^\"#?/]+)/?\"[^>]*>([\\s\\S]{0,300}?)</a>", Pattern.CASE_INSENSITIVE)
                        val chMatcher = chPattern.matcher(chScanHtml)
                        val chaptersList = mutableListOf<JSONObject>()
                        val seen = mutableSetOf<String>()
                        while (chMatcher.find()) {
                            val chSlug = chMatcher.group(1).orEmpty()
                            if (!Regex("(?:chapter|ch|ep)", RegexOption.IGNORE_CASE).containsMatchIn(chSlug)) continue
                            if (!seen.add(chSlug)) continue
                            val rawText = chMatcher.group(2)?.replace(Regex("<[^>]+>"), " ")?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
                            val cNum = Regex("([0-9]+(?:\\.[0-9]+)?)").find(chSlug)?.groupValues?.get(1) ?: (chaptersList.size + 1).toString()
                            chaptersList.add(JSONObject().apply {
                                put("id", "m18_ch:$slug:$chSlug")
                                put("chapter", cNum)
                                put("title", if (rawText.isNotBlank() && !rawText.contains("read", true)) rawText else "Chapter $cNum")
                            })
                        }
                        if (chaptersList.isNotEmpty()) {
                            return sortAndBuildLiveDetails(mangaId, title, chaptersList, coverUrl, isNsfw = true)
                        }
                    }
                }
            } catch (_: Exception) {}
            return ""
        }

        // 0c. MangaDex live English chapter feed
        if (mangaId.startsWith("md:") || mangaId.startsWith("mangadex:")) {
            val mdId = mangaId.replace(Regex("^(md:|mangadex:)"), "").trim()
            if (mdId.isNotBlank()) {
                try {
                    val feedUrl = "https://api.mangadex.org/manga/$mdId/feed?translatedLanguage[]=en&order[chapter]=desc&limit=500&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica&contentRating[]=pornographic"
                    val req = Request.Builder()
                        .url(feedUrl)
                        .header("User-Agent", "KuroNekoMobile/1.0")
                        .header("Cache-Control", "no-cache")
                        .build()
                    liveClient.newCall(req).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val chArr = JSONObject(resp.body?.string().orEmpty()).optJSONArray("data")
                            if (chArr != null) {
                                val chaptersList = mutableListOf<JSONObject>()
                                val seenNums = mutableSetOf<String>()
                                for (i in 0 until chArr.length()) {
                                    val chObj = chArr.optJSONObject(i) ?: continue
                                    val attrs = chObj.optJSONObject("attributes") ?: continue
                                    if (attrs.optInt("pages", 0) == 0 || attrs.optString("externalUrl").isNotBlank()) continue
                                    val chNum = attrs.optString("chapter").trim().ifBlank { "1" }
                                    if (!seenNums.add(chNum)) continue
                                    val cTitle = attrs.optString("title").trim()
                                    chaptersList.add(JSONObject().apply {
                                        put("id", "md_ch:${chObj.optString("id")}")
                                        put("chapter", chNum)
                                        put("title", cTitle)
                                    })
                                }
                                if (chaptersList.isNotEmpty()) {
                                    return sortAndBuildLiveDetails(mangaId, requestedTitle, chaptersList)
                                }
                            }
                        }
                    }
                } catch (_: Exception) {}
            }
            return ""
        }

        if (mangaId.startsWith("anilist:")) {
            val aniMeta = fetchAniListMeta(mangaId, requestedTitle)
            if (aniMeta.isAdult) {
                return ""
            }
        }

        // 1 & 2. Check WeebCentral and MangaKatana, picking whichever source has the newest chapter
        val wcChapters = fetchWeebCentralLiveChapters(mangaId, requestedTitle)
        val katChapters = fetchKatanaLiveChapters(mangaId, requestedTitle)
        val bestList = listOf(wcChapters, katChapters)
            .filter { it.isNotEmpty() }
            .maxWithOrNull(Comparator { a, b ->
                val maxA = a.maxOf { parseChapterNumber(it.optString("chapter")) }
                val maxB = b.maxOf { parseChapterNumber(it.optString("chapter")) }
                val cmp = maxA.compareTo(maxB)
                if (cmp != 0) cmp else a.size.compareTo(b.size)
            })
        if (bestList != null) {
            return sortAndBuildLiveDetails(mangaId, requestedTitle, bestList)
        }

        // 3. MangaPill fallback for numeric/slug IDs
        val mpChapters = fetchMangaPillLiveChapters(mangaId)
        if (mpChapters.isNotEmpty()) {
            return sortAndBuildLiveDetails(mangaId, requestedTitle, mpChapters)
        }

        return ""
    }

    private fun extractHtmlImagePages(
        scanHtml: String,
        baseOrigin: String,
        filterPredicate: (String) -> Boolean
    ): List<ReaderPage> {
        val imgMatcher = Pattern.compile("<img\\b([^>]+)>", Pattern.CASE_INSENSITIVE).matcher(scanHtml)
        val pages = mutableListOf<ReaderPage>()
        val seen = mutableSetOf<String>()
        while (imgMatcher.find()) {
            val attrs = imgMatcher.group(1).orEmpty()
            val rawSrc = extractBestImgUrlFromTag(attrs, baseOrigin)
            if (rawSrc.isBlank()) continue
            val lower = rawSrc.lowercase()
            if (lower.contains("logo") || lower.contains("favicon") || lower.contains("avatar") ||
                lower.contains("banner") || lower.contains("spinner") || lower.contains("1x1") ||
                lower.contains("/themes/")
            ) continue
            if (filterPredicate(lower) && seen.add(rawSrc)) {
                pages.add(ReaderPage(pageNumber = pages.size + 1, imageUrl = rawSrc))
            }
        }
        return pages
    }

    private fun readBoundedBody(body: ResponseBody?, maxBytes: Int = MAX_TEXT_RESPONSE_BYTES): String {
        if (body == null) return ""
        val declaredLen = body.contentLength()
        if (declaredLen > maxBytes) return ""
        return try {
            body.byteStream().use { input ->
                val buf = ByteArray(8192)
                val out = ByteArrayOutputStream()
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n == -1) break
                    total += n
                    if (total > maxBytes) break
                    out.write(buf, 0, n)
                }
                out.toString(Charsets.UTF_8.name())
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun extractOrigin(url: String): String {
        return try {
            val u = URL(url)
            if (u.protocol.isNullOrBlank() || u.host.isNullOrBlank()) {
                ""
            } else if (u.port != -1 && u.port != u.defaultPort) {
                "${u.protocol}://${u.host}:${u.port}/"
            } else {
                "${u.protocol}://${u.host}/"
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun unwrapProxyImageUrl(rawUrl: String): String {
        var trimmed = rawUrl.trim()
        if (trimmed.contains("/api/image-proxy") || trimmed.contains("weserv.nl")) {
            try {
                val target = Uri.parse(trimmed).getQueryParameter("url")
                if (!target.isNullOrBlank()) {
                    trimmed = target.trim()
                }
            } catch (_: Exception) {
            }
        }
        return if (trimmed.startsWith("//")) "https:$trimmed" else trimmed
    }

    private fun resolveValidatedReferer(rawUrl: String, refererHint: String): String {
        val cleanHint = refererHint.trim()
        return if (cleanHint.isNotBlank() &&
            !cleanHint.equals("null", ignoreCase = true) &&
            !cleanHint.equals("undefined", ignoreCase = true)
        ) {
            if (cleanHint.startsWith("http://", ignoreCase = true) ||
                cleanHint.startsWith("https://", ignoreCase = true)
            ) {
                cleanHint
            } else {
                "https://$cleanHint/"
            }
        } else {
            resolveImageReferer(rawUrl)
        }
    }

    private fun fetchImageBytes(
        rawUrl: String,
        refererHint: String = "",
        maxBytes: Int = MAX_STREAM_IMAGE_BYTES
    ): ImagePayload? {
        return try {
            val url = unwrapProxyImageUrl(rawUrl)
            if (!isSafePublicHttpUrl(url, allowLocalhost = false)) {
                return null
            }

            val referer = resolveValidatedReferer(url, refererHint)
            val reqBuilder = Request.Builder()
                .url(url)
                .header("Referer", referer)
                .header("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
                .header("User-Agent", requestUserAgent(url))

            fastImageClient.newCall(reqBuilder.build()).execute().use { response ->
                if (!response.isSuccessful || response.body == null) return null

                val contentLength = response.header("Content-Length")?.toLongOrNull() ?: -1L
                if (contentLength > maxBytes) return null

                val inputStream = response.body?.byteStream() ?: return null
                val buffer = ByteArray(8192)
                val output = ByteArrayOutputStream()
                var totalRead = 0
                while (true) {
                    val read = inputStream.read(buffer)
                    if (read == -1) break
                    totalRead += read
                    if (totalRead > maxBytes) return null
                    output.write(buffer, 0, read)
                }
                val bytes = output.toByteArray()
                if (bytes.isEmpty()) return null

                val rawContentType = response.header("Content-Type")?.substringBefore(";")?.trim().orEmpty()
                if (!rawContentType.startsWith("image/", ignoreCase = true) && !hasImageMagicBytes(bytes)) {
                    if (rawContentType.startsWith("text/", ignoreCase = true) ||
                        rawContentType.contains("json", ignoreCase = true) ||
                        rawContentType.contains("javascript", ignoreCase = true) ||
                        rawContentType.contains("xml", ignoreCase = true)
                    ) {
                        return null
                    }
                }

                ImagePayload(
                    bytes = bytes,
                    mimeType = detectImageMimeType(url, rawContentType, bytes)
                )
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun isCloudflareBlocked(status: Int, body: String): Boolean {
        val head = body.take(6000).lowercase()
        val hasChallengeTitle = Pattern.compile(
            "<title>\\s*(?:just a moment|attention required|ddos-guard|access denied|checking your browser|cloudflare)",
            Pattern.CASE_INSENSITIVE
        ).matcher(head).find()
        if (hasChallengeTitle) return true

        val hasInterstitialMarker =
            head.contains("cf-browser-verification") ||
            head.contains("window._cf_chl_opt") ||
            head.contains("enable javascript and cookies to continue") ||
            head.contains("checking your browser before accessing") ||
            head.contains("verify you are human") ||
            head.contains("attention required! | cloudflare")
        if (hasInterstitialMarker && (status == 403 || status == 503 || status == 429 || body.length < 24000)) {
            return true
        }
        return (status == 403 || status == 503 || status == 429) && body.length < 24000
    }

    fun fetchNetworkResponse(
        rawUrl: String,
        method: String = "GET",
        refererHint: String = "",
        bodyStr: String = "",
        contentType: String = ""
    ): String {
        val trimmed = rawUrl.trim()
        val result = JSONObject()
        if (!isSafePublicHttpUrl(trimmed, allowLocalhost = false)) {
            result.put("ok", false)
            result.put("status", 0)
            result.put("cloudflareBlocked", false)
            result.put("body", "")
            result.put("error", "URL rejected by security policy")
            return result.toString()
        }

        return try {
            ensureToonilyMatureCookie(trimmed)
            val reqBuilder = Request.Builder()
                .url(trimmed)
                .header("User-Agent", requestUserAgent(trimmed))
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,image/webp,*/*;q=0.8")
                .header("Accept-Language", "en-US,en;q=0.9")

            if (trimmed.contains("toonily.com", ignoreCase = true)) {
                reqBuilder.header("Cookie", "toonily-mature=1")
            }

            val effectiveReferer = refererHint.ifBlank { extractOrigin(trimmed) }
            if (effectiveReferer.isNotBlank()) {
                reqBuilder.header("Referer", effectiveReferer)
            }

            if (method.equals("POST", ignoreCase = true)) {
                val media = (contentType.ifBlank { "application/x-www-form-urlencoded; charset=utf-8" }).toMediaTypeOrNull()
                reqBuilder.post(bodyStr.toRequestBody(media))
            }

            fastNetworkClient.newCall(reqBuilder.build()).execute().use { response ->
                val status = response.code
                val respBody = readBoundedBody(response.body)
                val blocked = isCloudflareBlocked(status, respBody)
                result.put("ok", response.isSuccessful && !blocked)
                result.put("status", status)
                result.put("finalUrl", response.request.url.toString())
                result.put("cloudflareBlocked", blocked)
                result.put("body", respBody)
                if (blocked) {
                    result.put("error", "Cloudflare verification required (HTTP $status)")
                } else if (!response.isSuccessful) {
                    result.put("error", "HTTP $status")
                }
                result.toString()
            }
        } catch (e: Exception) {
            result.put("ok", false)
            result.put("status", 0)
            result.put("cloudflareBlocked", false)
            result.put("body", "")
            result.put("error", e.message ?: "Network error")
            result.toString()
        }
    }

    fun fetchHtmlDirect(url: String): String {
        val trimmed = url.trim()
        if (!isSafePublicHttpUrl(trimmed, allowLocalhost = false)) {
            return ""
        }
        return try {
            ensureToonilyMatureCookie(trimmed)
            val reqBuilder = Request.Builder()
                .url(trimmed)
                .header("User-Agent", requestUserAgent(trimmed))
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,image/webp,*/*;q=0.8")
                .header("Accept-Language", "en-US,en;q=0.9")

            if (trimmed.contains("toonily.com", ignoreCase = true)) {
                reqBuilder.header("Cookie", "toonily-mature=1")
            }

            val origin = extractOrigin(trimmed)
            if (origin.isNotBlank()) {
                reqBuilder.header("Referer", origin)
            }

            fastNetworkClient.newCall(reqBuilder.build()).execute().use { response ->
                val body = readBoundedBody(response.body)
                if (response.isSuccessful && !isCloudflareBlocked(response.code, body)) {
                    body
                } else {
                    ""
                }
            }
        } catch (_: Exception) {
            ""
        }
    }

    fun fetchImageDataUri(imageUrl: String, refererHint: String = ""): String {
        val payload = fetchImageBytes(
            rawUrl = imageUrl,
            refererHint = refererHint,
            maxBytes = MAX_OFFLINE_IMAGE_BYTES
        ) ?: return ""
        return "data:${payload.mimeType};base64,${Base64.encodeToString(payload.bytes, Base64.NO_WRAP)}"
    }

    private fun offlineRootDir(): File = File(appContext.filesDir, "kuroneko_offline")

    fun saveOfflineImagePage(
        chapterKey: String,
        pageNumber: Int,
        imageUrl: String,
        refererHint: String = ""
    ): String {
        if (pageNumber <= 0) return ""
        val hash = hashChapterKey(chapterKey)
        if (!isSafeOfflinePathSegment(hash, hex64 = true)) return ""
        val payload = fetchImageBytes(
            rawUrl = imageUrl,
            refererHint = refererHint,
            maxBytes = MAX_OFFLINE_IMAGE_BYTES
        ) ?: return ""

        return try {
            val root = offlineRootDir()
            val chapterDir = File(root, hash)
            val rootCanonical = root.canonicalPath + File.separator
            if (!chapterDir.canonicalPath.startsWith(rootCanonical)) return ""
            if (!chapterDir.exists()) chapterDir.mkdirs()

            val pagePrefix = "page_${pageNumber.toString().padStart(4, '0')}."
            chapterDir.listFiles()?.forEach { existing ->
                if (existing.name.startsWith(pagePrefix)) {
                    existing.delete()
                }
            }

            val ext = extensionFromMime(payload.mimeType)
            val targetFile = File(chapterDir, "$pagePrefix$ext")
            val tempFile = File(chapterDir, "$pagePrefix$ext.tmp")
            FileOutputStream(tempFile).use { out ->
                out.write(payload.bytes)
                out.fd.sync()
            }
            if (!tempFile.renameTo(targetFile)) {
                FileOutputStream(targetFile).use { out ->
                    out.write(payload.bytes)
                }
                tempFile.delete()
            }
            "https://kuroneko.offline/$hash/${targetFile.name}"
        } catch (_: Exception) {
            ""
        }
    }

    fun openOfflineImageStream(chapterHash: String, fileName: String): WebResourceResponse? {
        if (!isSafeOfflinePathSegment(chapterHash, hex64 = true) ||
            !isSafeOfflinePathSegment(fileName, hex64 = false)
        ) {
            return null
        }
        return try {
            val root = offlineRootDir()
            val targetFile = File(File(root, chapterHash), fileName)
            val rootCanonical = root.canonicalPath + File.separator
            if (!targetFile.canonicalPath.startsWith(rootCanonical) || !targetFile.isFile) {
                return null
            }
            val mimeType = mimeTypeFromExtension(fileName)
            val headers = HashMap<String, String>(5).apply {
                put("Access-Control-Allow-Origin", "*")
                put("Access-Control-Allow-Methods", "GET, OPTIONS")
                put("Cache-Control", "public, max-age=31536000, immutable")
                put("Content-Type", mimeType)
                put("Content-Length", targetFile.length().toString())
            }
            WebResourceResponse(
                mimeType,
                null,
                200,
                "OK",
                headers,
                FileInputStream(targetFile)
            )
        } catch (_: Exception) {
            null
        }
    }

    fun deleteOfflineChapterFiles(chapterKey: String): Boolean {
        val hash = hashChapterKey(chapterKey)
        if (!isSafeOfflinePathSegment(hash, hex64 = true)) return false
        return try {
            val root = offlineRootDir()
            val chapterDir = File(root, hash)
            val rootCanonical = root.canonicalPath + File.separator
            if (!chapterDir.canonicalPath.startsWith(rootCanonical)) return false
            if (!chapterDir.exists()) return true
            chapterDir.deleteRecursively()
        } catch (_: Exception) {
            false
        }
    }

    fun getOfflineStorageStatsJson(): String {
        return try {
            val root = offlineRootDir()
            var chapterDirs = 0
            var totalFiles = 0
            var totalBytes = 0L
            if (root.exists() && root.isDirectory) {
                root.listFiles()?.forEach { dir ->
                    if (dir.isDirectory) {
                        chapterDirs++
                        dir.listFiles()?.forEach { f ->
                            if (f.isFile && !f.name.endsWith(".tmp")) {
                                totalFiles++
                                totalBytes += f.length()
                            }
                        }
                    }
                }
            }
            JSONObject().apply {
                put("chapterDirs", chapterDirs)
                put("totalFiles", totalFiles)
                put("totalBytes", totalBytes)
                put("freeBytes", appContext.filesDir.usableSpace)
            }.toString()
        } catch (_: Exception) {
            """{"chapterDirs":0,"totalFiles":0,"totalBytes":0,"freeBytes":0}"""
        }
    }

    /**
     * Intercepts and directly streams images without multi-MB ByteArray buffering,
     * verifying magic bytes/MIME types and releasing connections & permits deterministically on close().
     */
    fun fetchImageStream(url: String, hostHint: String? = null): WebResourceResponse? {
        val resolvedUrl = unwrapProxyImageUrl(url)
        if (!isSafePublicHttpUrl(resolvedUrl, allowLocalhost = false)) return null
        val acquired = try {
            imageStreamSemaphore.tryAcquire(12, TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
        if (!acquired) return null

        val cleanedUp = AtomicBoolean(false)
        var response: okhttp3.Response? = null
        val releaseAll = {
            if (cleanedUp.compareAndSet(false, true)) {
                try {
                    response?.close()
                } catch (_: Exception) {}
                imageStreamSemaphore.release()
            }
        }

        try {
            val referer = resolveValidatedReferer(resolvedUrl, hostHint.orEmpty())
            val req = Request.Builder()
                .url(resolvedUrl)
                .header("Referer", referer)
                .header("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
                .header("User-Agent", requestUserAgent(resolvedUrl))
                .build()

            response = httpClient.newCall(req).execute()
            val respBody = response.body
            if (!response.isSuccessful || respBody == null) {
                releaseAll()
                return null
            }

            val contentLength = response.header("Content-Length")?.toLongOrNull() ?: -1L
            if (contentLength > MAX_STREAM_IMAGE_BYTES) {
                releaseAll()
                return null
            }

            val rawStream = respBody.byteStream()
            val peekBuf = ByteArray(64)
            var peekLen = 0
            while (peekLen < peekBuf.size) {
                val n = rawStream.read(peekBuf, peekLen, peekBuf.size - peekLen)
                if (n == -1) break
                peekLen += n
            }
            if (peekLen == 0) {
                releaseAll()
                return null
            }

            val rawContentType = response.header("Content-Type")?.substringBefore(";")?.trim().orEmpty()
            if (!rawContentType.startsWith("image/", ignoreCase = true) && !hasImageMagicBytes(peekBuf, peekLen)) {
                if (rawContentType.startsWith("text/", ignoreCase = true) ||
                    rawContentType.contains("json", ignoreCase = true) ||
                    rawContentType.contains("javascript", ignoreCase = true) ||
                    rawContentType.contains("xml", ignoreCase = true)
                ) {
                    releaseAll()
                    return null
                }
            }

            val mimeType = detectImageMimeType(resolvedUrl, rawContentType, peekBuf, peekLen)
            val combinedStream = SequenceInputStream(ByteArrayInputStream(peekBuf, 0, peekLen), rawStream)
            val boundedClosingStream = object : FilterInputStream(combinedStream) {
                private var totalBytesRead = 0L

                override fun read(): Int {
                    if (totalBytesRead >= MAX_STREAM_IMAGE_BYTES) return -1
                    val b = super.read()
                    if (b != -1) totalBytesRead++
                    return b
                }

                override fun read(b: ByteArray, off: Int, len: Int): Int {
                    val remaining = (MAX_STREAM_IMAGE_BYTES - totalBytesRead).toInt()
                    if (remaining <= 0) return -1
                    val n = super.read(b, off, minOf(len, remaining))
                    if (n > 0) totalBytesRead += n
                    return n
                }

                override fun close() {
                    try {
                        super.close()
                    } finally {
                        releaseAll()
                    }
                }
            }

            val headers = HashMap<String, String>(5).apply {
                put("Access-Control-Allow-Origin", "*")
                put("Access-Control-Allow-Methods", "GET, OPTIONS")
                put("Cache-Control", "public, max-age=604800")
                put("Content-Type", mimeType)
                if (contentLength > 0) {
                    put("Content-Length", contentLength.toString())
                }
            }

            return WebResourceResponse(
                mimeType,
                null,
                200,
                "OK",
                headers,
                boundedClosingStream
            )
        } catch (_: Exception) {
            releaseAll()
            return null
        }
    }

    private fun ensureToonilyMatureCookie(url: String) {
        if (!url.contains("toonily.com", ignoreCase = true)) return
        try {
            val cm = CookieManager.getInstance()
            val existing = cm.getCookie("https://toonily.com").orEmpty()
            if (!existing.contains("toonily-mature=")) {
                cm.setCookie("https://toonily.com", "toonily-mature=1; path=/")
            }
        } catch (_: Exception) {}
    }

    private fun resolveToonilySeriesUrl(mangaIdOrUrl: String): String {
        val raw = mangaIdOrUrl.trim()
        if (raw.isBlank()) return ""
        if (raw.startsWith("http://", true) || raw.startsWith("https://", true)) return raw
        val cleaned = raw.replace(Regex("^toonily:", RegexOption.IGNORE_CASE), "").trim('/')
        return when {
            cleaned.startsWith("serie~") -> "https://toonily.com/serie/${cleaned.removePrefix("serie~")}/"
            cleaned.startsWith("manga~") -> "https://toonily.com/manga/${cleaned.removePrefix("manga~")}/"
            cleaned.startsWith("serie/") || cleaned.startsWith("manga/") || cleaned.startsWith("webtoon/") -> "https://toonily.com/$cleaned/"
            else -> "https://toonily.com/webtoon/$cleaned/"
        }
    }

    private fun resolveToonilyChapterUrl(chapterIdOrUrl: String, mangaId: String, chNum: String): String {
        val cid = chapterIdOrUrl.trim()
        if (cid.startsWith("http://", true) || cid.startsWith("https://", true)) return cid
        if (cid.startsWith("toonily_ch:", true)) {
            val parts = cid.replace(Regex("^toonily_ch:", RegexOption.IGNORE_CASE), "").split(":")
            val seriesTok = parts.getOrNull(0).orEmpty()
            val chSlug = parts.drop(1).joinToString(":").ifBlank { "chapter-$chNum" }
            val seriesBase = resolveToonilySeriesUrl(seriesTok.ifBlank { mangaId }).trimEnd('/')
            return if (seriesBase.isNotBlank()) "$seriesBase/${chSlug.trim('/')}/" else ""
        }
        val seriesBase = resolveToonilySeriesUrl(mangaId).trimEnd('/')
        return if (seriesBase.isNotBlank()) "$seriesBase/chapter-$chNum/" else ""
    }

    private fun extractToonilyChaptersJson(sourceHtml: String, seriesUrl: String, token: String): JSONArray {
        val chaptersArr = JSONArray()
        if (sourceHtml.isBlank()) return chaptersArr
        val refMatch = Regex("/(webtoon|serie|manga)/([^/?#]+)", RegexOption.IGNORE_CASE).find(seriesUrl)
        val effSlug = (refMatch?.groupValues?.getOrNull(2) ?: token.removePrefix("serie~").removePrefix("manga~")).lowercase()
        val scopeMatch = Pattern.compile("<ul[^>]+class=[\"'][^\"']*main\\s+version-chap[^\"']*[\"'][^>]*>([\\s\\S]*?)</ul>|<div[^>]+class=[\"'][^\"']*listing-chapters_wrap[^\"']*[\"'][^>]*>([\\s\\S]*?)</div>", Pattern.CASE_INSENSITIVE).matcher(sourceHtml)
        val scanHtml = if (scopeMatch.find()) (scopeMatch.group(1) ?: scopeMatch.group(2) ?: sourceHtml) else sourceHtml
        val linkMatcher = Pattern.compile("<a\\b[^>]*href=[\"']([^\"']+)[\"'][^>]*>([\\s\\S]{0,400}?)</a>", Pattern.CASE_INSENSITIVE).matcher(scanHtml)
        val seen = mutableSetOf<String>()
        while (linkMatcher.find()) {
            val href = linkMatcher.group(1).orEmpty().trim()
            val urlMatch = Regex("/(?:webtoon|serie|manga)/([^/?#]+)/([^/?#]+)", RegexOption.IGNORE_CASE).find(href) ?: continue
            if (effSlug.isNotBlank() && !urlMatch.groupValues[1].equals(effSlug, ignoreCase = true)) continue
            val chSlug = urlMatch.groupValues[2]
            if (!Regex("(?:chapter|ch|ep|prologue|season|\\d)", RegexOption.IGNORE_CASE).containsMatchIn(chSlug)) continue
            if (!seen.add(chSlug)) continue
            val rawText = linkMatcher.group(2)?.replace(Regex("<[^>]+>"), " ")?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
            val cNum = Regex("(?:chapter|ch\\.?|ep\\.?)\\s*([0-9]+(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE).find(rawText)?.groupValues?.get(1)
                ?: Regex("([0-9]+(?:\\.[0-9]+)?)").find(chSlug)?.groupValues?.get(1)
                ?: (chaptersArr.length() + 1).toString()
            val obj = JSONObject()
            obj.put("id", "toonily_ch:$token:$chSlug")
            obj.put("chapter", cNum)
            obj.put("title", if (rawText.isNotBlank() && !rawText.matches(Regex("^chapter\\s+\\d+(?:\\.\\d+)?$", RegexOption.IGNORE_CASE))) rawText else "Chapter $cNum")
            chaptersArr.put(obj)
        }
        return chaptersArr
    }

    private fun extractToonilyReaderImages(html: String, baseUrl: String): List<ReaderPage> {
        if (html.isBlank()) return emptyList()
        val containerMatch = Pattern.compile("<div[^>]+class=[\"'][^\"']*(?:reading-content|page-break|chapter-content|wp-manga-chapter)[^\"']*[\"'][^>]*>([\\s\\S]{0,160000})", Pattern.CASE_INSENSITIVE).matcher(html)
        val scanHtml = if (containerMatch.find()) containerMatch.group(1).orEmpty() else html
        val hasContainer = scanHtml != html
        val baseOrigin = extractOrigin(baseUrl).ifBlank { "https://toonily.com" }
        return extractHtmlImagePages(scanHtml, baseOrigin) { lower ->
            hasContainer || lower.contains("tnlycdn") || Regex("\\.(jpg|jpeg|png|webp|avif)").containsMatchIn(lower)
        }
    }

    // --- Local Persistence for Bookmarks (No server needed) ---
    fun isBookmarked(mangaId: String): Boolean {
        val set = prefs.getStringSet("bookmarked_ids", emptySet()) ?: emptySet()
        return set.contains(mangaId)
    }

    fun toggleBookmark(mangaId: String): Boolean {
        val set = (prefs.getStringSet("bookmarked_ids", emptySet()) ?: emptySet()).toMutableSet()
        val isNowBookmarked = if (set.contains(mangaId)) {
            set.remove(mangaId)
            false
        } else {
            set.add(mangaId)
            true
        }
        prefs.edit().putStringSet("bookmarked_ids", set).apply()
        return isNowBookmarked
    }

    fun getBookmarkedManga(): List<MangaItem> {
        val set = prefs.getStringSet("bookmarked_ids", emptySet()) ?: emptySet()
        return catalog.filter { set.contains(it.id) }
    }

    // --- Reading Progress History ---
    fun saveProgress(mangaId: String, chapterId: String, chapterNumber: String, page: Int = 1) {
        val json = JSONObject().apply {
            put("mangaId", mangaId)
            put("chapterId", chapterId)
            put("chapterNumber", chapterNumber)
            put("pageNumber", page)
            put("timestamp", System.currentTimeMillis())
        }
        prefs.edit().putString("progress_$mangaId", json.toString()).apply()
    }

    fun getProgress(mangaId: String): ReadingProgress? {
        val str = prefs.getString("progress_$mangaId", null) ?: return null
        return try {
            val json = JSONObject(str)
            ReadingProgress(
                mangaId = json.getString("mangaId"),
                chapterId = json.getString("chapterId"),
                chapterNumber = json.getString("chapterNumber"),
                pageNumber = json.optInt("pageNumber", 1),
                lastReadTimestamp = json.optLong("timestamp", System.currentTimeMillis())
            )
        } catch (_: Exception) {
            null
        }
    }
}
