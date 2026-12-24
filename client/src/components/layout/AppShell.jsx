import { Outlet } from 'react-router-dom';
import { AppHeader } from './AppHeader.jsx';
import { OfflineBanner } from './OfflineBanner.jsx';

export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-pitch-400 focus:px-3 focus:py-2 focus:text-ink-950">
        Skip to content
      </a>
      <AppHeader />
      <OfflineBanner />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-3 pt-3 pb-10 sm:px-4 sm:pt-5">
        <Outlet />
      </main>
      <footer className="border-t border-ink-700 py-5 text-center text-xs text-fg-subtle">
        Krikbuzz Live · simulated demo match · AI commentary is generated from ball data only
      </footer>
    </div>
  );
}
