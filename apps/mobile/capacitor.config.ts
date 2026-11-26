import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android app: the web app built with `--mode native` (apps/web/dist-native), served by
 * Capacitor from https://localhost (the origin the server's CORS_ALLOWED_ORIGINS allows).
 *
 * CAP_ALLOW_CLEARTEXT=true (at `cap sync` time) lets a development build reach an `http://` API,
 * such as `npm run dev` on the computer; release builds must talk to the HTTPS server.
 */
const allowCleartext = process.env.CAP_ALLOW_CLEARTEXT === 'true';

const config: CapacitorConfig = {
  appId: 'com.aistudy.caderno',
  appName: 'Caderno de Estudos',
  webDir: '../web/dist-native',
  server: {
    androidScheme: 'https',
    cleartext: allowCleartext,
  },
  android: {
    allowMixedContent: allowCleartext,
  },
  plugins: {
    SystemBars: {
      // Correct --safe-area-inset-* values on every WebView version (see platform/native/native.css).
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
