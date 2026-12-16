import { BaseWindow, Menu, MenuItemConstructorOptions, WebContents } from 'electron';
import { isWebUrl } from './url';

export interface MenuCtx {
  win: () => BaseWindow;
  openTab: (url: string) => void;
  searchUrl: () => string;
  bookmark?: (url: string, title: string) => void;
  logins?: { forUrl: (url: string) => { id: string; username: string }[]; fill: (wc: WebContents, id: string) => void };
  ai?: { name: () => string; ask: (kind: 'explain' | 'translate' | 'summarize', text?: string) => void };
}

/** Rechtsklick-Menü für Webinhalte (Tabs und KI-Seitenleiste). */
export function attachContextMenu(wc: WebContents, ctx: MenuCtx): void {
  wc.on('context-menu', (_e, p) => {
    const t: MenuItemConstructorOptions[] = [];
    const sep = () => t.length && t[t.length - 1].type !== 'separator' && t.push({ type: 'separator' });

    if (p.misspelledWord && p.dictionarySuggestions.length) {
      for (const s of p.dictionarySuggestions.slice(0, 4)) t.push({ label: s, click: () => wc.replaceMisspelling(s) });
      sep();
    }
    if (p.linkURL && isWebUrl(p.linkURL)) {
      t.push({ label: 'Link in neuem Tab öffnen', click: () => ctx.openTab(p.linkURL) });
      t.push({ label: 'Linkadresse kopieren', click: () => require('electron').clipboard.writeText(p.linkURL) });
      sep();
    }
    if (p.mediaType === 'image' && p.srcURL && isWebUrl(p.srcURL)) {
      t.push({ label: 'Bild in neuem Tab öffnen', click: () => ctx.openTab(p.srcURL) });
      t.push({ label: 'Bildadresse kopieren', click: () => require('electron').clipboard.writeText(p.srcURL) });
      t.push({ label: 'Bild speichern unter…', click: () => wc.downloadURL(p.srcURL) });
      sep();
    }
    if (p.isEditable && ctx.logins) {
      const found = ctx.logins.forUrl(wc.getURL());
      for (const l of found.slice(0, 5)) t.push({ label: `Anmelden als ${l.username || '(ohne Name)'}`, click: () => ctx.logins!.fill(wc, l.id) });
      if (found.length) t.push({ type: 'separator' });
    }
    if (p.isEditable) {
      t.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
    } else if (p.selectionText) {
      t.push({ role: 'copy' });
      const q = p.selectionText.trim().slice(0, 60);
      if (ctx.ai) {
        const ai = ctx.ai;
        t.push({ label: `Mit ${ai.name()} erklären`, click: () => ai.ask('explain', p.selectionText) });
        t.push({ label: `Mit ${ai.name()} übersetzen`, click: () => ai.ask('translate', p.selectionText) });
      }
      if (q) t.push({ label: `Suchen nach „${q}“`, click: () => ctx.openTab(ctx.searchUrl().replace('%s', encodeURIComponent(p.selectionText))) });
    }
    if (!p.isEditable && !p.selectionText && !p.linkURL) {
      sep();
      t.push({ label: 'Zurück', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
      t.push({ label: 'Vor', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() });
      t.push({ label: 'Neu laden', click: () => wc.reload() });
      t.push({ label: 'Drucken…', accelerator: 'Ctrl+P', click: () => wc.print() });
      if (ctx.ai && isWebUrl(wc.getURL())) {
        const ai = ctx.ai;
        t.push({ type: 'separator' }, { label: `Seite mit ${ai.name()} zusammenfassen`, accelerator: 'Ctrl+Shift+Y', click: () => ai.ask('summarize') });
      }
      if (ctx.bookmark && isWebUrl(wc.getURL())) {
        t.push({ type: 'separator' }, { label: 'Lesezeichen hinzufügen/entfernen', click: () => ctx.bookmark!(wc.getURL(), wc.getTitle()) });
      }
    }
    sep();
    t.push({ label: 'Element untersuchen', click: () => wc.inspectElement(p.x, p.y) });
    Menu.buildFromTemplate(t).popup({ window: ctx.win() });
  });
}
