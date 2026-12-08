import { t } from '../i18n';
// 淺色 / 深色切換；預設跟隨系統，選擇會記在 localStorage
import { useEffect, useState } from 'react';
import { IconMoon, IconSun } from './Icons';

type Theme = 'light' | 'dark' | 'system';

// 網址上明確寫了 ?theme= 就以網址為準（分享連結時看到的一致），否則用上次的選擇。
// 不合法的值由 lib/urlParams 的 paramNotices 顯示提示。
function read(): Theme {
  const q = new URLSearchParams(window.location.search).get('theme');
  if (q === 'light' || q === 'dark' || q === 'system') return q;
  try {
    const v = localStorage.getItem('p2s-theme');
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* 私密視窗可能不能用 storage */
  }
  return 'system';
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

  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <button
      className="btn icon"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={isDark ? t('Switch to light theme') : t('Switch to dark theme')}
    >
      {isDark ? <IconSun /> : <IconMoon />}
    </button>
  );
}
