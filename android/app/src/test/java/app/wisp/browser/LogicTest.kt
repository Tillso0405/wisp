package app.wisp.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private val ddg = "https://duckduckgo.com/?q=%s"

    @Test fun urlsAreCompleted() {
        assertEquals("https://example.com", Urls.normalize("example.com", ddg, false))
        assertEquals("https://example.com/a?b=1", Urls.normalize("https://example.com/a?b=1", ddg, false))
        assertEquals("http://localhost:3000", Urls.normalize("localhost:3000", ddg, false))
        assertEquals("http://192.168.0.1:8080/x", Urls.normalize("192.168.0.1:8080/x", ddg, false))
    }

    @Test fun searchTermsGoToSearch() {
        assertEquals("https://duckduckgo.com/?q=hallo%20welt", Urls.normalize("hallo welt", ddg, false))
        assertEquals("https://duckduckgo.com/?q=kotlin", Urls.normalize("kotlin", ddg, false))
    }

    @Test fun dangerousSchemesNeverLoadDirectly() {
        assertTrue(Urls.normalize("javascript:alert(1)", ddg, false).startsWith("https://duckduckgo.com/"))
        assertTrue(Urls.normalize("file:///etc/passwd", ddg, false).startsWith("https://duckduckgo.com/"))
        assertEquals("", Urls.normalize("   ", ddg, false))
    }

    @Test fun httpsOnlyUpgrades() {
        assertEquals("https://a.example/x", Urls.normalize("http://a.example/x", ddg, true))
        assertEquals("http://a.example/x", Urls.normalize("http://a.example/x", ddg, false))
    }

    @Test fun blocklistMatchesParentDomains() {
        val h = setOf("doubleclick.net", "ads.example.org")
        assertTrue(Blocklist.matches(h, "doubleclick.net"))
        assertTrue(Blocklist.matches(h, "static.doubleclick.net"))
        assertTrue(Blocklist.matches(h, "A.B.ads.example.org"))
        assertFalse(Blocklist.matches(h, "example.org"))
        assertFalse(Blocklist.matches(h, "notdoubleclick.net"))
        assertFalse(Blocklist.matches(h, null))
    }

    @Test fun netscapeImport() {
        val html = """<DL><DT><A HREF="https://x.example/?a=1&amp;b=2" ADD_DATE="1">Titel &amp; <b>fett</b></A>
            <DT><A HREF="javascript:evil()">Böse</A><DT><a href="http://y.example">Klein</a></DL>"""
        val r = Importer.parseNetscape(html)
        assertEquals(2, r.size)
        assertEquals("https://x.example/?a=1&b=2", r[0].first)
        assertEquals("Titel & fett", r[0].second)
    }

    @Test fun versionCompare() {
        assertTrue(Updater.isNewer("v2.7.0", "2.6.0"))
        assertFalse(Updater.isNewer("2.6.0", "2.6.0"))
        assertFalse(Updater.isNewer("2.5.9", "2.6.0"))
        assertTrue(Updater.isNewer("2.10.0", "2.9.9"))
    }

    @Test fun aiSitesAreValidated() {
        val s = Prefs.parseAiSites("Claude|https://claude.ai/\nSchlecht|javascript:1\nohne trenner\nGemini|https://gemini.google.com/")
        assertEquals(listOf("Claude", "Gemini"), s.map { it.name })
    }
}
