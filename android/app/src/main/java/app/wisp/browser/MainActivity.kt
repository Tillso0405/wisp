package app.wisp.browser

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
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
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.Executor

const val NEWTAB_URL = "https://appassets.androidplatform.net/assets/newtab.html"
const val FIREFOX_UA = "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0"
const val DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

class Tab(val web: WebView) {
    var title: String = "Neuer Tab"
    var url: String = ""
    var desktop = false
}

class MainActivity : AppCompatActivity() {
    private lateinit var prefs: Prefs
    private lateinit var pal: Palette
    private lateinit var blocklist: Blocklist
    private lateinit var bookmarks: EntryStore
    private lateinit var history: EntryStore
    private lateinit var assetLoader: WebViewAssetLoader
    private var themeAtStart = ""

    private val tabs = mutableListOf<Tab>()
    private var current: Tab? = null
    private lateinit var root: LinearLayout
    private lateinit var content: FrameLayout
    private lateinit var urlBox: EditText
    private lateinit var progress: ProgressBar
    private lateinit var tabsBtn: TextView
    private lateinit var vpnMark: TextView
    private lateinit var findBar: LinearLayout
    private lateinit var findInput: EditText
    private lateinit var findCount: TextView

    private lateinit var aiPanel: LinearLayout
    private lateinit var aiBar: LinearLayout
    private var aiHolder: FrameLayout? = null
    private val aiViews = HashMap<String, WebView>()
    private var aiCurrent: String? = null
    private var aiPopup: WebView? = null

    private val main = Handler(Looper.getMainLooper())
    private var chromeUa = ""

