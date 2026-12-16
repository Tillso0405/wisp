package app.wisp.browser

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

data class Entry(val url: String, val title: String, val time: Long)

/** Kleine JSON-Liste (Lesezeichen oder Verlauf). Neueste zuerst. */
class EntryStore(private val file: File, private val cap: Int) {
    private var items = ArrayList<Entry>()
    private val io = Executors.newSingleThreadExecutor()

    init {
        try {
            val a = JSONArray(file.readText())
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                items.add(Entry(o.getString("url"), o.optString("title", ""), o.optLong("time", 0)))
            }
        } catch (_: Exception) { /* leer starten */ }
    }

    @Synchronized fun all(): List<Entry> = items.toList()
    @Synchronized fun has(url: String) = items.any { it.url == url }

    @Synchronized fun add(url: String, title: String) {
        items.removeAll { it.url == url }
        items.add(0, Entry(url, title.ifBlank { url }, System.currentTimeMillis()))
        while (items.size > cap) items.removeAt(items.size - 1)
        save()
    }

    /** Import: vorhandene und doppelte Adressen überspringen. */
    @Synchronized fun addMany(list: List<Pair<String, String>>): Pair<Int, Int> {
        val have = items.map { it.url }.toHashSet()
        var added = 0
        for ((u, t) in list) {
            if (!have.add(u)) continue
            items.add(Entry(u, t.ifBlank { u }, System.currentTimeMillis()))
            added++
        }
        if (added > 0) save()
        return added to (list.size - added)
    }

    @Synchronized fun remove(url: String) { items.removeAll { it.url == url }; save() }
    @Synchronized fun clear() { items.clear(); save() }

    @Synchronized fun search(q: String, limit: Int = 300): List<Entry> {
        val s = q.trim().lowercase()
        return items.filter { s.isEmpty() || it.url.lowercase().contains(s) || it.title.lowercase().contains(s) }.take(limit)
    }

    private fun save() {
        val a = JSONArray()
        for (e in items) a.put(JSONObject().put("url", e.url).put("title", e.title).put("time", e.time))
        val text = a.toString()
        io.execute { try { file.writeText(text) } catch (_: Exception) { } }
    }
}
