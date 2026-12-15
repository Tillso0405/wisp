package app.wisp.browser

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream

class Tab(val web: WebView) {
    var title: String = "Neuer Tab"
    var url: String = ""
}

class AiSite(val name: String, val url: String)

class MainActivity : AppCompatActivity() {
    private val bg = Color.parseColor("#14161A")
    private val bar = Color.parseColor("#1B1E24")
    private val fg = Color.parseColor("#E6E8EB")
    private val accent = Color.parseColor("#6EA8FE")

    private val tabs = mutableListOf<Tab>()
    private var current: Tab? = null
    private lateinit var content: FrameLayout
    private lateinit var urlBox: EditText
    private lateinit var progress: ProgressBar
    private lateinit var tabsBtn: Button
    private lateinit var blocklist: Blocklist

    private val aiSites = listOf(AiSite("Claude", "https://claude.ai/"), AiSite("Gemini", "https://gemini.google.com/"))
    private lateinit var aiPanel: LinearLayout
    private var aiHolder: FrameLayout? = null
    private val aiViews = HashMap<String, WebView>()
    private var aiCurrent: String? = null

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        fileCallback?.onReceiveValue(android.webkit.WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        fileCallback = null
    }

    private var pendingPerm: PermissionRequest? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val req = pendingPerm ?: return@registerForActivityResult
        pendingPerm = null
        val ok = req.resources.filter { r ->
            when (r) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> res[Manifest.permission.CAMERA] == true || granted(Manifest.permission.CAMERA)
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> res[Manifest.permission.RECORD_AUDIO] == true || granted(Manifest.permission.RECORD_AUDIO)
                else -> false
            }
        }
        if (ok.isEmpty()) req.deny() else req.grant(ok.toTypedArray())
    }

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        blocklist = Blocklist(applicationContext)
        CookieManager.getInstance().setAcceptCookie(true)
        buildUi()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = goBackOrClose()
        })
        val start = intent?.data?.toString()
        newTab(start ?: "https://duckduckgo.com/")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.toString()?.let { newTab(it) }
    }

    private fun goBackOrClose() {
        if (aiPanel.visibility == View.VISIBLE) {
            val w = aiCurrent?.let { aiViews[it] }
            if (w != null && w.canGoBack()) w.goBack() else aiPanel.visibility = View.GONE
            return
        }
        val t = current ?: return finish()
        if (t.web.canGoBack()) t.web.goBack()
        else if (tabs.size > 1) closeTab(t)
        else finish()
    }

    // ---------- Oberfläche ----------
    private fun buildUi() {
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(bg) }

        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(bar)
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(6))
        }
        urlBox = EditText(this).apply {
            hint = "Suchen oder Adresse eingeben"
            setHintTextColor(Color.parseColor("#8A9099"))
            setTextColor(fg)
            textSize = 15f
            setSingleLine()
            imeOptions = EditorInfo.IME_ACTION_GO
            inputType = android.text.InputType.TYPE_TEXT_VARIATION_URI
            setBackgroundColor(Color.parseColor("#262A31"))
            minHeight = dp(44)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnEditorActionListener { v, id, ev ->
                if (id == EditorInfo.IME_ACTION_GO || (ev?.keyCode == KeyEvent.KEYCODE_ENTER && ev.action == KeyEvent.ACTION_DOWN)) {
                    go(v.text.toString()); true
                } else false
            }
            setOnFocusChangeListener { v, has -> if (has) (v as EditText).selectAll() }
        }
        top.addView(urlBox, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        fun small(label: String, click: (View) -> Unit) = Button(this).apply {
            text = label; isAllCaps = false; setTextColor(fg); setBackgroundColor(Color.TRANSPARENT)
            minWidth = dp(48); minimumWidth = dp(48); minHeight = dp(48); minimumHeight = dp(48); textSize = 15f; setPadding(dp(6), 0, dp(6), 0)
            setOnClickListener(click)
        }
        top.addView(small("KI") { toggleAi() })
        tabsBtn = small("1") { showTabs() }
        top.addView(tabsBtn)
        top.addView(small("⋮") { showMenu(it) })
        root.addView(top)

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; visibility = View.GONE
            progressDrawable.setColorFilter(accent, android.graphics.PorterDuff.Mode.SRC_IN)
        }
        root.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))

        val stack = FrameLayout(this)
        content = FrameLayout(this)
        stack.addView(content, FrameLayout.LayoutParams(-1, -1))

        aiPanel = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(bg); visibility = View.GONE }
        val aiBar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(bar); gravity = Gravity.CENTER_VERTICAL }
        for (s in aiSites) aiBar.addView(small(s.name) { showAi(s) })
        aiBar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        aiBar.addView(small("✕") { aiPanel.visibility = View.GONE })
        aiPanel.addView(aiBar)
        aiHolder = FrameLayout(this)
        aiPanel.addView(aiHolder, LinearLayout.LayoutParams(-1, 0, 1f))
        stack.addView(aiPanel, FrameLayout.LayoutParams(-1, -1))

        root.addView(stack, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        // Ab Android 15 (targetSdk 35) zeichnet die App unter Statusleiste und Navigationsleiste: Platz freihalten
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            androidx.core.view.WindowInsetsCompat.CONSUMED
        }
    }

    // ---------- Tabs ----------
    @SuppressLint("SetJavaScriptEnabled")
    private fun makeWebView(): WebView {
        val w = WebView(this)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        s.setSupportMultipleWindows(true)
        s.javaScriptCanOpenWindowsAutomatically = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.mediaPlaybackRequiresUserGesture = true
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.userAgentString = s.userAgentString.replace("; wv", "").replace(Regex("Version/\\d+\\.\\d+ "), "")
        // Google blockt Anmeldung in eingebetteten WebViews. Kopfzeile X-Requested-With weglassen hilft manchmal.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, emptySet())
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)
        w.setDownloadListener { url, ua, cd, mime, _ -> download(url, ua, cd, mime) }
        return w
    }

    private fun newTab(url: String?, existing: WebView? = null): Tab {
        val w = existing ?: makeWebView()
        val tab = Tab(w)
        w.webViewClient = client(tab)
        w.webChromeClient = chrome(tab)
        tabs.add(tab)
        content.addView(w, FrameLayout.LayoutParams(-1, -1))
        select(tab)
        if (url != null) w.loadUrl(normalize(url))
        updateTabCount()
        return tab
    }

    private fun select(tab: Tab) {
        current = tab
        for (t in tabs) t.web.visibility = if (t === tab) View.VISIBLE else View.GONE
        urlBox.setText(tab.url)
        progress.visibility = View.GONE
    }

    private fun closeTab(tab: Tab) {
        val i = tabs.indexOf(tab)
        tabs.remove(tab)
        content.removeView(tab.web)
        tab.web.destroy()
        if (tabs.isEmpty()) newTab("https://duckduckgo.com/")
        else if (current === tab) select(tabs[minOf(i, tabs.size - 1)])
        updateTabCount()
    }

    private fun updateTabCount() { tabsBtn.text = tabs.size.toString() }

    private fun showTabs() {
        val names = tabs.map { (if (it === current) "● " else "") + it.title.ifBlank { it.url } }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Tabs")
            .setItems(names) { _, i -> select(tabs[i]) }
            .setPositiveButton("Neuer Tab") { _, _ -> newTab("https://duckduckgo.com/") }
            .setNegativeButton("Diesen schließen") { _, _ -> current?.let { closeTab(it) } }
            .show()
    }

    // ---------- Navigation ----------
    private fun normalize(input: String): String {
        val t = input.trim()
        if (t.isEmpty()) return "https://duckduckgo.com/"
        if (Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://").containsMatchIn(t)) return t
        if (!t.contains(' ') && (t.contains('.') || t.startsWith("localhost")) ) return "https://$t"
        return "https://duckduckgo.com/?q=" + Uri.encode(t)
    }

    private fun go(input: String) {
        val t = current ?: return
        t.web.loadUrl(normalize(input))
        urlBox.clearFocus()
        (getSystemService(Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager).hideSoftInputFromWindow(urlBox.windowToken, 0)
    }

    private fun client(tab: Tab) = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
            if (blocklist.isBlocked(req.url.host)) {
                blocklist.blocked.incrementAndGet()
                return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
            val u = req.url
            if (u.scheme == "http" || u.scheme == "https" || u.scheme == "about" || u.scheme == "data") return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this@MainActivity, "Keine App für diesen Link", Toast.LENGTH_SHORT).show()
            }
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            tab.url = url
            if (tab === current) { urlBox.setText(url); progress.visibility = View.VISIBLE }
        }

        override fun onPageFinished(view: WebView, url: String) {
            tab.url = url
            if (tab === current) { urlBox.setText(url); progress.visibility = View.GONE }
        }

        override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
            if (!req.isForMainFrame) return
            val msg = android.text.Html.escapeHtml(err.description.toString())
            view.loadDataWithBaseURL(req.url.toString(), "<body style='background:#14161A;color:#E6E8EB;font-family:sans-serif;padding:24px'><h2>Seite nicht erreichbar</h2><p>$msg</p></body>", "text/html", "utf-8", req.url.toString())
        }
    }

    private fun chrome(tab: Tab) = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, p: Int) {
            if (tab === current) { progress.progress = p; progress.visibility = if (p in 1..99) View.VISIBLE else View.GONE }
        }

        override fun onReceivedTitle(view: WebView, title: String?) { tab.title = title ?: "" }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message): Boolean {
            val nt = newTab(null, makeWebView())
            (resultMsg.obj as WebView.WebViewTransport).webView = nt.web
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) {
            tabs.firstOrNull { it.web === window }?.let { closeTab(it) }
        }

        override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = cb
            return try {
                fileChooser.launch(params.createIntent())
                true
            } catch (_: Exception) {
                fileCallback = null
                false
            }
        }

        override fun onPermissionRequest(req: PermissionRequest) {
            val host = req.origin.host ?: "Seite"
            val wants = req.resources.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
            if (wants.isEmpty()) { req.deny(); return }
            runOnUiThread {
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Zugriff erlauben?")
                    .setMessage("$host möchte Kamera oder Mikrofon nutzen.")
                    .setPositiveButton("Erlauben") { _, _ ->
                        pendingPerm = req
                        val need = ArrayList<String>()
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in wants) need.add(Manifest.permission.CAMERA)
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in wants) need.add(Manifest.permission.RECORD_AUDIO)
                        permLauncher.launch(need.toTypedArray())
                    }
                    .setNegativeButton("Nein") { _, _ -> req.deny() }
                    .setOnCancelListener { req.deny() }
                    .show()
            }
        }
    }

    // ---------- Downloads ----------
    private fun download(url: String, ua: String?, cd: String?, mime: String?) {
        if (!url.startsWith("http")) return
        val name = URLUtil.guessFileName(url, cd, mime)
        AlertDialog.Builder(this)
            .setTitle("Herunterladen?")
            .setMessage(name)
            .setPositiveButton("Ja") { _, _ ->
                val r = DownloadManager.Request(Uri.parse(url))
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name)
                ua?.let { r.addRequestHeader("User-Agent", it) }
                CookieManager.getInstance().getCookie(url)?.let { r.addRequestHeader("Cookie", it) }
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
                Toast.makeText(this, "Download gestartet (Ordner: Android/data/app.wisp.browser/files/Download)", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Nein", null)
            .show()
    }

    // ---------- KI-Panel ----------
    private fun toggleAi() {
        if (aiPanel.visibility == View.VISIBLE) { aiPanel.visibility = View.GONE; return }
        showAi(aiSites.first { it.name == (aiCurrent ?: "Claude") })
    }

    private fun showAi(site: AiSite) {
        aiPanel.visibility = View.VISIBLE
        aiCurrent = site.name
        val holder = aiHolder ?: return
        val view = aiViews.getOrPut(site.name) {
            makeWebView().also { w ->
                // Nur die KI-Seite selbst, ohne Tab-Logik. Popups (Anmeldung) öffnen im selben Fenster.
                w.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                        val s = r.url.scheme
                        return s != "http" && s != "https"
                    }
                }
                w.webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                        fileCallback?.onReceiveValue(null)
                        fileCallback = cb
                        return try { fileChooser.launch(p.createIntent()); true } catch (_: Exception) { fileCallback = null; false }
                    }
                }
                w.loadUrl(site.url)
            }
        }
        holder.removeAllViews()
        (view.parent as? ViewGroup)?.removeView(view)
        holder.addView(view, FrameLayout.LayoutParams(-1, -1))
    }

    // ---------- Menü, Lesezeichen ----------
    private val prefs by lazy { getSharedPreferences("wisp", MODE_PRIVATE) }

    private fun bookmarks(): MutableList<Pair<String, String>> =
        (prefs.getString("bookmarks", "") ?: "").split('\n').filter { it.contains('\t') }.map { it.substringBefore('\t') to it.substringAfter('\t') }.toMutableList()

    private fun saveBookmarks(l: List<Pair<String, String>>) =
        prefs.edit().putString("bookmarks", l.joinToString("\n") { "${it.first}\t${it.second.replace('\n', ' ')}" }).apply()

    private fun showMenu(anchor: View) {
        val m = PopupMenu(this, anchor)
        m.menu.add(0, 1, 0, "Neuer Tab")
        m.menu.add(0, 2, 1, "Lesezeichen hinzufügen")
        m.menu.add(0, 3, 2, "Lesezeichen")
        m.menu.add(0, 4, 3, (if (blocklist.enabled) "Werbeblocker: an" else "Werbeblocker: aus") + " (${blocklist.blocked.get()} blockiert)")
        m.menu.add(0, 5, 4, "Proton VPN öffnen")
        m.menu.add(0, 6, 5, "Seite neu laden")
        m.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> newTab("https://duckduckgo.com/")
                2 -> current?.let { t ->
                    if (t.url.startsWith("http")) {
                        val l = bookmarks(); if (l.none { it.first == t.url }) { l.add(t.url to t.title.ifBlank { t.url }); saveBookmarks(l) }
                        Toast.makeText(this, "Gespeichert", Toast.LENGTH_SHORT).show()
                    }
                }
                3 -> showBookmarks()
                4 -> blocklist.enabled = !blocklist.enabled
                5 -> {
                    val i = packageManager.getLaunchIntentForPackage("ch.protonvpn.android")
                    if (i != null) startActivity(i) else Toast.makeText(this, "Proton VPN ist nicht installiert", Toast.LENGTH_LONG).show()
                }
                6 -> current?.web?.reload()
            }
            true
        }
        m.show()
    }

    private fun showBookmarks() {
        val l = bookmarks()
        if (l.isEmpty()) { Toast.makeText(this, "Noch keine Lesezeichen", Toast.LENGTH_SHORT).show(); return }
        AlertDialog.Builder(this)
            .setTitle("Lesezeichen")
            .setItems(l.map { it.second }.toTypedArray()) { _, i -> current?.web?.loadUrl(l[i].first) }
            .setNegativeButton("Schließen", null)
            .show()
    }

    override fun onDestroy() {
        aiViews.values.forEach { it.destroy() }
        super.onDestroy()
    }
}
