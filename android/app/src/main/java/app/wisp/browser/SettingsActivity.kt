package app.wisp.browser

import android.app.AlertDialog
import android.app.role.RoleManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

class SettingsActivity : AppCompatActivity() {
    private lateinit var prefs: Prefs
    private lateinit var pal: Palette
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    /** Auswahlfeld mit lesbarer Schrift im gewählten Design. */
    private fun themedAdapter(items: List<String>) = object : ArrayAdapter<String>(this, android.R.layout.simple_spinner_dropdown_item, items) {
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
            (super.getView(position, convertView, parent) as TextView).also { it.setTextColor(pal.fg) }
        override fun getDropDownView(position: Int, convertView: View?, parent: ViewGroup): View =
            (super.getDropDownView(position, convertView, parent) as TextView).also { it.setTextColor(pal.fg); it.setBackgroundColor(pal.field) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        pal = Palette.of(prefs.theme)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = pal.light
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = pal.light

        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18), dp(12), dp(18), dp(40)) }
        val scroll = ScrollView(this).apply { setBackgroundColor(pal.bg); addView(col) }
        setContentView(scroll)
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }

        fun title(t: String) = col.addView(TextView(this).apply { text = t.uppercase(); setTextColor(pal.dim); textSize = 12f; letterSpacing = 0.08f; setPadding(0, dp(22), 0, dp(6)) })
        fun hint(t: String) = col.addView(TextView(this).apply { text = t; setTextColor(pal.dim); textSize = 12f; setPadding(0, dp(2), 0, dp(4)) })
        fun check(label: String, get: () -> Boolean, set: (Boolean) -> Unit) = col.addView(CheckBox(this).apply {
            text = label; setTextColor(pal.fg); isChecked = get(); setOnCheckedChangeListener { _, v -> set(v) }
        })
        fun field(initial: String, hintText: String, lines: Int = 1, onChange: (String) -> Unit): EditText = EditText(this).apply {
            setText(initial); hint = hintText; setHintTextColor(pal.dim); setTextColor(pal.fg); textSize = 14f
            if (lines == 1) setSingleLine() else minLines = lines
            setBackgroundColor(pal.field); setPadding(dp(12), dp(10), dp(12), dp(10))
            addTextChangedListener(object : android.text.TextWatcher {
                override fun afterTextChanged(s: android.text.Editable?) { onChange(s?.toString() ?: "") }
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            })
        }.also { col.addView(it, LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT)) }
        fun button(label: String, click: () -> Unit) = col.addView(Button(this).apply {
            text = label; isAllCaps = false; setOnClickListener { click() }
        })

        col.addView(TextView(this).apply { text = "Einstellungen"; setTextColor(pal.fg); textSize = 26f; typeface = android.graphics.Typeface.DEFAULT_BOLD })
        hint("Wisp ${BuildConfig.VERSION_NAME}")

        title("Suche")
        val names = SEARCH_PRESETS.keys.toList()
        val sp = Spinner(this)
        sp.adapter = themedAdapter(names + "Eigene Adresse")
        val cur = SEARCH_PRESETS.entries.indexOfFirst { it.value == prefs.searchUrl }
        sp.setSelection(if (cur >= 0) cur else names.size)
        col.addView(sp)
        val custom = field(if (cur >= 0) "" else prefs.searchUrl, "Eigene Suche, %s steht für den Suchbegriff") { v ->
            if (sp.selectedItemPosition == names.size && v.contains("%s") && Urls.isWeb(v)) prefs.searchUrl = v
        }
        sp.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: android.widget.AdapterView<*>?, v: View?, pos: Int, id: Long) {
                custom.visibility = if (pos == names.size) View.VISIBLE else View.GONE
                if (pos < names.size) prefs.searchUrl = SEARCH_PRESETS.getValue(names[pos])
            }
            override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
        }
        title("Startseite")
        field(prefs.homepage, "Leer = Neue-Tab-Seite mit Kacheln") { prefs.homepage = it.trim().let { u -> if (u.isEmpty() || Urls.isWeb(u)) u else prefs.homepage } }
        check("Tabs beim Start wiederherstellen", { prefs.restoreTabs }, { prefs.restoreTabs = it })

        title("Design")
        val themeSp = Spinner(this)
        val keys = Palette.NAMES.keys.toList()
        themeSp.adapter = themedAdapter(Palette.NAMES.values.toList())
        themeSp.setSelection(keys.indexOf(prefs.theme).coerceAtLeast(0))
        themeSp.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(p: android.widget.AdapterView<*>?, v: View?, pos: Int, id: Long) {
                if (prefs.theme != keys[pos]) { prefs.theme = keys[pos]; recreate() }
            }
            override fun onNothingSelected(p: android.widget.AdapterView<*>?) {}
        }
        col.addView(themeSp)
        val zoomLabel = TextView(this).apply { setTextColor(pal.fg); text = "Textgröße auf Webseiten: ${prefs.textZoom}%"; setPadding(0, dp(10), 0, 0) }
        col.addView(zoomLabel)
        col.addView(SeekBar(this).apply {
            max = 100; progress = prefs.textZoom - 70
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(s: SeekBar?, p: Int, fromUser: Boolean) { prefs.textZoom = 70 + p; zoomLabel.text = "Textgröße auf Webseiten: ${70 + p}%" }
                override fun onStartTrackingTouch(s: SeekBar?) {}
                override fun onStopTrackingTouch(s: SeekBar?) {}
            })
        })

        title("Datenschutz & Speed")
        check("Werbung und Tracker blockieren", { prefs.adblock }, { prefs.adblock = it })
        check("Nur HTTPS (http:// automatisch auf https:// umstellen)", { prefs.httpsOnly }, { prefs.httpsOnly = it })
        button("Browserdaten löschen (Verlauf, Cookies, Cache)") {
            AlertDialog.Builder(this)
                .setTitle("Alles löschen?")
                .setMessage("Du wirst auf den meisten Webseiten abgemeldet, auch bei Claude und Gemini. Lesezeichen und Einstellungen bleiben.")
                .setPositiveButton("Löschen") { _, _ ->
                    CookieManager.getInstance().removeAllCookies(null)
                    WebStorage.getInstance().deleteAllData()
                    File(filesDir, "history.json").delete()
                    Toast.makeText(this, "Gelöscht. Beim nächsten Start ist der Verlauf leer.", Toast.LENGTH_LONG).show()
                }
                .setNegativeButton("Abbrechen", null).show()
        }

        title("KI-Seitenleiste")
        hint("Eine Seite pro Zeile: Name|Adresse. Beispiel: Claude|https://claude.ai/")
        field(prefs.aiSitesText, "Name|https://...", 3) { v -> if (Prefs.parseAiSites(v).isNotEmpty()) prefs.aiSitesText = v }
        check("Firefox-Kennung für normale Tabs (kann die Google-Anmeldung auf Webseiten ermöglichen)", { prefs.uaFirefox }, { prefs.uaFirefox = it })
        hint("Markierten Text in einer App halten und \"Wisp: Mit KI erklären\" wählen. Seite zusammenfassen steht im Menü. Gesendet wird nie automatisch.")

        title("VPN & Proxy")
        check("Proxy benutzen", { prefs.proxyOn }, { prefs.proxyOn = it })
        field(prefs.proxyUrl, "z. B. http://host:8080 oder socks5://host:1080") { prefs.proxyUrl = it.trim() }
        hint("Proton VPN: Wisp zeigt VPN an, sobald ein VPN aktiv ist (Menü > Proton VPN öffnen).")

        title("Standardbrowser & Updates")
        button("Als Standardbrowser einrichten") {
            if (Build.VERSION.SDK_INT >= 29) {
                val rm = getSystemService(RoleManager::class.java)
                if (rm.isRoleAvailable(RoleManager.ROLE_BROWSER) && !rm.isRoleHeld(RoleManager.ROLE_BROWSER)) { startActivity(rm.createRequestRoleIntent(RoleManager.ROLE_BROWSER)); return@button }
                if (rm.isRoleHeld(RoleManager.ROLE_BROWSER)) { Toast.makeText(this, "Wisp ist schon Standardbrowser", Toast.LENGTH_SHORT).show(); return@button }
            }
            startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
        }
        check("Beim Start nach neuen Versionen suchen", { prefs.checkUpdates }, { prefs.checkUpdates = it })
        button("Jetzt nach Updates suchen") {
            Toast.makeText(this, "Suche…", Toast.LENGTH_SHORT).show()
            Thread {
                val info = Updater.latest(BuildConfig.VERSION_NAME)
                runOnUiThread {
                    if (info == null) Toast.makeText(this, "Du hast die neueste Version", Toast.LENGTH_SHORT).show()
                    else AlertDialog.Builder(this).setTitle("Neue Version ${info.version}").setMessage("Die Seite mit der neuen APK öffnen?")
                        .setPositiveButton("Öffnen") { _, _ -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(info.url))) }
                        .setNegativeButton("Später", null).show()
                }
            }.start()
        }
    }
}
