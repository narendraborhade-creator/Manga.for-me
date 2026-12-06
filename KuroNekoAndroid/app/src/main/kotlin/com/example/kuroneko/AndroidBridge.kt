package com.example.kuroneko

import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.widget.Toast
import com.example.kuroneko.data.MangaRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class AndroidBridge(
    private val context: Context,
    private val repository: MangaRepository,
    private val evaluateJs: ((String) -> Unit)? = null
) {
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun dispose() {
        bridgeScope.cancel()
    }

    private fun postJsCallback(callbackName: String, requestId: String, payload: String) {
        val eval = evaluateJs ?: return
        val js = "window.$callbackName && window.$callbackName(${JSONObject.quote(requestId)}, ${JSONObject.quote(payload)});"
        Handler(Looper.getMainLooper()).post {
            try {
                eval(js)
            } catch (_: Exception) {
            }
        }
    }
    @JavascriptInterface
    fun getChapterPages(mangaId: String, chapterId: String, chNum: String, title: String): String {
        return runBlocking(Dispatchers.IO) {
            try {
                val pages = withTimeoutOrNull(45_000L) {
                    repository.getChapterPages(mangaId, chapterId, chNum, title)
                } ?: throw IllegalStateException("Chapter request timed out")
                val json = JSONObject()
                json.put("chapterId", chapterId)
                json.put("totalPages", pages.size)
                val jsonPages = JSONArray()
                pages.forEach { p ->
                    val pObj = JSONObject()
                    pObj.put("pageNumber", p.pageNumber)
                    pObj.put("url", p.imageUrl)
                    pObj.put("originalUrl", p.imageUrl)
                    jsonPages.put(pObj)
                }
                json.put("pages", jsonPages)
                json.toString()
            } catch (e: Exception) {
                val err = JSONObject()
                err.put("chapterId", chapterId)
                err.put("totalPages", 0)
                err.put("pages", JSONArray())
                err.put("error", e.message ?: "Unknown error")
                err.toString()
            }
        }
    }

    @JavascriptInterface
    fun getLiveMangaDetails(mangaId: String, title: String): String {
        return runBlocking(Dispatchers.IO) {
            try {
                withTimeoutOrNull(35_000L) {
                    repository.getLiveMangaDetails(mangaId, title)
                }.orEmpty()
            } catch (_: Exception) {
                ""
            }
        }
    }

    @JavascriptInterface
    fun fetchHtml(url: String): String {
        if (url.isBlank()) return ""
        return runBlocking(Dispatchers.IO) {
            try {
                withTimeoutOrNull(30_000L) {
                    repository.fetchHtmlDirect(url)
                }.orEmpty()
            } catch (_: Exception) {
                ""
            }
        }
    }

    @JavascriptInterface
    fun fetchNetwork(
        url: String?,
        method: String? = "GET",
        referer: String? = "",
        body: String? = "",
        contentType: String? = ""
    ): String {
        val targetUrl = url?.trim().orEmpty()
        if (targetUrl.isBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 0)
                put("cloudflareBlocked", false)
                put("body", "")
                put("error", "Empty URL")
            }.toString()
        }
        return runBlocking(Dispatchers.IO) {
            try {
                withTimeoutOrNull(35_000L) {
                    repository.fetchNetworkResponse(
                        rawUrl = targetUrl,
                        method = method?.trim().orEmpty().ifBlank { "GET" },
                        refererHint = referer?.trim().orEmpty(),
                        bodyStr = body.orEmpty(),
                        contentType = contentType?.trim().orEmpty()
                    )
                } ?: JSONObject().apply {
                    put("ok", false)
                    put("status", 0)
                    put("cloudflareBlocked", false)
                    put("body", "")
                    put("error", "Native request timed out")
                }.toString()
            } catch (e: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("status", 0)
                    put("cloudflareBlocked", false)
                    put("body", "")
                    put("error", e.message ?: "Native fetch error")
                }.toString()
            }
        }
    }

    @JavascriptInterface
    fun fetchNetworkAsync(
        requestId: String?,
        url: String?,
        method: String? = "GET",
        referer: String? = "",
        body: String? = "",
        contentType: String? = ""
    ) {
        val reqId = requestId?.trim().orEmpty()
        if (reqId.isBlank()) return
        val targetUrl = url?.trim().orEmpty()
        val eval = evaluateJs ?: return
        bridgeScope.launch {
            val jsonPayload = if (targetUrl.isBlank()) {
                JSONObject().apply {
                    put("ok", false)
                    put("status", 0)
                    put("cloudflareBlocked", false)
                    put("body", "")
                    put("error", "Empty URL")
                }.toString()
            } else {
                try {
                    withTimeoutOrNull(14_000L) {
                        repository.fetchNetworkResponse(
                            rawUrl = targetUrl,
                            method = method?.trim().orEmpty().ifBlank { "GET" },
                            refererHint = referer?.trim().orEmpty(),
                            bodyStr = body.orEmpty(),
                            contentType = contentType?.trim().orEmpty()
                        )
                    } ?: JSONObject().apply {
                        put("ok", false)
                        put("status", 0)
                        put("cloudflareBlocked", false)
                        put("body", "")
                        put("error", "Native request timed out")
                    }.toString()
                } catch (e: Exception) {
                    JSONObject().apply {
                        put("ok", false)
                        put("status", 0)
                        put("cloudflareBlocked", false)
                        put("body", "")
                        put("error", e.message ?: "Native fetch error")
                    }.toString()
                }
            }
            postJsCallback("__kuronekoResolveNet", reqId, jsonPayload)
        }
    }

    @JavascriptInterface
    fun openWebView(url: String?, title: String?) {
        val targetUrl = url?.trim().orEmpty()
        if (!SourceWebViewActivity.isAllowedHttpUrl(targetUrl)) return
        Handler(Looper.getMainLooper()).post {
            try {
                val intent = Intent(context, SourceWebViewActivity::class.java).apply {
                    putExtra(SourceWebViewActivity.EXTRA_URL, targetUrl)
                    putExtra(SourceWebViewActivity.EXTRA_TITLE, title?.trim().orEmpty())
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            } catch (e: Exception) {
                Toast.makeText(context, "Could not open source browser: ${e.message}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    @JavascriptInterface
    fun fetchImageBase64(imageUrl: String?, referer: String?): String {
        val targetUrl = imageUrl?.trim().orEmpty()
        if (targetUrl.isBlank()) return ""
        return runBlocking(Dispatchers.IO) {
            try {
                withTimeoutOrNull(30_000L) {
                    repository.fetchImageDataUri(targetUrl, referer.orEmpty())
                }.orEmpty()
            } catch (_: Exception) {
                ""
            }
        }
    }

    @JavascriptInterface
    fun fetchImageBase64Async(requestId: String?, imageUrl: String?, referer: String?) {
        val reqId = requestId?.trim().orEmpty()
        if (reqId.isBlank()) return
        val targetUrl = imageUrl?.trim().orEmpty()
        if (evaluateJs == null) return
        bridgeScope.launch {
            val payload = if (targetUrl.isBlank()) {
                ""
            } else {
                try {
                    withTimeoutOrNull(18_000L) {
                        repository.fetchImageDataUri(targetUrl, referer.orEmpty())
                    }.orEmpty()
                } catch (_: Exception) {
                    ""
                }
            }
            postJsCallback("__kuronekoResolveImg", reqId, payload)
        }
    }

    @JavascriptInterface
    fun saveOfflinePageAsync(
        requestId: String?,
        chapterKey: String?,
        pageNumber: Int,
        imageUrl: String?,
        referer: String?
    ) {
        val reqId = requestId?.trim().orEmpty()
        if (reqId.isBlank()) return
        val key = chapterKey?.trim().orEmpty()
        val targetUrl = imageUrl?.trim().orEmpty()
        if (evaluateJs == null) return
        bridgeScope.launch {
            val payload = if (key.isBlank() || targetUrl.isBlank() || pageNumber <= 0) {
                ""
            } else {
                try {
                    withTimeoutOrNull(45_000L) {
                        repository.saveOfflineImagePage(key, pageNumber, targetUrl, referer.orEmpty())
                    }.orEmpty()
                } catch (_: Exception) {
                    ""
                }
            }
            postJsCallback("__kuronekoResolveOffline", reqId, payload)
        }
    }

    @JavascriptInterface
    fun deleteOfflineChapter(chapterKey: String?): Boolean {
        return repository.deleteOfflineChapterFiles(chapterKey.orEmpty())
    }

    @JavascriptInterface
    fun getOfflineStorageStats(): String {
        return repository.getOfflineStorageStatsJson()
    }

    @JavascriptInterface
    fun saveTextFile(fileName: String?, mimeType: String?, content: String?): Boolean {
        val payload = content ?: return false
        if (payload.length > 25 * 1024 * 1024) return false
        val safeName = sanitizeFileName(fileName?.trim().orEmpty().ifBlank { "kuroneko_backup.json" })
        val resolvedMime = mimeType?.trim().orEmpty().ifBlank { "application/json" }
        val bytes = payload.toByteArray(Charsets.UTF_8)

        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    resolver.openOutputStream(uri)?.use { out ->
                        out.write(bytes)
                    }
                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                    Handler(Looper.getMainLooper()).post {
                        Toast.makeText(context, "Saved $safeName to Downloads", Toast.LENGTH_SHORT).show()
                    }
                    return true
                }
            }

            val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
            if (!dir.exists()) dir.mkdirs()
            val outFile = File(dir, safeName)
            FileOutputStream(outFile).use { out ->
                out.write(bytes)
            }
            Handler(Looper.getMainLooper()).post {
                Toast.makeText(context, "Saved ${outFile.name}", Toast.LENGTH_SHORT).show()
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun downloadFile(url: String?, fileName: String?): Boolean {
        return enqueueDownload(
            context = context,
            url = url.orEmpty(),
            fileName = fileName.orEmpty()
        )
    }

    @JavascriptInterface
    fun showToast(message: String) {
        Handler(Looper.getMainLooper()).post {
            Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
        }
    }

    companion object {
        fun inferMimeType(url: String, fileName: String, fallbackMimeType: String? = null): String {
            val candidate = (fileName.ifBlank { url.substringBefore("?").substringBefore("#") }).lowercase()
            return when {
                candidate.endsWith(".apk") -> "application/vnd.android.package-archive"
                candidate.endsWith(".json") -> "application/json"
                candidate.endsWith(".cbz") -> "application/vnd.comicbook+zip"
                candidate.endsWith(".cbr") -> "application/vnd.comicbook-rar"
                candidate.endsWith(".pdf") -> "application/pdf"
                candidate.endsWith(".zip") -> "application/zip"
                candidate.endsWith(".png") -> "image/png"
                candidate.endsWith(".jpg") || candidate.endsWith(".jpeg") -> "image/jpeg"
                candidate.endsWith(".webp") -> "image/webp"
                !fallbackMimeType.isNullOrBlank() &&
                    !fallbackMimeType.equals("application/octet-stream", ignoreCase = true) -> fallbackMimeType
                else -> {
                    val ext = MimeTypeMap.getFileExtensionFromUrl(candidate)
                    if (!ext.isNullOrBlank()) {
                        MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
                    } else {
                        "application/octet-stream"
                    }
                }
            }
        }

        private fun sanitizeFileName(rawName: String): String {
            val base = rawName.substringAfterLast('/').substringAfterLast('\\')
                .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]"), "_")
                .trim()
            return if (base.isBlank() || base == "." || base == "..") {
                "kuroneko_download_${System.currentTimeMillis()}"
            } else {
                base
            }
        }

        fun enqueueDownload(
            context: Context,
            url: String,
            fileName: String = "",
            mimeTypeHint: String? = null,
            contentDisposition: String? = null,
            userAgent: String? = null
        ): Boolean {
            val trimmedUrl = url.trim()
            if (!MangaRepository.isSafePublicHttpUrl(trimmedUrl, allowLocalhost = true)) return false

            val urlPathName = try {
                Uri.parse(trimmedUrl).lastPathSegment?.takeIf { it.contains('.') }
            } catch (_: Exception) {
                null
            }
            val preliminaryMime = inferMimeType(trimmedUrl, fileName.ifBlank { urlPathName.orEmpty() }, mimeTypeHint)
            val guessedName = when {
                fileName.isNotBlank() -> fileName
                !contentDisposition.isNullOrBlank() -> URLUtil.guessFileName(trimmedUrl, contentDisposition, preliminaryMime)
                !urlPathName.isNullOrBlank() -> urlPathName
                else -> URLUtil.guessFileName(trimmedUrl, contentDisposition, preliminaryMime)
            }
            val mimeType = inferMimeType(trimmedUrl, guessedName, preliminaryMime)
            val safeName = sanitizeFileName(guessedName)

            val buildRequest = { useAppDir: Boolean ->
                DownloadManager.Request(Uri.parse(trimmedUrl)).apply {
                    setTitle(safeName)
                    setDescription("Downloading via KuroNeko")
                    setMimeType(mimeType)
                    if (!userAgent.isNullOrBlank()) {
                        addRequestHeader("User-Agent", userAgent)
                    }
                    try {
                        val cookies = CookieManager.getInstance().getCookie(trimmedUrl)
                        if (!cookies.isNullOrBlank()) {
                            addRequestHeader("Cookie", cookies)
                        }
                    } catch (_: Exception) {}
                    val referer = MangaRepository.resolveImageReferer(trimmedUrl)
                    if (referer.isNotBlank()) {
                        addRequestHeader("Referer", referer)
                    }
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    if (useAppDir) {
                        setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, safeName)
                    } else {
                        setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
                    }
                    setAllowedOverMetered(true)
                    setAllowedOverRoaming(true)
                }
            }

            try {
                val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
                if (dm != null) {
                    try {
                        dm.enqueue(buildRequest(false))
                    } catch (_: SecurityException) {
                        dm.enqueue(buildRequest(true))
                    } catch (_: IllegalStateException) {
                        dm.enqueue(buildRequest(true))
                    }
                    Handler(Looper.getMainLooper()).post {
                        Toast.makeText(context, "Downloading $safeName", Toast.LENGTH_SHORT).show()
                    }
                    return true
                }
            } catch (_: Exception) {
                // Fall back to external browser below for safe http(s) URLs only
            }

            return try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmedUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                true
            } catch (_: Exception) {
                false
            }
        }
    }
}
