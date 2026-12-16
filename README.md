# Wisp

**A light, fast, customizable desktop browser with your AI assistants built in.**

Wisp is a small Chromium-based browser for Windows. It does the basics well (tabs, address bar, search), blocks ads out of the box, keeps memory use low, and has a side panel where Claude, Gemini, or any AI site you choose stays one click away, without opening yet another tab or window.

## Why Wisp?

- **Your AI next to every page.** Press `Ctrl+B` and Claude or Gemini opens in a sidebar. You stay logged in between sessions. Ask about the page you're reading without switching context.
- **Easy on RAM.** Tabs you haven't touched for a while are put to sleep and reloaded when you click them. The AI sidebar only loads when you first open it and can be unloaded again with one click. A live RAM readout shows what the browser is using.
- **No ads, by default.** Ads and trackers are blocked at the network level (EasyList, EasyPrivacy and uBlock filter lists), before they load. A shield in the toolbar shows how many requests were blocked on the current page and toggles blocking on or off.
- **A complete everyday browser.** Bookmarks, history with address-bar suggestions, downloads, find in page, right-click menus, reopen closed tabs, session restore, permission prompts for camera/location/notifications, an optional HTTPS-only mode, and friendly error and crash pages.
- **VPN and proxy.** A 🔒 button starts your Proton VPN app and shows whether a Proton network adapter is active. Or set your own HTTP/SOCKS proxy for tabs, the AI sidebar, or both.
- **Updates and welcome.** A first-run welcome page for the basics, and an updater that downloads the new version from GitHub, checks its SHA-256 and installs it.
- **Make it yours.** Themes, accent color, your own CSS, 17 built-in search engines or any search URL, a custom homepage, and a sidebar you can place left or right. Everything lives in one settings page (`Ctrl+,`).
- **Small and hackable.** Plain TypeScript, no UI framework, a few thousand lines, with unit tests and an end-to-end smoke test.

## Install

Download from the [Releases page](https://github.com/Tillso0405/wisp/releases):

| File | What it is |
|---|---|
| `Wisp-x.y.z-setup.msi` | Installer. Adds Start Menu and desktop shortcuts, installs for your user (no admin needed). |
| `Wisp-x.y.z-portable.exe` | Single file, no install. Double-click to run. |

**Linux (x64):** the `.AppImage` (make it executable and run it) or the `.deb` (`sudo apt install ./<file>.deb`).
On Ubuntu 24.04 and newer the AppImage may refuse to start because of a kernel sandbox restriction; use the `.deb`, or run the AppImage with `--no-sandbox` (this weakens browser security).

> The Windows files are not code-signed yet, so Windows SmartScreen shows an "unknown publisher" warning. Click **More info**, then **Run anyway**.
>
> **Windows 11 with Smart App Control (SAC) on:** SAC blocks unsigned apps completely, there is no "Run anyway". Options until Wisp is signed: run from source (`npm install`, `npm start`), or turn SAC off (Windows Security > App & browser control > Smart App Control). Turning SAC off cannot be undone without reinstalling Windows, so only do that if you understand the trade-off.

## Customize

Open **Settings** with the gear button or `Ctrl+,`. Changes apply instantly.

- **Design:** six themes (Dark, Midnight, Forest, Rose, Amber, Light), a custom accent color, and a CSS box to restyle the whole browser UI (variables: `--bg --bar --tab --tab-active --fg --dim --accent --hover --on-accent`).
- **Search and start:** DuckDuckGo, Google, Bing, Brave, Yahoo, Ecosia, Startpage, Qwant, Kagi, Perplexity, Yandex, Baidu, Naver, Mojeek, YouTube, Wikipedia, or your own URL with `%s` as the query. Optional homepage for new tabs.
- **AI sidebar:** add, rename, or remove up to 6 sites (any website works, not just AI), choose the side and width.
- **Memory and privacy:** how long before idle tabs sleep, adblock on/off, RAM readout on/off.

## Keyboard shortcuts

| Key | Action |
|---|---|
| Ctrl+T / Ctrl+W | New / close tab |
| Ctrl+Shift+T | Reopen closed tab |
| Ctrl+L, F6 | Focus address bar |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PgDn/PgUp | Switch tabs |
| Ctrl+1..8 / Ctrl+9 | Tab 1-8 / last tab |
| Alt+Left / Alt+Right | Back / forward |
| Ctrl+R, F5, Ctrl+Shift+R | Reload / hard reload |
| Ctrl+F | Find in page |
| Ctrl+D | Bookmark this page |
| Ctrl+Shift+O / Ctrl+H / Ctrl+J | Bookmarks / history / downloads |
| Ctrl+B | Toggle AI sidebar |
| Ctrl+Shift+C / Ctrl+Shift+G | Open first / second AI site |
| Ctrl+Shift+S | Unload the AI sidebar from RAM |
| Ctrl+Shift+A | Adblock on/off |
| Ctrl+, | Settings |
| Ctrl+ + / - / 0 | Zoom |
| F11 | Full screen |
| F12 | DevTools |

Right-click works on pages (open link in new tab, copy, search, inspect) and on tabs (duplicate, sleep, close others, reopen).
Internal pages have addresses too: `wisp://settings`, `wisp://welcome`, `wisp://bookmarks`, `wisp://history`, `wisp://downloads`.

## Build from source

Needs Node.js 20+.

```
npm install
npm start        # build and run
npm test         # unit tests
npm run smoke    # end-to-end test (starts the app on a temporary profile)
npm run dist     # portable .exe and .msi in release/ (Windows)
npm run dist:linux  # AppImage and .deb in release/ (run on Linux)
```

Code layout: `src/main` (window, tabs, sidebar, adblock, settings, history, downloads, permissions), `src/preload` (secure bridges, `contextIsolation` on), `src/renderer` (browser UI, settings, library and error pages), `src/test` (unit tests).
Set `WISP_PROFILE=<folder>` to run with a separate data folder.

## VPN and proxy

- **Proton VPN:** Wisp does not log in to Proton for you and never sees your Proton password. Proton has no public API for third-party apps, and a VPN tunnel needs system rights a browser doesn't have. Instead, the 🔒 button starts the installed Proton VPN app (or opens the download page) and turns green when a network adapter with "proton" in its name is up. That detection is a heuristic; if it misses your setup, you can still start the app from the button.
- **Own proxy:** Settings > VPN & Proxy. Supports `http://`, `https://`, `socks4://` and `socks5://`, for tabs, for the AI sidebar, or for both. Proxy username and password are stored encrypted with the operating system's secure storage (not stored at all where that isn't available). Update checks and the one-time adblock filter download don't use the proxy.

