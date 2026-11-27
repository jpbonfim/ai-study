import { api } from '../../api/client';
import { configureApiTransport } from '../../api/transport';
import { setAuthClient } from '../../app/auth';
import { queryClient } from '../../app/query-client';
import { remoteContentSource, setContentSource } from '../../content/content-source';
import { observeDeferredMedia } from '../../content/deferred-media';
import { createOfflineFirstSource } from '../../offline/offline-content-source';
import { OfflineDownloads } from '../../offline/offline-downloads';
import { OfflineLibrary } from '../../offline/offline-library';
import { setOfflineServices } from '../../offline/offline-services';
import { capacitorOfflineStorage } from './capacitor-offline-storage';
import { DeviceCredentials } from './device-credentials';
import { fetchMedia, RemoteMediaLoader } from './remote-media';
import { installSystemUi } from './system-ui';
import { createTokenAuthClient } from './token-auth';

/** Downloaded subjects older than this are updated in the background when the app opens online. */
const OFFLINE_REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;

/** Server the app talks to, fixed at build time (`VITE_API_BASE_URL`, see apps/mobile/README.md). */
function apiBaseUrl(): string {
  const url = import.meta.env.VITE_API_BASE_URL;
  if (!url) throw new Error('VITE_API_BASE_URL não definido no build do app.');
  return url;
}

/**
 * Replaces the website's platform services with the Android app's: token authentication against
 * the configured server, offline copies of subjects read before the server, figures loaded with
 * the token, system bars and back button. Runs before the first render.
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

  const currentUserId = () => credentials.lastSession?.user.id ?? null;
  const library = new OfflineLibrary(
    capacitorOfflineStorage,
    {
      notebook: (slug, ownerId) => api.notebook(slug, ownerId),
      chapter: api.chapter,
      question: api.question,
      mediaIndex: api.subjectMedia,
      media: fetchMedia,
    },
    currentUserId,
  );
  const downloads = new OfflineDownloads(library, () => {
    void queryClient.invalidateQueries({ queryKey: ['offline-library'] });
    void queryClient.invalidateQueries({ queryKey: ['notebook'] });
  });
  setOfflineServices({ library, downloads });

  const remoteMedia = new RemoteMediaLoader();
  setContentSource(
    createOfflineFirstSource({
      remote: remoteContentSource,
      library,
      remoteMedia: (ref) => remoteMedia.load(ref),
      currentUserId,
    }),
  );
  observeDeferredMedia();

  // Queries must run without network too: the content source answers from the device.
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, networkMode: 'always' } });

  installSystemUi();

  if (navigator.onLine && credentials.token) {
    void downloads.refreshStale(OFFLINE_REFRESH_AFTER_MS).catch(() => undefined);
  }
}
