import { configureApiTransport } from '../../api/transport';
import { setAuthClient } from '../../app/auth';
import { queryClient } from '../../app/query-client';
import { remoteContentSource, setContentSource } from '../../content/content-source';
import { observeDeferredMedia } from '../../content/deferred-media';
import { DeviceCredentials } from './device-credentials';
import { RemoteMediaLoader } from './remote-media';
import { installSystemUi } from './system-ui';
import { createTokenAuthClient } from './token-auth';

/** Server the app talks to, fixed at build time (`VITE_API_BASE_URL`, see apps/mobile/README.md). */
function apiBaseUrl(): string {
  const url = import.meta.env.VITE_API_BASE_URL;
  if (!url) throw new Error('VITE_API_BASE_URL não definido no build do app.');
  return url;
}

/**
 * Replaces the website's platform services with the Android app's: token authentication against
 * the configured server, figures loaded with the token, system bars and back button.
 * Runs before the first render.
 */
export async function installNativePlatform(): Promise<void> {
  const credentials = await DeviceCredentials.load();
  configureApiTransport({
    baseUrl: apiBaseUrl(),
    credentials: 'omit',
    authorize: (headers) => {
      if (credentials.token) headers.set('Authorization', `Bearer ${credentials.token}`);
    },
  });
  setAuthClient(createTokenAuthClient(credentials));

  const media = new RemoteMediaLoader();
  setContentSource({ ...remoteContentSource, resolvesMedia: true, mediaSource: (ref) => media.load(ref) });
  observeDeferredMedia();

  // Queries must run without network too: the content source answers from the device.
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, networkMode: 'always' } });

  installSystemUi();
}
