package com.example.kuroneko

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.*
import android.widget.FrameLayout
import android.widget.ProgressBar
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.example.kuroneko.data.MangaRepository
import java.net.URI

class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var repository: MangaRepository
    private var androidBridge: AndroidBridge? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Edge-to-edge dark system bars matching KuroNeko theme #080A11
        val darkBar = SystemBarStyle.dark(Color.parseColor("#080A11"))
        enableEdgeToEdge(statusBarStyle = darkBar, navigationBarStyle = darkBar)

        repository = MangaRepository(this)

        val rootLayout = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#080A11"))
        }

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#080A11"))
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
        }

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                8
            )
            max = 100
            progressDrawable = getDrawable(android.R.drawable.progress_horizontal)
        }

        rootLayout.addView(webView)
        rootLayout.addView(progressBar)
        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { v, insets ->
            val sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(sys.left, sys.top, sys.right, sys.bottom)
            insets
        }
        setContentView(rootLayout)

        configureWebView()

        // Handle modern Android Back button: step back through in-app overlays/tabs before web history or exit!
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized) {
                    webView.evaluateJavascript("Boolean(window.__kuronekoStepBack && window.__kuronekoStepBack())") { result ->
                        if (result == "true") return@evaluateJavascript
                        if (webView.canGoBack()) {
                            webView.goBack()
                        } else {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                        }
                    }
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        // Load the local bundled web app with full offline capabilities
        val localAssetUrl = "file:///android_asset/www/index.html"
        webView.loadUrl(localAssetUrl)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        // Required for Vite ES module (<script type="module">) bundles loaded from file:///android_asset/www/
        // External untrusted origins are prevented from entering this WebView by shouldOverrideUrlLoading.
        settings.allowFileAccessFromFileURLs = true
        settings.allowUniversalAccessFromFileURLs = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.builtInZoomControls = true
        settings.displayZoomControls = false

        // Custom User Agent identifying KuroNeko Android Native Client
        val defaultUserAgent = settings.userAgentString
        settings.userAgentString = "$defaultUserAgent KuroNekoAndroid/1.0"

        // Inject Native Android Bridge with async JS callback dispatcher
        val bridge = AndroidBridge(this, repository) { js ->
            if (::webView.isInitialized) {
                webView.post { webView.evaluateJavascript(js, null) }
            }
        }
        androidBridge = bridge
        webView.addJavascriptInterface(bridge, "AndroidBridge")

        // Handle file / APK downloads triggered inside WebView
        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            if (!url.isNullOrBlank()) {
                AndroidBridge.enqueueDownload(
                    context = this@MainActivity,
                    url = url,
                    mimeTypeHint = mimetype,
                    contentDisposition = contentDisposition,
                    userAgent = userAgent
                )
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress < 100) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            private val interceptedCdnDomains = listOf(
                "mangakatana.com",
                "lowee.us",
                "compsci88.com",
                "planeptune.us",
                "lastation.us",
                "leanbox.us",
                "nepgear.us",
                "weebcentral.com",
                "mangadex.org",
                "mangadex.network",
                "mangapill.com",
                "readdetectiveconan.com",
                "asuracomic.net",
                "asurascans.com",
                "afortunetellingprincess.com",
                "kingofshojo.com",
                "readsololeveling.org",
                "manga18fx.com",
                "kakamanga.com",
                "chapmanganato.com",
                "mangakakalot.com",
                "nhentai.net",
                "nhentai.to",
                "nhentai.xxx",
                "nhentaimg.com",
                "supercdn.site",
                "toonily.com",
                "toonily.me",
                "tnlycdn.com",
                "tnlycdn.xyz",
                "hiperdex.com",
                "manhwa18.com",
                "manhwa18.cc",
                "manhwa18.net",
                "pornwa.us",
                "pornwa.club",
                "doujindesu.tv",
                "manytoon.com",
                "hentairead.com",
                "asmhentai.com",
                "hentaifox.com",
                "imhentai.xxx",
                "allporncomic.com",
                "e-hentai.org",
                "ehgt.org",
                "hath.network",
                "b-cdn.net",
                "wp.com",
                "imgur.com",
                "2xstorage.com",
                "flamecomics.xyz",
                "flamecomics.com",
                "thunderscans.com",
                "vortexscans.org",
                "webtoons.com",
                "pstatic.net"
            )

            private val mkklCdnRegex = Regex("^(?:[a-z0-9-]+\\.)*mkklcdnv[a-z0-9]*\\.[a-z]{2,}$")

            private fun isInterceptedCdnHost(host: String): Boolean {
                if (host.isBlank() || host.startsWith("api.")) return false
                if (mkklCdnRegex.matches(host)) return true
                return interceptedCdnDomains.any { domain ->
                    host == domain || host.endsWith(".$domain")
                }
            }

            private fun extractProxyTarget(urlStr: String, uri: Uri): String? {
                var target = uri.getQueryParameter("url")
                if (target.isNullOrBlank()) {
                    val idx = urlStr.indexOf("url=")
                    if (idx != -1) {
                        val raw = urlStr.substring(idx + 4)
                            .substringBefore("&_reload=")
                            .substringBefore("&_retry=")
                            .substringBefore('#')
                        target = Uri.decode(raw)
                    }
                }
                val trimmed = target?.trim().orEmpty()
                if (trimmed.isBlank()) return null
                val normalized = if (trimmed.startsWith("//")) "https:$trimmed" else trimmed
                return if (normalized.startsWith("http://", ignoreCase = true) ||
                    normalized.startsWith("https://", ignoreCase = true)
                ) {
                    normalized
                } else {
                    null
                }
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val uri = request?.url ?: return null
                if (!request.method.equals("GET", ignoreCase = true)) {
                    return super.shouldInterceptRequest(view, request)
                }
                val urlStr = uri.toString()
                val host = uri.host?.lowercase().orEmpty()

                // Serve saved native offline chapter images directly from internal filesDir
                if (uri.scheme.equals("https", ignoreCase = true) && host == "kuroneko.offline") {
                    val segs = uri.pathSegments
                    if (segs.size == 2) {
                        val offlineResp = repository.openOfflineImageStream(segs[0], segs[1])
                        if (offlineResp != null) return offlineResp
                    }
                    return null
                }

                // Intercept /api/image-proxy?url=... and images.weserv.nl/?url=...
                if (urlStr.contains("/api/image-proxy") ||
                    uri.path?.contains("image-proxy") == true ||
                    urlStr.contains("weserv.nl")
                ) {
                    val target = extractProxyTarget(urlStr, uri)
                    if (target != null) {
                        val resp = repository.fetchImageStream(target)
                        if (resp != null) return resp
                    }
                }

                // Intercept direct manga & extension CDN image domains to supply canonical origin Referer & User-Agent
                if (isInterceptedCdnHost(host)) {
                    val resp = repository.fetchImageStream(urlStr)
                    if (resp != null) return resp
                }

                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                if (!uri.isHierarchical) return true
                val scheme = uri.scheme?.lowercase().orEmpty()
                val host = uri.host?.lowercase().orEmpty()
                val cleanPath = uri.path?.lowercase().orEmpty()

                if (host == "kuroneko.offline") return true

                // Keep bundled app assets strictly scoped to /android_asset/www/ without path traversal
                if (scheme == "file") {
                    if (host.isNotBlank()) return true
                    val normalizedPath = try {
                        URI(uri.toString()).normalize().path?.lowercase().orEmpty()
                    } catch (_: Exception) {
                        ""
                    }
                    if (normalizedPath.startsWith("/android_asset/www/") && !normalizedPath.contains("..")) {
                        return false
                    }
                    return true
                }

                // Trigger native DownloadManager for http(s) APK / CBZ links BEFORE in-app origin allowlist
                if ((scheme == "http" || scheme == "https") &&
                    (cleanPath.endsWith(".apk") || cleanPath.endsWith(".cbz"))
                ) {
                    AndroidBridge.enqueueDownload(
                        context = this@MainActivity,
                        url = uri.toString(),
                        fileName = cleanPath.substringAfterLast('/')
                    )
                    return true
                }

                if ((scheme == "http" || scheme == "https") &&
                    (host == "localhost" || host == "127.0.0.1" ||
                        (scheme == "https" && host == "narendraborhade-creator.github.io"))
                ) {
                    return false
                }

                // Open external http(s) links (like Discord, Patreon, MangaUpdates) in device browser
                if (scheme != "http" && scheme != "https") {
                    return true
                }
                return try {
                    val intent = Intent(Intent.ACTION_VIEW, uri)
                    startActivity(intent)
                    true
                } catch (_: Exception) {
                    true
                }
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
            }

            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                androidBridge?.dispose()
                androidBridge = null
                if (::webView.isInitialized) {
                    webView.removeJavascriptInterface("AndroidBridge")
                    (webView.parent as? ViewGroup)?.removeView(webView)
                    webView.destroy()
                }
                recreate()
                return true
            }
        }
    }

    override fun onPause() {
        if (::webView.isInitialized) {
            webView.onPause()
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('kuroneko:webview_returned'));",
                    null
                )
            }
        }
    }

    override fun onDestroy() {
        androidBridge?.dispose()
        androidBridge = null
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("AndroidBridge")
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }
}
