import './themes.css';

/** Design directions to compare locally. */
export const THEMES = [
  { id: 'midnight', name: 'Midnight', swatch: ['#0b1220', '#e0343c'] },
  { id: 'candy', name: 'Candy Cane', swatch: ['#fff7f2', '#e0243a'] },
  { id: 'cabin', name: 'Cosy Cabin', swatch: ['#2a1a12', '#eaa64a'] },
  { id: 'paper', name: 'Greeting Card', swatch: ['#f3ebda', '#1f5c3f'] },
  { id: 'neon', name: 'Arcade', swatch: ['#13092a', '#ff2e88'] },
  { id: 'frost', name: 'Frost', swatch: ['#f0f5fa', '#2a6fdb'] },
] as const;

const KEY = 'santacaps-theme';

export function applyTheme(id: string) {
  const theme = THEMES.find(t => t.id === id) ?? THEMES[0];
  if (theme.id === 'midnight') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.swatch[0]);
  dispatchEvent(new Event('themechange'));
  return theme.id;
}

/** Applies ?theme= or the last pick; shows the picker in dev unless ?preview. */
export function initThemes() {
  const params = new URLSearchParams(location.search);
  const current = applyTheme(params.get('theme') ?? localStorage.getItem(KEY) ?? 'midnight');
  if (!import.meta.env.DEV || params.has('preview')) return;

  const bar = document.createElement('div');
  bar.className = 'theme-picker';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Design direction');
  for (const t of THEMES) {
    const b = document.createElement('button');
    b.innerHTML = `<i style="background:linear-gradient(135deg,${t.swatch[0]} 50%,${t.swatch[1]} 50%)"></i>${t.name}`;
    b.setAttribute('aria-pressed', String(t.id === current));
    b.onclick = () => {
      localStorage.setItem(KEY, applyTheme(t.id));
      bar.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    };
    bar.append(b);
  }
  document.body.append(bar);
}
