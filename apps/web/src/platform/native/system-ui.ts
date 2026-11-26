import { App } from '@capacitor/app';
import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { consumeBackAction } from '../../lib/back-handlers';
import './native.css';

/** Edge-to-edge layout: the page is drawn behind the system bars (see native.css). */
function enableEdgeToEdge(): void {
  document.documentElement.classList.add('native-app');
  const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (viewport && !viewport.content.includes('viewport-fit')) viewport.content += ', viewport-fit=cover';
}

/** Light or dark system bar icons, following the theme (`dark` class on `<html>`). */
function syncSystemBarsWithTheme(): void {
  const apply = () => {
    const dark = document.documentElement.classList.contains('dark');
    // Style.Dark = light icons, for dark backgrounds.
    // Not implemented when the native bundle runs in a desktop browser (development).
    SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
  };
  apply();
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

/** Back button / gesture: close what is open over the page, then go back, then leave the app. */
function handleBackButton(): void {
  void App.addListener('backButton', ({ canGoBack }) => {
    if (consumeBackAction()) return;
    if (canGoBack) window.history.back();
    else void App.exitApp();
  });
}

export function installSystemUi(): void {
  enableEdgeToEdge();
  syncSystemBarsWithTheme();
  handleBackButton();
}
