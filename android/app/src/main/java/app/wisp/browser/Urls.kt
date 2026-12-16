package app.wisp.browser

import java.net.URLEncoder

/** Reine Logik (ohne Android), damit sie als JVM-Test laufen kann. */
object Urls {
    private val scheme = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:")

    fun isWeb(u: String) = u.startsWith("http://", true) || u.startsWith("https://", true)

    fun searchUrl(template: String, q: String): String =
        template.replace("%s", URLEncoder.encode(q, "UTF-8").replace("+", "%20"))

    /** Eingabe der Adresszeile -> URL. Nur http(s): javascript: und Co. werden zur Suche. */
    fun normalize(input: String, searchTemplate: String, httpsOnly: Boolean): String {
        val t = input.trim()
        if (t.isEmpty()) return ""
        if (isWeb(t)) return if (httpsOnly && t.startsWith("http://", true)) "https://" + t.substring(7) else t
        if (scheme.containsMatchIn(t) && !t.contains(' ') && !Regex("^[^/:]+:\\d+").containsMatchIn(t)) {
            return searchUrl(searchTemplate, t) // fremdes Schema (javascript:, file: ...) nie direkt laden
        }
        val looksLikeHost = !t.contains(' ') && (t.contains('.') || t.startsWith("localhost"))
        if (looksLikeHost) {
            val local = t.startsWith("localhost") || Regex("^\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?(/.*)?$").matches(t)
            return (if (local && !httpsOnly) "http://" else "https://") + t
        }
        return searchUrl(searchTemplate, t)
    }

    fun host(u: String): String? = try { java.net.URI(u).host } catch (_: Exception) { null }
}
