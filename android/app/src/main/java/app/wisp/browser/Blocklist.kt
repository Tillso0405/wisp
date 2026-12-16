package app.wisp.browser

import android.content.Context
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger

/** Host-basierter Werbeblocker. Eingebaute Liste plus eine große Liste, die im Hintergrund nachgeladen wird. */
class Blocklist(private val ctx: Context) {
    @Volatile private var hosts: Set<String> = emptySet()
    val blocked = AtomicInteger(0)
    @Volatile var enabled = true

    init {
        val set = HashSet<String>()
        ctx.assets.open("blocklist.txt").bufferedReader().useLines { parse(it, set) }
        val f = cacheFile()
        if (f.exists()) f.bufferedReader().useLines { parse(it, set) }
        hosts = set
        if (!f.exists() || System.currentTimeMillis() - f.lastModified() > 3L * 24 * 3600 * 1000) refreshAsync()
    }

    private fun cacheFile() = File(ctx.filesDir, "hosts.txt")

    private fun parse(lines: Sequence<String>, into: MutableSet<String>) {
        for (raw in lines) {
            val line = raw.substringBefore('#').trim()
            if (line.isEmpty()) continue
            val parts = line.split(Regex("\\s+"))
            val host = (if (parts.size >= 2 && (parts[0] == "0.0.0.0" || parts[0] == "127.0.0.1")) parts[1] else parts[0]).lowercase()
            if (host.contains('.') && host != "0.0.0.0" && !host.startsWith("localhost")) into.add(host)
        }
    }

    private fun refreshAsync() {
        Thread {
            try {
                val c = URL("https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts").openConnection() as HttpURLConnection
                c.connectTimeout = 15000
                c.readTimeout = 30000
                if (c.responseCode != 200) return@Thread
                val tmp = File(ctx.filesDir, "hosts.tmp")
                var total = 0L
                c.inputStream.use { i -> tmp.outputStream().use { o ->
                    val buf = ByteArray(16384)
                    while (true) {
                        val n = i.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > 12L * 1024 * 1024) throw IllegalStateException("zu groß")
                        o.write(buf, 0, n)
                    }
                } }
                val set = HashSet(hosts)
                tmp.bufferedReader().useLines { parse(it, set) }
                tmp.renameTo(cacheFile())
                hosts = set
            } catch (_: Exception) {
                // offline oder Fehler: eingebaute Liste reicht
            }
        }.start()
    }

    fun isBlocked(host: String?): Boolean = enabled && matches(hosts, host)

    companion object {
        /** Treffer, wenn der Host oder eine Oberdomain in der Liste steht. */
        fun matches(hosts: Set<String>, host: String?): Boolean {
            if (host == null) return false
            var h = host.lowercase()
            while (h.contains('.')) {
                if (hosts.contains(h)) return true
                h = h.substringAfter('.')
            }
            return false
        }
    }
}
