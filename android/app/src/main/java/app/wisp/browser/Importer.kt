package app.wisp.browser

/** Lesezeichen aus einer exportierten HTML-Datei (Firefox, Chrome, Edge, ...). */
object Importer {
    private val link = Regex("<A\\s[^>]*?HREF=\"([^\"]*)\"[^>]*>([\\s\\S]*?)</A>", RegexOption.IGNORE_CASE)
    private val tag = Regex("<[^>]*>")

    private fun decode(s: String) = s.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'")

    fun parseNetscape(html: String): List<Pair<String, String>> {
        val out = ArrayList<Pair<String, String>>()
        for (m in link.findAll(html)) {
            val url = decode(m.groupValues[1])
            if (!Urls.isWeb(url) || url.length > 2048) continue
            out.add(url to decode(m.groupValues[2].replace(tag, "")).trim().take(300))
            if (out.size >= 20000) break
        }
        return out
    }
}