    // ---------- Ergebnis-Launcher ----------
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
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
    private val libraryLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        r.data?.getStringExtra("open")?.let { openUrl(it, newTab = true) }
    }

    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        pal = Palette.of(prefs.theme)
        themeAtStart = prefs.theme
        blocklist = Blocklist(applicationContext)
        blocklist.enabled = prefs.adblock
        bookmarks = EntryStore(File(filesDir, "bookmarks.json"), 5000)
        history = EntryStore(File(filesDir, "history.json"), 2000)
        assetLoader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        CookieManager.getInstance().setAcceptCookie(true)
        intent?.getStringExtra("ua")?.let { prefs.uaFirefox = it == "firefox" } // Test-Hilfe (adb)
        chromeUa = WebView(this).settings.userAgentString.replace("; wv", "").replace(Regex("Version/\\d+\\.\\d+ "), "")
        buildUi()
        applyProxy()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = goBackOrClose()
        })
        if (!handleIntent(intent)) {
            if (!restoreSession()) newTab(startUrl())
        }
        checkUpdateSoon()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    /** Link von außen oder markierter Text aus einer anderen App. */
    private fun handleIntent(i: Intent?): Boolean {
        i ?: return false
        if (i.action == Intent.ACTION_PROCESS_TEXT) {
            val t = i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()
            if (!t.isNullOrEmpty()) {
                if (tabs.isEmpty()) newTab(startUrl())
                askAi(AiBridge.explain(t))
                return true
            }
        }
        val d = i.data?.toString()
        if (i.action == Intent.ACTION_VIEW && d != null && Urls.isWeb(d)) {
            openUrl(d, newTab = true)
            return true
        }
        return false
    }

    private fun startUrl() = prefs.homepage.ifBlank { NEWTAB_URL }

    override fun onStop() {
        saveSession()
        super.onStop()
    }

    override fun onPause() {
        tabs.forEach { it.web.onPause() }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        current?.web?.onResume()
        if (prefs.theme != themeAtStart) { recreate(); return } // Design wurde geändert
        blocklist.enabled = prefs.adblock
        applyProxy()
        tabs.forEach { applySettings(it) }
        rebuildAiBar()
        updateVpnMark()
    }

    // ---------- Sitzung ----------
    private fun saveSession() {
        if (!prefs.restoreTabs) { prefs.session = ""; return }
        val a = JSONArray()
        for (t in tabs) a.put(t.url.ifEmpty { NEWTAB_URL })
        prefs.session = JSONObject().put("tabs", a).put("active", tabs.indexOf(current)).toString()
    }

    private fun restoreSession(): Boolean {
        if (!prefs.restoreTabs || prefs.session.isEmpty()) return false
        return try {
            val o = JSONObject(prefs.session)
            val a = o.getJSONArray("tabs")
            val urls = (0 until minOf(a.length(), 30)).map { a.getString(it) }.filter { Urls.isWeb(it) }
            if (urls.isEmpty()) return false
            urls.forEach { newTab(it) }
            val idx = o.optInt("active", 0).coerceIn(0, tabs.size - 1)
            select(tabs[idx])
            true
        } catch (_: Exception) { false }
    }

    // ---------- Navigation ----------
    private fun goBackOrClose() {
        if (aiPopup != null) { closeAiPopup(); return }
        if (aiPanel.visibility == View.VISIBLE) {
            val w = aiCurrent?.let { aiViews[it] }
            if (w != null && w.canGoBack()) w.goBack() else aiPanel.visibility = View.GONE
            return
        }
        if (findBar.visibility == View.VISIBLE) { closeFind(); return }
        val t = current ?: return finish()
        if (t.web.canGoBack()) t.web.goBack()
        else if (tabs.size > 1) closeTab(t)
        else finish()
    }

    private fun openUrl(url: String, newTab: Boolean) {
        if (newTab || current == null) newTab(url) else current?.web?.loadUrl(url)
    }

    // ---------- Oberfläche ----------
    private fun pill(color: Int, radius: Int = 22) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat() }

    private fun iconBtn(label: String, desc: String, click: (View) -> Unit) = TextView(this).apply {
        text = label
        contentDescription = desc
        textSize = 17f
        setTextColor(pal.fg)
        gravity = Gravity.CENTER
        minWidth = dp(44)
        minHeight = dp(44)
        setOnClickListener(click)
    }

    private fun buildUi() {
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = pal.light
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = pal.light
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(pal.bar) }

        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(4), dp(6))
        }
        val field = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = pill(pal.field)
            setPadding(dp(14), 0, dp(6), 0)
        }
        urlBox = EditText(this).apply {
            hint = "Suchen oder Adresse eingeben"
            setHintTextColor(pal.dim)
            setTextColor(pal.fg)
            textSize = 15f
            setSingleLine()
            background = null
            imeOptions = EditorInfo.IME_ACTION_GO
            inputType = android.text.InputType.TYPE_TEXT_VARIATION_URI
            setPadding(0, dp(10), 0, dp(10))
            setOnEditorActionListener { v, id, ev ->
                if (id == EditorInfo.IME_ACTION_GO || (ev?.keyCode == KeyEvent.KEYCODE_ENTER && ev.action == KeyEvent.ACTION_DOWN)) { go(v.text.toString()); true } else false
            }
            setOnFocusChangeListener { v, has -> if (has) (v as EditText).selectAll() }
        }
        field.addView(urlBox, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        vpnMark = TextView(this).apply { text = "VPN"; textSize = 10f; setTextColor(0xFF4CC38A.toInt()); typeface = android.graphics.Typeface.DEFAULT_BOLD; visibility = View.GONE; setPadding(dp(6), 0, dp(6), 0) }
        field.addView(vpnMark)
        top.addView(field, LinearLayout.LayoutParams(0, dp(44), 1f))

        top.addView(iconBtn("✦", "KI") { toggleAi() })
        tabsBtn = TextView(this).apply {
            text = "1"; textSize = 12f; setTextColor(pal.fg); gravity = Gravity.CENTER
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            background = GradientDrawable().apply { setStroke(dp(2), pal.fg); cornerRadius = dp(7).toFloat() }
            contentDescription = "Tabs"
            setOnClickListener { showTabs() }
        }
        top.addView(tabsBtn, LinearLayout.LayoutParams(dp(26), dp(26)).apply { setMargins(dp(10), 0, dp(10), 0) })
        top.addView(iconBtn("⋮", "Menü") { showMenu(it) })
        root.addView(top)

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; visibility = View.INVISIBLE
            progressDrawable.setColorFilter(pal.accent, android.graphics.PorterDuff.Mode.SRC_IN)
        }
        root.addView(progress, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))

        val stack = FrameLayout(this).apply { setBackgroundColor(pal.bg) }
        content = FrameLayout(this)
        stack.addView(content, FrameLayout.LayoutParams(-1, -1))

        aiPanel = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(pal.bg); visibility = View.GONE }
        aiBar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(pal.bar); gravity = Gravity.CENTER_VERTICAL; setPadding(dp(6), 0, dp(6), 0) }
        aiPanel.addView(aiBar)
        aiHolder = FrameLayout(this)
        aiPanel.addView(aiHolder, LinearLayout.LayoutParams(-1, 0, 1f))
        stack.addView(aiPanel, FrameLayout.LayoutParams(-1, -1))
        rebuildAiBar()
        root.addView(stack, LinearLayout.LayoutParams(-1, 0, 1f))

        findBar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setBackgroundColor(pal.bar); visibility = View.GONE; setPadding(dp(10), dp(4), dp(4), dp(4)) }
        findInput = EditText(this).apply {
            hint = "Auf der Seite suchen"; setHintTextColor(pal.dim); setTextColor(pal.fg); setSingleLine(); background = null
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { _, _, _ -> current?.web?.findNext(true); true }
            addTextChangedListener(object : android.text.TextWatcher {
                override fun afterTextChanged(s: android.text.Editable?) { current?.web?.findAllAsync(s?.toString() ?: "") }
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            })
        }
        findCount = TextView(this).apply { setTextColor(pal.dim); textSize = 12f; setPadding(dp(6), 0, dp(6), 0) }
        findBar.addView(findInput, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        findBar.addView(findCount)
        findBar.addView(iconBtn("▲", "Vorheriger") { current?.web?.findNext(false) })
        findBar.addView(iconBtn("▼", "Nächster") { current?.web?.findNext(true) })
        findBar.addView(iconBtn("✕", "Schließen") { closeFind() })
        root.addView(findBar)

        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun rebuildAiBar() {
        aiBar.removeAllViews()
        for (s in prefs.aiSites()) {
            aiBar.addView(TextView(this).apply {
                text = s.name; setTextColor(pal.fg); textSize = 14f; gravity = Gravity.CENTER
                setPadding(dp(14), dp(8), dp(14), dp(8))
                background = pill(if (s.name == aiCurrent) pal.field else Color.TRANSPARENT, 18)
                setOnClickListener { showAi(s) }
            })
        }
        aiBar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        aiBar.addView(iconBtn("✕", "Schließen") { aiPanel.visibility = View.GONE })
    }

    // ---------- Tabs ----------
    @SuppressLint("SetJavaScriptEnabled")
    private fun makeWebView(firefox: Boolean = false): WebView {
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
        s.userAgentString = if (firefox) FIREFOX_UA else chromeUa
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, emptySet())
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)
        w.setBackgroundColor(pal.bg)
        w.setDownloadListener { url, ua, cd, mime, _ -> download(url, ua, cd, mime) }
        return w
    }

    private fun isGoogleLogin(u: Uri?) = u?.host == "accounts.google.com"

    /** Browserkennung pro Adresse: Google-Anmeldeseiten bekommen die Firefox-Kennung, alles andere Chrome. */
    private fun uaFor(tab: Tab?, u: Uri?): String = when {
        tab?.desktop == true -> DESKTOP_UA
        prefs.uaFirefox || isGoogleLogin(u) -> FIREFOX_UA
        else -> chromeUa
    }

    private fun applySettings(t: Tab) {
        t.web.settings.textZoom = prefs.textZoom
        t.web.settings.userAgentString = uaFor(t, t.url.takeIf { it.isNotEmpty() }?.let { Uri.parse(it) })
    }

    private fun newTab(url: String?, existing: WebView? = null): Tab {
        val w = existing ?: makeWebView()
        val tab = Tab(w)
        w.webViewClient = client(tab)
        w.webChromeClient = chrome(tab)
        w.setFindListener { active, matches, _ -> if (tab === current) findCount.text = if (matches == 0) "0" else "${active + 1}/$matches" }
        tabs.add(tab)
        content.addView(w, FrameLayout.LayoutParams(-1, -1))
        applySettings(tab)
        select(tab)
        if (url != null) {
            val target = Urls.normalize(url, prefs.searchUrl, prefs.httpsOnly).ifEmpty { NEWTAB_URL }
            w.settings.userAgentString = uaFor(tab, Uri.parse(target))
            w.loadUrl(target)
        }
        updateTabCount()
        return tab
    }

    private fun shownUrl(u: String) = if (u.startsWith(NEWTAB_URL)) "" else u

    private fun select(tab: Tab) {
        current?.takeIf { it !== tab }?.web?.onPause()
        current = tab
        tab.web.onResume()
        for (t in tabs) t.web.visibility = if (t === tab) View.VISIBLE else View.GONE
        urlBox.setText(shownUrl(tab.url))
        progress.visibility = View.INVISIBLE
        updateTabCount()
    }

    private fun closeTab(tab: Tab) {
        val i = tabs.indexOf(tab)
        tabs.remove(tab)
        content.removeView(tab.web)
        tab.web.destroy()
        if (tabs.isEmpty()) newTab(startUrl())
        else if (current === tab) select(tabs[minOf(i, tabs.size - 1)])
        updateTabCount()
    }

    private fun updateTabCount() { tabsBtn.text = tabs.size.toString() }

    private fun showTabs() {
        val names = tabs.map { (if (it === current) "● " else "   ") + it.title.ifBlank { it.url } }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Tabs (${tabs.size})")
            .setItems(names) { _, i -> select(tabs[i]) }
            .setPositiveButton("Neuer Tab") { _, _ -> newTab(startUrl()) }
            .setNegativeButton("Diesen schließen") { _, _ -> current?.let { closeTab(it) } }
            .setNeutralButton("Alle schließen") { _, _ -> ArrayList(tabs).forEach { closeTab(it) } }
            .show()
    }

    private fun go(input: String) {
        val t = current ?: return
        val u = Urls.normalize(input, prefs.searchUrl, prefs.httpsOnly)
        if (u.isEmpty()) return
        t.web.loadUrl(u)
        urlBox.clearFocus()
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(urlBox.windowToken, 0)
    }

    private fun client(tab: Tab) = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
            assetLoader.shouldInterceptRequest(req.url)?.let { return it }
            if (blocklist.isBlocked(req.url.host)) {
                blocklist.blocked.incrementAndGet()
                return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
            val u = req.url
            val sc = u.scheme
            if (sc == "http" && prefs.httpsOnly) { view.loadUrl(u.toString().replaceFirst("http://", "https://")); return true }
            if (sc == "http" || sc == "https") {
                val want = uaFor(tab, u)
                if (view.settings.userAgentString != want) { view.settings.userAgentString = want; view.loadUrl(u.toString()); return true }
            }
            if (sc == "http" || sc == "https" || sc == "about" || sc == "data" || sc == "blob") return false
            if (sc == "intent" || sc == "android-app") return true // Seiten dürfen keine beliebigen App-Intents starten
            try {
                startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this@MainActivity, "Keine App für diesen Link", Toast.LENGTH_SHORT).show()
            }
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            tab.url = url
            if (tab === current) { urlBox.setText(shownUrl(url)); progress.visibility = View.VISIBLE }
        }

        override fun onPageFinished(view: WebView, url: String) {
            tab.url = url
            if (tab === current) { urlBox.setText(shownUrl(url)); progress.visibility = View.INVISIBLE }
            if (url.startsWith(NEWTAB_URL)) {
                val a = JSONArray()
                for (b in bookmarks.all().take(8)) a.put(JSONObject().put("title", b.title).put("url", b.url))
                view.evaluateJavascript("window.renderTiles && window.renderTiles($a)", null)
                tab.title = "Neuer Tab"
            } else if (Urls.isWeb(url)) {
                history.add(url, view.title ?: url)
            }
        }

        override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
            if (!req.isForMainFrame) return
            val msg = android.text.Html.escapeHtml(err.description.toString())
            view.loadDataWithBaseURL(req.url.toString(), "<body style='background:#14161A;color:#E6E8EB;font-family:sans-serif;padding:24px'><h2>Seite nicht erreichbar</h2><p>$msg</p></body>", "text/html", "utf-8", req.url.toString())
        }
    }

    private fun chrome(tab: Tab) = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView, p: Int) {
            if (tab === current) { progress.progress = p; progress.visibility = if (p in 1..99) View.VISIBLE else View.INVISIBLE }
        }

        override fun onReceivedTitle(view: WebView, title: String?) { if (!tab.url.startsWith(NEWTAB_URL)) tab.title = title ?: "" }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message): Boolean {
            val nt = newTab(null, makeWebView())
            (resultMsg.obj as WebView.WebViewTransport).webView = nt.web
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) { tabs.firstOrNull { it.web === window }?.let { closeTab(it) } }

        override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams) = chooseFile(cb, params)
        override fun onPermissionRequest(req: PermissionRequest) = askPermission(req)
    }

    private fun chooseFile(cb: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        fileCallback?.onReceiveValue(null)
        fileCallback = cb
        return try { fileChooser.launch(params.createIntent()); true } catch (_: Exception) { fileCallback = null; false }
    }

    private fun askPermission(req: PermissionRequest) {
        val host = req.origin.host ?: "Seite"
        val wants = req.resources.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
        if (wants.isEmpty()) { req.deny(); return }
        runOnUiThread {
            AlertDialog.Builder(this)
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
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                ua?.let { r.addRequestHeader("User-Agent", it) }
                CookieManager.getInstance().getCookie(url)?.let { r.addRequestHeader("Cookie", it) }
                try {
                    (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
                    Toast.makeText(this, "Download gestartet (Ordner Download)", Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    Toast.makeText(this, "Download nicht möglich: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }
            .setNegativeButton("Nein", null)
            .show()
    }

    // ---------- KI ----------
    private fun toggleAi() {
        if (aiPanel.visibility == View.VISIBLE) { aiPanel.visibility = View.GONE; return }
        val sites = prefs.aiSites()
        showAi(sites.firstOrNull { it.name == prefs.lastAi } ?: sites.first())
    }

    private fun showAi(site: AiSite) {
        aiPanel.visibility = View.VISIBLE
        aiCurrent = site.name
        prefs.lastAi = site.name
        rebuildAiBar()
        val holder = aiHolder ?: return
        val view = aiViews.getOrPut(site.name) {
            makeWebView().also { w ->
                // Chrome-Kennung (Cloudflare mag das), nur Google-Anmeldeseiten bekommen die Firefox-Kennung
                w.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                        val s = r.url.scheme
                        if (s != "http" && s != "https") return true
                        val want = if (isGoogleLogin(r.url)) FIREFOX_UA else chromeUa
                        if (v.settings.userAgentString != want) { v.settings.userAgentString = want; v.loadUrl(r.url.toString()); return true }
                        return false
                    }
                }
                w.webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams) = chooseFile(cb, p)
                    override fun onPermissionRequest(req: PermissionRequest) = askPermission(req)
                    override fun onCreateWindow(v: WebView, isDialog: Boolean, g: Boolean, msg: android.os.Message): Boolean {
                        // Anmelde-Popups (z. B. "Weiter mit Google") öffnen über dem Panel
                        val pop = makeWebView(firefox = true)
                        pop.webViewClient = WebViewClient()
                        pop.webChromeClient = object : WebChromeClient() {
                            override fun onCloseWindow(window: WebView) { closeAiPopup() }
                        }
                        closeAiPopup()
                        aiPopup = pop
                        aiHolder?.addView(pop, FrameLayout.LayoutParams(-1, -1))
                        (msg.obj as WebView.WebViewTransport).webView = pop
                        msg.sendToTarget()
                        return true
                    }
                }
                w.loadUrl(site.url)
            }
        }
        holder.removeAllViews()
        (view.parent as? ViewGroup)?.removeView(view)
        holder.addView(view, FrameLayout.LayoutParams(-1, -1))
        aiPopup?.let { holder.addView(it, FrameLayout.LayoutParams(-1, -1)) }
    }

    private fun closeAiPopup() {
        aiPopup?.let { (it.parent as? ViewGroup)?.removeView(it); it.destroy() }
        aiPopup = null
    }

    /** Text in die KI-Seite setzen. Gesendet wird nie automatisch. */
    private fun askAi(text: String) {
        val sites = prefs.aiSites()
        val site = sites.firstOrNull { it.name == prefs.lastAi } ?: sites.first()
        showAi(site)
        val web = aiViews[site.name] ?: return
        AiBridge.insert(web, text) { ok ->
            if (ok) Toast.makeText(this, "Text steht im Eingabefeld. Zum Senden: Enter.", Toast.LENGTH_SHORT).show()
            else {
                (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Wisp", text))
                Toast.makeText(this, "Eingabefeld nicht gefunden. Text liegt in der Zwischenablage.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun summarizePage() {
        val t = current ?: return
        if (!Urls.isWeb(t.url)) { Toast.makeText(this, "Nur auf normalen Webseiten", Toast.LENGTH_SHORT).show(); return }
        t.web.evaluateJavascript("(function(){var t=document.body?document.body.innerText:'';return JSON.stringify({text:t.slice(0,25000),cut:t.length>25000});})()") { r ->
            try {
                val raw = JSONObject("{\"v\":$r}").getString("v")
                val o = JSONObject(raw)
                if (o.getString("text").isBlank()) { Toast.makeText(this, "Kein Text auf der Seite", Toast.LENGTH_SHORT).show(); return@evaluateJavascript }
                askAi(AiBridge.summarize(t.title, t.url, o.getString("text"), o.getBoolean("cut")))
            } catch (_: Exception) { Toast.makeText(this, "Seite konnte nicht gelesen werden", Toast.LENGTH_SHORT).show() }
        }
    }

    // ---------- Suche auf der Seite ----------
    private fun openFind() { findBar.visibility = View.VISIBLE; findInput.requestFocus(); (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(findInput, 0) }
    private fun closeFind() { findBar.visibility = View.GONE; current?.web?.clearMatches(); findInput.setText(""); findCount.text = "" }

    // ---------- Menü ----------
    private fun showMenu(anchor: View) {
        val m = PopupMenu(this, anchor)
        val t = current
        val marked = t != null && bookmarks.has(t.url)
        m.menu.add(0, 1, 0, "Neuer Tab")
        m.menu.add(0, 2, 1, if (marked) "Lesezeichen entfernen" else "Lesezeichen hinzufügen")
        m.menu.add(0, 3, 2, "Lesezeichen & Verlauf")
        m.menu.add(0, 4, 3, "Auf der Seite suchen")
        m.menu.add(0, 5, 4, "Seite mit KI zusammenfassen")
        m.menu.add(0, 6, 5, if (t?.desktop == true) "Mobile Ansicht" else "Desktop-Ansicht")
        m.menu.add(0, 7, 6, "Teilen")
        m.menu.add(0, 8, 7, "Proton VPN öffnen")
        m.menu.add(0, 9, 8, "Einstellungen")
        m.menu.add(0, 10, 9, "Adblock: ${if (blocklist.enabled) "an" else "aus"} (${blocklist.blocked.get()} blockiert)")
        m.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> newTab(startUrl())
                2 -> t?.let {
                    if (Urls.isWeb(it.url)) {
                        if (bookmarks.has(it.url)) bookmarks.remove(it.url) else bookmarks.add(it.url, it.title)
                        Toast.makeText(this, if (bookmarks.has(it.url)) "Gespeichert" else "Entfernt", Toast.LENGTH_SHORT).show()
                    }
                }
                3 -> libraryLauncher.launch(Intent(this, LibraryActivity::class.java))
                4 -> openFind()
                5 -> summarizePage()
                6 -> t?.let { it.desktop = !it.desktop; applySettings(it); it.web.reload() }
                7 -> t?.let { if (Urls.isWeb(it.url)) startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, it.url), "Teilen")) }
                8 -> {
                    val i = packageManager.getLaunchIntentForPackage("ch.protonvpn.android")
                    if (i != null) startActivity(i) else Toast.makeText(this, "Proton VPN ist nicht installiert", Toast.LENGTH_LONG).show()
                }
                9 -> startActivity(Intent(this, SettingsActivity::class.java))
                10 -> { prefs.adblock = !prefs.adblock; blocklist.enabled = prefs.adblock }
            }
            true
        }
        m.show()
    }

    // ---------- Proxy, VPN, Updates ----------
    private fun applyProxy() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        val exec = Executor { r -> main.post(r) }
        if (prefs.proxyOn && prefs.proxyUrl.isNotBlank()) {
            try {
                ProxyController.getInstance().setProxyOverride(ProxyConfig.Builder().addProxyRule(prefs.proxyUrl.trim()).build(), exec) { }
            } catch (_: Exception) { Toast.makeText(this, "Proxy-Adresse ungültig", Toast.LENGTH_LONG).show() }
        } else {
            try { ProxyController.getInstance().clearProxyOverride(exec) { } } catch (_: Exception) { }
        }
    }

    private fun updateVpnMark() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        vpnMark.visibility = if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) View.VISIBLE else View.GONE
    }

    private fun checkUpdateSoon() {
        if (!prefs.checkUpdates || System.currentTimeMillis() - prefs.lastUpdateCheck < 6 * 3600_000L) return
        Thread {
            val info = Updater.latest(BuildConfig.VERSION_NAME)
            prefs.lastUpdateCheck = System.currentTimeMillis()
            if (info != null) main.post {
                if (isFinishing) return@post
                AlertDialog.Builder(this)
                    .setTitle("Neue Version ${info.version}")
                    .setMessage("Wisp ${info.version} ist da. Die Seite mit der neuen APK öffnen?")
                    .setPositiveButton("Öffnen") { _, _ -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(info.url))) }
                    .setNegativeButton("Später", null)
                    .show()
            }
        }.start()
    }

    override fun onDestroy() {
        aiViews.values.forEach { it.destroy() }
        super.onDestroy()
    }
}
