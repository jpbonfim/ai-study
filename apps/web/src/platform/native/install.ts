import { api } from '../../api/client';
import { configureApiTransport } from '../../api/transport';
import { setAuthClient } from '../../app/auth';
import { queryClient } from '../../app/query-client';
import { remoteContentSource, setContentSource } from '../../content/content-source';
import { observeDeferredMedia } from '../../content/deferred-media';
import { createOfflineFirstSource } from '../../offline/offline-content-source';
import { OfflineDownloads } from '../../offline/offline-downloads';
import { OfflineLibrary, type OfflineProfile, profileKey } from '../../offline/offline-library';
import { setOfflineServices } from '../../offline/offline-services';
import { SubjectUploader } from '../../offline/subject-upload';
import { capacitorOfflineStorage } from './capacitor-offline-storage';
import { DeviceAccounts } from './device-accounts';
import { fetchSubjectFile, RemoteMediaLoader } from './remote-media';
import { installSystemUi } from './system-ui';
import { createTokenAuthClient } from './token-auth';

/** Downloaded subjects older than this are updated in the background when the app opens online. */
const OFFLINE_REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;

/**
 * Replaces the website's platform services with the Android app's: sign-in to a self-hosted
 * server chosen by the user (token kept on the device), offline copies of subjects read before
 * the server, uploads of copies to the signed-in account, figures loaded with the token, system
 * bars and back button. Runs before the first render.
 */
export async function installNativePlatform(): Promise<void> {
  const accounts = await DeviceAccounts.load();
  configureApiTransport({
    baseUrl: () => accounts.active?.server ?? '',
    credentials: 'omit',
    authorize: (headers) => {
      const token = accounts.active?.token;
      if (token) headers.set('Authorization', `Bearer ${token}`);
    },
  });
  setAuthClient(createTokenAuthClient(accounts));

  const currentProfile = (): OfflineProfile | null => {
    const active = accounts.active;
    if (!active?.session) return null;
    const { id, username, displayName } = active.session.user;
    return { key: profileKey(active.server, id), server: active.server, userId: id, username, displayName };
  };
  const library = new OfflineLibrary(
    capacitorOfflineStorage,
    {
      notebook: (slug, ownerId) => api.notebook(slug, ownerId),
      chapter: api.chapter,
      question: api.question,
      fileIndex: api.subjectFiles,
      file: fetchSubjectFile,
    },
    currentProfile,
  );
  const downloads = new OfflineDownloads(library, () => {
    void queryClient.invalidateQueries({ queryKey: ['offline-library'] });
    void queryClient.invalidateQueries({ queryKey: ['notebook'] });
  });
  const uploader = new SubjectUploader(library, { status: api.syncStatus, push: api.syncPush });
  setOfflineServices({ library, downloads, uploader, currentProfile });

  const remoteMedia = new RemoteMediaLoader();
  setContentSource(
    createOfflineFirstSource({
      remote: remoteContentSource,
      library,
      remoteMedia: (ref) => remoteMedia.load(ref),
      currentUserId: () => currentProfile()?.userId ?? null,
    }),
  );
  observeDeferredMedia();

  // Queries must run without network too: the content source answers from the device.
  const defaults = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, networkMode: 'always' } });

  installSystemUi();

  if (navigator.onLine && accounts.active) {
    void downloads.refreshStale(OFFLINE_REFRESH_AFTER_MS).catch(() => undefined);
  }
}
