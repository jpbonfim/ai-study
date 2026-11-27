import type { OfflineDownloads } from './offline-downloads';
import type { OfflineLibrary } from './offline-library';

/** Offline copies of subjects: available in the Android app only (null on the website). */
export interface OfflineServices {
  library: OfflineLibrary;
  downloads: OfflineDownloads;
}

let services: OfflineServices | null = null;

export function setOfflineServices(next: OfflineServices): void {
  services = next;
}

export function offlineServices(): OfflineServices | null {
  return services;
}
