package app.wisp.browser

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

/** Lesezeichen und Verlauf: Tippen öffnet in neuem Tab, langes Drücken löscht. */
class LibraryActivity : AppCompatActivity() {
    private lateinit var pal: Palette
    private lateinit var bookmarks: EntryStore
    private lateinit var history: EntryStore
    private lateinit var list: ListView
    private lateinit var search: EditText
    private lateinit var info: TextView
    private var showBookmarks = true
    private var rows: List<Entry> = emptyList()
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private val importer = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        uri ?: return@registerForActivityResult
        try {
            val text = contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            if (text.length > 20_000_000) throw IllegalStateException("Datei zu groß")
            val items = Importer.parseNetscape(text)
            val (added, skipped) = bookmarks.addMany(items)
            info.text = if (items.isEmpty()) "Keine Lesezeichen gefunden. Ist es eine exportierte HTML-Datei?" else "$added neu, $skipped übersprungen."
            render()
        } catch (e: Exception) { info.text = "Fehler: ${e.message}" }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = Prefs(this)
        pal = Palette.of(prefs.theme)
        bookmarks = EntryStore(File(filesDir, "bookmarks.json"), 5000)
        history = EntryStore(File(filesDir, "history.json"), 2000)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = pal.light
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = pal.light

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(pal.bg); setPadding(dp(14), dp(10), dp(14), 0) }
        root.addView(TextView(this).apply { text = "Bibliothek"; setTextColor(pal.fg); textSize = 24f; typeface = Typeface.DEFAULT_BOLD })

        val tabsRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(8), 0, dp(4)) }
        val bBtn = Button(this).apply { text = "Lesezeichen"; isAllCaps = false }
        val hBtn = Button(this).apply { text = "Verlauf"; isAllCaps = false }
        tabsRow.addView(bBtn); tabsRow.addView(hBtn)
        root.addView(tabsRow)

        search = EditText(this).apply {
            hint = "Suchen…"; setHintTextColor(pal.dim); setTextColor(pal.fg); setSingleLine(); setBackgroundColor(pal.field)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : android.text.TextWatcher {
                override fun afterTextChanged(s: android.text.Editable?) { render() }
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            })
        }
        root.addView(search, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT))

        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(6), 0, dp(2)) }
        val importBtn = Button(this).apply { text = "Importieren (HTML)"; isAllCaps = false; setOnClickListener { importer.launch(arrayOf("text/html", "*/*")) } }
        val clearBtn = Button(this).apply { text = "Verlauf löschen"; isAllCaps = false; setOnClickListener {
            AlertDialog.Builder(this@LibraryActivity).setMessage("Ganzen Verlauf löschen?").setPositiveButton("Löschen") { _, _ -> history.clear(); render() }.setNegativeButton("Abbrechen", null).show()
        } }
        actions.addView(importBtn); actions.addView(clearBtn)
        root.addView(actions)
        info = TextView(this).apply { setTextColor(pal.dim); textSize = 12f }
        root.addView(info)

        list = ListView(this).apply { divider = null; setBackgroundColor(pal.bg) }
        root.addView(list, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left + dp(14), b.top + dp(10), b.right + dp(14), b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        bBtn.setOnClickListener { showBookmarks = true; render() }
        hBtn.setOnClickListener { showBookmarks = false; render() }
        list.setOnItemClickListener { _, _, i, _ ->
            setResult(RESULT_OK, Intent().putExtra("open", rows[i].url))
            finish()
        }
        list.setOnItemLongClickListener { _, _, i, _ ->
            val e = rows[i]
            AlertDialog.Builder(this).setTitle(e.title).setMessage(e.url)
                .setPositiveButton("Löschen") { _, _ -> (if (showBookmarks) bookmarks else history).remove(e.url); render() }
                .setNegativeButton("Abbrechen", null).show()
            true
        }
        render()
        importBtn.visibility = View.VISIBLE
        clearBtn.visibility = View.VISIBLE
        bBtn.setOnClickListener { showBookmarks = true; importBtn.visibility = View.VISIBLE; clearBtn.visibility = View.GONE; render() }
        hBtn.setOnClickListener { showBookmarks = false; importBtn.visibility = View.GONE; clearBtn.visibility = View.VISIBLE; render() }
        clearBtn.visibility = View.GONE
    }

    private fun render() {
        rows = (if (showBookmarks) bookmarks else history).search(search.text.toString())
        val adapter = object : android.widget.BaseAdapter() {
            override fun getCount() = rows.size
            override fun getItem(i: Int) = rows[i]
            override fun getItemId(i: Int) = i.toLong()
            override fun getView(i: Int, v: View?, p: ViewGroup?): View {
                val e = rows[i]
                val box = LinearLayout(this@LibraryActivity).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(4), dp(10), dp(4), dp(10)) }
                box.addView(TextView(this@LibraryActivity).apply { text = e.title; setTextColor(pal.fg); textSize = 15f; setSingleLine(); ellipsize = android.text.TextUtils.TruncateAt.END })
                box.addView(TextView(this@LibraryActivity).apply { text = e.url; setTextColor(pal.dim); textSize = 12f; setSingleLine(); ellipsize = android.text.TextUtils.TruncateAt.END })
                return box
            }
        }
        list.adapter = adapter
        if (rows.isEmpty()) info.text = if (info.text.isNullOrEmpty()) "Nichts vorhanden." else info.text
    }
}
