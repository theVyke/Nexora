import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { createAppBrowserRouter } from '@/app/routes/router';
import {
  applyAppearancePreferences,
  isDemoPathname,
  subscribeAppearancePreferences,
} from '@/features/settings/editorPreferences';
import '@/styles/theme.css';

const router = createAppBrowserRouter();

export function App() {
  useEffect(() => {
    const syncAppearance = () => {
      const pathname = router.state.location.pathname;
      applyAppearancePreferences(isDemoPathname(pathname));
    };

    syncAppearance();

    const unsubscribeRouter = router.subscribe(syncAppearance);
    const unsubscribePreferences = subscribeAppearancePreferences(syncAppearance);

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;

    const handleSystemThemeChange = () => syncAppearance();
    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleSystemThemeChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleSystemThemeChange);
      }
    }

    const handleStorage = () => syncAppearance();
    window.addEventListener('storage', handleStorage);

    return () => {
      unsubscribeRouter();
      unsubscribePreferences();
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', handleSystemThemeChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(handleSystemThemeChange);
        }
      }
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return <RouterProvider router={router} />;
}
