// 淺色 / 深色切換；預設跟隨系統，選擇會記在 localStorage
import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark' | 'system';

function read(): Theme {
  try {
    const v = localStorage.getItem('p2s-theme');
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* 私密視窗可能不能用 storage */
  }
  const q = new URLSearchParams(window.location.search).get('theme');
  return q === 'light' || q === 'dark' ? q : 'system';
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(read);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    try {
      if (theme === 'system') localStorage.removeItem('p2s-theme');
      else localStorage.setItem('p2s-theme', theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  const isDark =
    theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <button className="theme-toggle" onClick={() => setTheme(isDark ? 'light' : 'dark')} aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>
      {isDark ? (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <circle cx="10" cy="10" r="4" fill="currentColor" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line key={a} x1="10" y1="1.5" x2="10" y2="4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" transform={`rotate(${a} 10 10)`} />
          ))}
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
          <path d="M14.5 13.5A6.5 6.5 0 0 1 7 3.2a6.5 6.5 0 1 0 7.5 10.3z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}
