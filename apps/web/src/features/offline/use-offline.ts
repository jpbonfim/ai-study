import type { SubjectView } from '@ai-study/server/api-types';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { type DownloadStatus, type DownloadStatuses, offlineKey } from '../../offline/offline-downloads';
import type { OfflineCopy, OfflineSubjectEntry } from '../../offline/offline-library';
import { type OfflineServices, offlineServices } from '../../offline/offline-services';

const NO_STATUSES: DownloadStatuses = {};
const noop = () => () => undefined;

/** Subjects copied to the device for the signed-in profile (empty on the website). */
export function useOfflineEntries(): OfflineSubjectEntry[] {
  const services = offlineServices();
  return (
    useQuery({
      queryKey: ['offline-library'],
      queryFn: () => services?.library.list() ?? [],
      enabled: services !== null,
    }).data ?? []
  );
}

/** Copies of every profile (server + user) on the device. */
export function useAllCopies(): OfflineCopy[] {
  const services = offlineServices();
  return (
    useQuery({
      queryKey: ['offline-library', 'all'],
      queryFn: () => services?.library.listAll() ?? [],
      enabled: services !== null,
    }).data ?? []
  );
}

/** Download status of every subject (re-renders on progress). */
export function useDownloadStatuses(): DownloadStatuses {
  const downloads = offlineServices()?.downloads;
  return useSyncExternalStore(downloads?.subscribe ?? noop, downloads?.snapshot ?? (() => NO_STATUSES));
}

export interface OfflineSubjectState {
  services: OfflineServices;
  entry: OfflineSubjectEntry | null;
  status: DownloadStatus | null;
}

/** Offline state of one subject; null on the website (no offline copies). */
export function useOfflineSubject(subject: Pick<SubjectView, 'ownerUserId' | 'slug'>): OfflineSubjectState | null {
  const services = offlineServices();
  const entries = useOfflineEntries();
  const statuses = useDownloadStatuses();
  if (!services) return null;
  const key = offlineKey(subject);
  return {
    services,
    entry: entries.find((e) => offlineKey(e) === key) ?? null,
    status: statuses[key] ?? null,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function formatSyncDate(iso: string): string {
  const date = new Date(iso);
  return `${date.toLocaleDateString('pt-BR')} às ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}
