package app.wisp.browser

import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import org.json.JSONObject

/** Setzt Text in das Eingabefeld einer KI-Seite. Es wird nie automatisch gesendet. */
object AiBridge {
    fun script(text: String): String = """
        (function(t){
          var el=document.querySelector('textarea, [contenteditable="true"], [role="textbox"]');
          if(!el) return 'no';
          el.focus();
          if(el.tagName==='TEXTAREA'||el.tagName==='INPUT'){
            var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto,'value').set.call(el,t);
            el.dispatchEvent(new Event('input',{bubbles:true}));
          } else { document.execCommand('insertText',false,t); }
          return 'ok';
        })(${JSONObject.quote(text)})
    """.trimIndent()

    /** Wartet bis die Seite ein Eingabefeld hat (max. ~25 s). Ergebnis true = eingesetzt. */
    fun insert(web: WebView, text: String, done: (Boolean) -> Unit) {
        val h = Handler(Looper.getMainLooper())
        var tries = 0
        fun attempt() {
            tries++
            web.evaluateJavascript(script(text)) { r ->
                if (r != null && r.contains("ok")) done(true)
                else if (tries >= 50) done(false)
                else h.postDelayed({ attempt() }, 500)
            }
        }
        attempt()
    }

    fun explain(sel: String) = "Erkläre mir bitte kurz:\n\n\"${sel.take(8000)}\""

    fun summarize(title: String, url: String, text: String, cut: Boolean) =
        "Fasse diese Webseite kurz zusammen.\n\nTitel: $title\nAdresse: $url\n\n$text" + if (cut) "\n\n[Text wurde gekürzt]" else ""
}