## Updates

Wisp shows a button when a newer release exists on GitHub. Clicking it asks for confirmation, downloads the matching file, checks its SHA-256 against GitHub's published digest and installs it:
MSI installs start the installer, the AppImage replaces itself and restarts, the portable `.exe` lands in your Downloads folder, and `.deb` installs open the release page.
The SHA-256 check protects against broken downloads, not against a compromised release, because the files are not digitally signed yet.

## Privacy and security

- **Your data stays local.** Settings, history, bookmarks and logins are stored in `%APPDATA%\Wisp`. Wisp has no accounts and no telemetry.
- **One network call of its own:** at startup Wisp asks GitHub for the latest release to show an "update available" button (turn it off in Settings). Nothing is installed without your confirmation.
- **Permissions:** camera, microphone, location, notifications and similar are blocked until you allow them per site. Decisions can be cleared in Settings.
- **Downloads** go to your Downloads folder; executable file types are never opened directly from Wisp.
- **HTTPS-only mode** (optional) upgrades `http://` to `https://` except for local addresses.
- **Not a hardened browser.** Wisp is built on Electron, so security fixes arrive when it is rebuilt with a newer Electron. Fine for everyday browsing and AI chats; don't rely on it for sensitive things like banking.
- Google sign-in in the sidebar can still be refused sometimes, because Electron isn't identical to desktop Chrome.
- Windows and Linux are built and tested in CI. macOS is not built.
- On Linux, Wisp is not registered as a default browser yet.

## Code signing

Releases are built in GitHub Actions. Signing through the [SignPath Foundation](https://signpath.org) is prepared but not active yet, see [docs/SIGNING.md](docs/SIGNING.md). Until then Windows SmartScreen shows an "unknown publisher" warning, and Smart App Control (Windows 11) blocks the installer and the app.

## License

MIT


## Neu in 2.0

- **Standardbrowser**: Einstellungen > Standardbrowser. Windows trägt Wisp ein, du wählst es dann in den Windows-Einstellungen (Windows erlaubt kein stilles Umstellen). Linux: nur mit der .deb.
- **Lesezeichen-Import**: aus Chrome, Edge, Brave, Vivaldi oder per HTML-Datei (Firefox: Lesezeichen > Exportieren). Bibliothek > Lesezeichen.
- **KI-Aktionen**: Text markieren, Rechtsklick, "erklären" oder "übersetzen". Seite zusammenfassen: Rechtsklick auf die Seite oder Strg+Umschalt+Y. Der Text landet im Eingabefeld der KI. Gesendet wird nichts, bis du Enter drückst.
- **Android (Vorschau)**: `android/`, eine eigene App (Kotlin, WebView): Tabs, Adblock, KI-Panel (Claude, Gemini), Lesezeichen. Google-Anmeldung kann in einer WebView blockiert sein.

## Neu in 2.1 bis 2.5

- **2.1** Beim ersten Start fragt Wisp, ob Favoriten aus Chrome, Edge, Brave oder Vivaldi importiert werden sollen. Logins: Passwort-Export (CSV) in Bibliothek > Logins importieren. Sie werden mit dem Systemschlüssel (`safeStorage`) verschlüsselt gespeichert. Ausfüllen: Rechtsklick ins Feld > "Anmelden als ...". Cookies und Passwörter direkt aus anderen Browsern zu lesen ist bewusst nicht eingebaut.
- **2.2** Lesezeichen-Leiste (Strg+Shift+B), Zoom pro Webseite wird gemerkt, Drucken (Strg+P).
- **2.3** Tabs anheften (Rechtsklick auf den Tab).
- **2.4** Datenschutz: "Browserdaten jetzt löschen" und optional "Beim Start löschen".
- **2.5** Neue-Tab-Seite mit Kacheln aus den Lesezeichen.
- **2.6** Neues Aussehen: einheitliche Symbole, leuchtender Fokus, aktiver Tab mit Akzentlinie, runde Adressleiste, neue Neue-Tab-Seite, vier neue Designs (Aurora, Nord, Sonnenuntergang, Mokka).
- **2.7** Android bekommt fast alles vom Desktop: Einstellungen (17 Suchmaschinen, Designs, Textgröße), Lesezeichen und Verlauf mit HTML-Import, Neue-Tab-Seite mit Kacheln, Tabs wiederherstellen, Suche auf der Seite, Desktop-Ansicht, Teilen, Proxy, VPN-Anzeige, Standardbrowser, Update-Hinweis, KI: markierten Text erklären lassen (Textmenü, "Wisp: Mit KI erklären") und Seite zusammenfassen. Logins füllt das Android-Autofill (Google Passwörter, Bitwarden).
