# Wisp

A lean, customizable desktop browser built on Electron (Chromium), Node.js and TypeScript.

- **Multi-tab browsing** with a dark, framework-free UI (`WebContentsView`, plain HTML/CSS/TS)
- **AI sidebar** (Claude and Gemini by default, any sites you add), lazy-loaded, persistent login, `Ctrl+B`
- **Built-in adblocker** (EasyList, EasyPrivacy, uBlock lists via `@ghostery/adblocker-electron`) with a per-page counter
- **Low RAM**: idle tab hibernation, AI sidebar sleep, RAM-saving Chromium flags, optional RAM readout
- **Customizable**: themes, accent color, custom CSS, 17 search engines or your own URL, homepage, sidebar side and width (`Ctrl+,`)

## Run / build

```
npm install
npm start          # build + run
npm run dist       # portable .exe and .msi in release/
```

## Shortcuts

| Key | Action |
|---|---|
| Ctrl+T / Ctrl+W | New / close tab |
| Ctrl+L, F6 | Focus address bar |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PgDn/PgUp | Switch tabs |
| Ctrl+1..8 / Ctrl+9 | Tab 1-8 / last tab |
| Alt+Left / Alt+Right | Back / forward |
| Ctrl+R, F5, Ctrl+Shift+R | Reload / hard reload |
| Ctrl+B | Toggle AI sidebar |
| Ctrl+Shift+C / Ctrl+Shift+G | First / second AI site |
| Ctrl+Shift+S | Sleep AI sidebar (free RAM) |
| Ctrl+Shift+A | Adblock on/off |
| Ctrl+, | Settings |
| Ctrl+ + / - / 0 | Zoom |
| F12 | DevTools |

## Notes

- Installers are **not code-signed**; Windows SmartScreen will warn ("More info" > "Run anyway").
- Security fixes come from the bundled Electron/Chromium version, so rebuild with a current Electron regularly. This is a hobby project, not a hardened browser; don't rely on it for sensitive tasks.
- Google login in the sidebar can still be refused, since Electron's client hints differ from real Chrome.

## License

MIT
