package app.wisp.browser

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object Updater {
    class Info(val version: String, val url: String)

    fun isNewer(a: String, b: String): Boolean {
        val x = a.trim().removePrefix("v").split('.').map { it.toIntOrNull() ?: 0 }
        val y = b.trim().removePrefix("v").split('.').map { it.toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d > 0
        }
        return false
    }

    /** Fragt die neueste Version bei GitHub ab (im Hintergrund-Thread aufrufen). */
    fun latest(current: String): Info? = try {
        val c = URL("https://api.github.com/repos/Tillso0405/wisp/releases/latest").openConnection() as HttpURLConnection
        c.connectTimeout = 10000
        c.readTimeout = 15000
        c.setRequestProperty("Accept", "application/vnd.github+json")
        if (c.responseCode != 200) null else {
            val o = JSONObject(c.inputStream.bufferedReader().readText())
            val tag = o.getString("tag_name")
            val url = o.getString("html_url")
            if (isNewer(tag, current) && url.startsWith("https://github.com/Tillso0405/wisp/")) Info(tag.removePrefix("v"), url) else null
        }
    } catch (_: Exception) { null }
}
