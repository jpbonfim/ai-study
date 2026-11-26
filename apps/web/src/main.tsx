import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { preloadForLocation } from './app/route-preload';
import { consumeCacheBustParams } from './lib/study-cache';
import './styles/fonts.css';
import './styles/global.css';
import './styles/app.css';

if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';

async function start(): Promise<void> {
  // The Android app swaps in its own platform services (auth, content source) before anything loads.
  // Same test as `isNativeApp`, written inline: only a literal condition lets the bundler drop the
  // native chunk (and Capacitor) from the website build.
  if (import.meta.env.MODE === 'native') await (await import('./platform/native/install')).installNativePlatform();

  preloadForLocation(window.location.pathname, window.location.search);
  await consumeCacheBustParams().catch(() => undefined);

  const root = document.getElementById('root');
  if (root) {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  }
}

void start();
