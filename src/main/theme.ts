export interface Theme {
  label: string;
  vars: Record<string, string>;
}

const base = (bg: string, bar: string, tab: string, tabActive: string, fg: string, dim: string, accent: string, hover: string, onAccent: string): Theme['vars'] => ({
  bg, bar, tab, 'tab-active': tabActive, fg, dim, accent, hover, 'on-accent': onAccent,
});

export const THEMES: Record<string, Theme> = {
  dark: { label: 'Dunkel', vars: base('#14161a', '#1b1e24', '#23272f', '#2f343e', '#e6e8eb', '#8b93a0', '#6ea8fe', '#3d434f', '#0b1220') },
  midnight: { label: 'Mitternacht', vars: base('#080a12', '#0e111c', '#151a2a', '#1e2540', '#dfe6ff', '#7d89b0', '#8b7cff', '#2b3358', '#0b0820') },
  forest: { label: 'Wald', vars: base('#111713', '#171f19', '#1f2a22', '#2a3a2f', '#e3ede5', '#8aa08f', '#5fd38a', '#38503f', '#07140b') },
  rose: { label: 'Rosé', vars: base('#1a1316', '#221a1e', '#2c2126', '#3a2b32', '#f1e6ea', '#a38e96', '#ff7fa8', '#4d3a43', '#200812') },
  amber: { label: 'Bernstein', vars: base('#17140e', '#1e1a11', '#292317', '#382f1d', '#efe8d6', '#a39877', '#ffb347', '#4d4228', '#1a1004') },
  light: { label: 'Hell', vars: base('#e9ebef', '#f5f6f8', '#dde0e6', '#ffffff', '#1c1f24', '#5d6572', '#2563eb', '#cfd4dc', '#ffffff') },
};

export function themeCss(themeName: string, accent: string, customCss: string): string {
  const t = (THEMES[themeName] ?? THEMES.dark).vars;
  const vars = { ...t, ...(accent ? { accent } : {}) };
  const decl = Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(';');
  return `:root{${decl}}\n${customCss}`;
}
