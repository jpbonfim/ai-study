import type { OfflineDownloads } from './offline-downloads';
import type { OfflineLibrary, OfflineProfile } from './offline-library';
import type { SubjectUploader } from './subject-upload';

/** Offline copies of subjects: available in the Android app only (null on the website). */
export interface OfflineServices {
  library: OfflineLibrary;
  downloads: OfflineDownloads;
  uploader: SubjectUploader;
  /** Server and user the app is signed in to (null before the session is confirmed). */
  currentProfile(): OfflineProfile | null;
}

let services: OfflineServices | null = null;

export function setOfflineServices(next: OfflineServices): void {
  services = next;
}

export function offlineServices(): OfflineServices | null {
  return services;
}
