package app.wisp.browser

import android.content.Context

val SEARCH_PRESETS = linkedMapOf(
    "DuckDuckGo" to "https://duckduckgo.com/?q=%s",
    "Google" to "https://www.google.com/search?q=%s",
    "Bing" to "https://www.bing.com/search?q=%s",
    "Brave" to "https://search.brave.com/search?q=%s",
    "Yahoo" to "https://search.yahoo.com/search?p=%s",
    "Ecosia" to "https://www.ecosia.org/search?q=%s",
    "Startpage" to "https://www.startpage.com/do/search?q=%s",
    "Qwant" to "https://www.qwant.com/?q=%s",
    "Kagi" to "https://kagi.com/search?q=%s",
    "Perplexity" to "https://www.perplexity.ai/search?q=%s",
    "Yandex" to "https://yandex.com/search/?text=%s",
    "Baidu" to "https://www.baidu.com/s?wd=%s",
    "Naver" to "https://search.naver.com/search.naver?query=%s",
    "Mojeek" to "https://www.mojeek.com/search?q=%s",
    "Google (Bilder)" to "https://www.google.com/search?tbm=isch&q=%s",
    "YouTube" to "https://www.youtube.com/results?search_query=%s",
    "Wikipedia" to "https://de.wikipedia.org/w/index.php?search=%s",
)

class AiSite(val name: String, val url: String)

class Prefs(ctx: Context) {
    private val p = ctx.getSharedPreferences("wisp", Context.MODE_PRIVATE)

    private fun str(k: String, d: String) = p.getString(k, d) ?: d
    private fun put(k: String, v: Any) = p.edit().apply {
        when (v) { is String -> putString(k, v); is Boolean -> putBoolean(k, v); is Int -> putInt(k, v); is Long -> putLong(k, v) }
    }.apply()

    var searchUrl: String get() = str("searchUrl", SEARCH_PRESETS.getValue("DuckDuckGo")); set(v) = put("searchUrl", v)
    var theme: String get() = str("theme", "dark"); set(v) = put("theme", v)
    var adblock: Boolean get() = p.getBoolean("adblock", true); set(v) = put("adblock", v)
    var httpsOnly: Boolean get() = p.getBoolean("httpsOnly", false); set(v) = put("httpsOnly", v)
    var homepage: String get() = str("homepage", ""); set(v) = put("homepage", v)
    var restoreTabs: Boolean get() = p.getBoolean("restoreTabs", true); set(v) = put("restoreTabs", v)
    var textZoom: Int get() = p.getInt("textZoom", 100); set(v) = put("textZoom", v)
    var proxyUrl: String get() = str("proxyUrl", ""); set(v) = put("proxyUrl", v)
    var proxyOn: Boolean get() = p.getBoolean("proxyOn", false); set(v) = put("proxyOn", v)
    var checkUpdates: Boolean get() = p.getBoolean("checkUpdates", true); set(v) = put("checkUpdates", v)
    var lastUpdateCheck: Long get() = p.getLong("lastUpdateCheck", 0); set(v) = put("lastUpdateCheck", v)
    var uaFirefox: Boolean get() = p.getBoolean("uaFirefox", false); set(v) = put("uaFirefox", v)
    var lastAi: String get() = str("lastAi", "Claude"); set(v) = put("lastAi", v)
    var session: String get() = str("session", ""); set(v) = put("session", v)
    var aiSitesText: String
        get() = str("aiSites", "Claude|https://claude.ai/\nGemini|https://gemini.google.com/")
        set(v) = put("aiSites", v)

    fun aiSites(): List<AiSite> = parseAiSites(aiSitesText).ifEmpty { parseAiSites("Claude|https://claude.ai/") }

    companion object {
        fun parseAiSites(text: String): List<AiSite> = text.lines().mapNotNull { l ->
            val parts = l.split('|', limit = 2)
            if (parts.size != 2) return@mapNotNull null
            val name = parts[0].trim().take(24)
            val url = parts[1].trim()
            if (name.isEmpty() || !Urls.isWeb(url)) null else AiSite(name, url)
        }.take(6)
    }
}

class Palette(val bg: Int, val bar: Int, val field: Int, val fg: Int, val dim: Int, val accent: Int, val light: Boolean) {
    companion object {
        fun of(theme: String) = when (theme) {
            "amoled" -> Palette(0xFF000000.toInt(), 0xFF0A0A0A.toInt(), 0xFF1A1A1A.toInt(), 0xFFE6E8EB.toInt(), 0xFF8A9099.toInt(), 0xFF6EA8FE.toInt(), false)
            "light" -> Palette(0xFFF2F3F5.toInt(), 0xFFFFFFFF.toInt(), 0xFFE6E8EC.toInt(), 0xFF1C1F24.toInt(), 0xFF5D6572.toInt(), 0xFF2563EB.toInt(), true)
            "aurora" -> Palette(0xFF0B1020.toInt(), 0xFF111A30.toInt(), 0xFF1E2A4A.toInt(), 0xFFE8F0FF.toInt(), 0xFF8497C0.toInt(), 0xFF4FE3C1.toInt(), false)
            "sunset" -> Palette(0xFF1A1218.toInt(), 0xFF241823.toInt(), 0xFF38263A.toInt(), 0xFFFBE9EE.toInt(), 0xFFB799A6.toInt(), 0xFFFF8A5C.toInt(), false)
            else -> Palette(0xFF14161A.toInt(), 0xFF1B1E24.toInt(), 0xFF262A31.toInt(), 0xFFE6E8EB.toInt(), 0xFF8A9099.toInt(), 0xFF6EA8FE.toInt(), false)
        }
        val NAMES = linkedMapOf("dark" to "Dunkel", "amoled" to "AMOLED-Schwarz", "light" to "Hell", "aurora" to "Aurora", "sunset" to "Sonnenuntergang")
    }
}
