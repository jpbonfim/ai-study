import type { SubjectView } from '@ai-study/server/api-types';
import { NetworkError } from '../api/transport';
import type { CopyRef, DownloadProgress, OfflineLibrary } from './offline-library';

export type DownloadStatus = { state: 'downloading'; progress: DownloadProgress } | { state: 'error'; message: string };

/** Status per subject of the signed-in profile (`<owner>/<slug>`); subjects without a status are idle. */
export type DownloadStatuses = Readonly<Record<string, DownloadStatus>>;

export const offlineKey = (subject: Pick<SubjectView, 'ownerUserId' | 'slug'>) =>
  `${subject.ownerUserId}/${subject.slug}`;

/**
 * Downloads and removals started from the interface, with an observable status per subject
 * (for `useSyncExternalStore`). `onLibraryChange` runs after the device copies change, so cached
 * queries (library listing, notebooks) can be refreshed.
 */
export class OfflineDownloads {
  private statuses: DownloadStatuses = {};
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly library: OfflineLibrary,
    private readonly onLibraryChange: () => void,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): DownloadStatuses => this.statuses;

  /** Downloads or updates a subject; a second call while it runs is ignored. */
  async download(subject: SubjectView): Promise<void> {
    const key = offlineKey(subject);
    if (this.statuses[key]?.state === 'downloading') return;
    this.setStatus(key, { state: 'downloading', progress: { done: 0, total: 0 } });
    try {
      await this.library.download(subject, (progress) => this.setStatus(key, { state: 'downloading', progress }));
      this.setStatus(key, null);
    } catch (err) {
      this.setStatus(key, { state: 'error', message: errorMessage(err) });
    } finally {
      this.onLibraryChange();
    }
  }

  /**
   * Downloads several subjects one at a time, sparing the server and the device's memory. A
   * failure is recorded in that subject's status and the others still download.
   */
  async downloadAll(subjects: readonly SubjectView[]): Promise<void> {
    for (const subject of subjects) await this.download(subject);
  }

  /** Removes a copy of any profile from the device. */
  async remove(copy: CopyRef): Promise<void> {
    await this.library.remove(copy);
    this.setStatus(offlineKey(copy), null);
    this.onLibraryChange();
  }

  /** Brings every complete copy last updated before `maxAgeMs` up to date, one at a time. */
  async refreshStale(maxAgeMs: number, now = Date.now()): Promise<void> {
    for (const entry of await this.library.list()) {
      const syncedAt = entry.syncedAt ? Date.parse(entry.syncedAt) : 0;
      if (syncedAt && now - syncedAt > maxAgeMs) await this.download(entry.subject);
    }
  }

  private setStatus(key: string, status: DownloadStatus | null): void {
    const { [key]: _previous, ...rest } = this.statuses;
    this.statuses = status ? { ...rest, [key]: status } : rest;
    for (const listener of this.listeners) listener();
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof NetworkError) {
    return 'Sem conexão com o servidor. Tente novamente quando estiver online.';
  }
  return err instanceof Error ? err.message : String(err);
}
