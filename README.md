# Wisp

**A light, fast, customizable desktop browser with your AI assistants built in.**

Wisp is a small Chromium-based browser for Windows. It does the basics well (tabs, address bar, search), blocks ads out of the box, keeps memory use low, and has a side panel where Claude, Gemini, or any AI site you choose stays one click away, without opening yet another tab or window.

## Why Wisp?

- **Your AI next to every page.** Press `Ctrl+B` and Claude or Gemini opens in a sidebar. You stay logged in between sessions. Ask about the page you're reading without switching context.
- **Easy on RAM.** Tabs you haven't touched for a while are put to sleep and reloaded when you click them. The AI sidebar only loads when you first open it and can be unloaded again with one click. A live RAM readout shows what the browser is using.
- **No ads, by default.** Ads and trackers are blocked at the network level (EasyList, EasyPrivacy and uBlock filter lists), before they load. A shield in the toolbar shows how many requests were blocked on the current page and toggles blocking on or off.
- **Make it yours.** Themes, accent color, your own CSS, 17 built-in search engines or any search URL, a custom homepage, and a sidebar you can place left or right. Everything lives in one settings page (`Ctrl+,`).
- **Small and hackable.** Plain TypeScript, no UI framework, about a dozen source files.

## Install

Download from the [Releases page](https://github.com/Tillso0405/wisp/releases):

| File | What it is |
|---|---|
| `Wisp-x.y.z-setup.msi` | Installer. Adds Start Menu and desktop shortcuts, installs for your user (no admin needed). |
| `Wisp-x.y.z-portable.exe` | Single file, no install. Double-click to run. |

> The files are not code-signed yet, so Windows SmartScreen shows an "unknown publisher" warning. Click **More info**, then **Run anyway**.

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
| Ctrl+L, F6 | Focus address bar |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PgDn/PgUp | Switch tabs |
| Ctrl+1..8 / Ctrl+9 | Tab 1-8 / last tab |
| Alt+Left / Alt+Right | Back / forward |
| Ctrl+R, F5, Ctrl+Shift+R | Reload / hard reload |
| Ctrl+B | Toggle AI sidebar |
| Ctrl+Shift+C / Ctrl+Shift+G | Open first / second AI site |
| Ctrl+Shift+S | Unload the AI sidebar from RAM |
| Ctrl+Shift+A | Adblock on/off |
| Ctrl+, | Settings |
| Ctrl+ + / - / 0 | Zoom |
| F12 | DevTools |

## Build from source

Needs Node.js 20+.

```
npm install
npm start        # build and run
npm run dist     # portable .exe and .msi in release/
```

Code layout: `src/main` (window, tabs, sidebar, adblock, settings), `src/preload` (secure bridges, `contextIsolation` on), `src/renderer` (browser UI and settings page).

## Good to know

- **Not a hardened browser.** Wisp is built on Electron, so security fixes arrive when it is rebuilt with a newer Electron. It's a hobby project: fine for everyday browsing and AI chats, but don't rely on it for sensitive things like banking.
- **Sign-in:** AI sites keep their login in a separate session. Google sign-in can still be refused sometimes, because Electron isn't identical to desktop Chrome.
- **Your data stays local.** Settings and logins are stored in `%APPDATA%\Wisp`. Wisp has no accounts and no telemetry of its own.
- Windows only for now (the code is cross-platform, builds for other systems are untested).

## License

MIT
