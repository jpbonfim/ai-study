import type { ArchiveManifest } from '@ai-study/server/api-types';
import { zipSync } from 'fflate';
import type { CopyRef, OfflineLibrary } from './offline-library';

/** The sync protocol of the signed-in account (the one `scripts/sync_archive.py` uses). */
export interface ArchiveSyncRemote {
  /** Every file of the account's archive with its SHA-256 (`GET /api/sync/status`). */
  status(): Promise<ArchiveManifest>;
  /** Writes the bundle's files over the archive, then deletes paths (`POST /api/sync/push`). */
  push(bundle: Blob | null, deletions: string[]): Promise<{ updatedCount: number; deletedCount: number }>;
}

/** What sending a copy would change in the account's archive, computed before asking the user. */
export interface UploadPlan {
  copy: CopyRef;
  /** Folder of the subject in the archive (its slug). */
  slug: string;
  /** Files new or different on the server, as archive paths (`<slug>/...`). */
  changed: { path: string; data: Blob }[];
  /** Archive files of the subject that the copy does not have. */
  deletions: string[];
  unchangedCount: number;
  /** The account already has a subject in that folder: it will be replaced by the copy. */
  replacesExisting: boolean;
}

async function sha256Hex(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function zipFiles(files: { path: string; data: Blob }[]): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) entries[file.path] = new Uint8Array(await file.data.arrayBuffer());
  return new Blob([zipSync(entries)], { type: 'application/zip' });
}

/**
 * Sends a subject copied on the device (from any profile) to the signed-in account, like
 * `sync_archive.py --push` does for a local archive: only files whose hash differs are uploaded,
 * and files the copy does not have are deleted, so the subject on the server ends up identical
 * to the copy. Other subjects of the account are never touched.
 */
export class SubjectUploader {
  constructor(
    private readonly library: OfflineLibrary,
    private readonly remote: ArchiveSyncRemote,
  ) {}

  async plan(copy: CopyRef): Promise<UploadPlan> {
    const files = await this.library.readArchiveFiles(copy);
    if (!files.some((f) => f.path === 'materia.json')) {
      throw new Error('A cópia não tem o materia.json da matéria: baixe-a de novo antes de enviar.');
    }
    const manifest = await this.remote.status();
    const prefix = `${copy.slug}/`;

    const changed: UploadPlan['changed'] = [];
    for (const file of files) {
      const path = prefix + file.path;
      if (manifest.files[path]?.hash !== (await sha256Hex(file.data))) changed.push({ path, data: file.data });
    }
    const local = new Set(files.map((f) => prefix + f.path));
    const existing = Object.keys(manifest.files).filter((path) => path.startsWith(prefix));

    return {
      copy,
      slug: copy.slug,
      changed,
      deletions: existing.filter((path) => !local.has(path)),
      unchangedCount: files.length - changed.length,
      replacesExisting: existing.length > 0,
    };
  }

  /** Applies a plan; nothing is sent when the account already matches the copy. */
  async execute(plan: UploadPlan): Promise<{ updatedCount: number; deletedCount: number }> {
    if (plan.changed.length === 0 && plan.deletions.length === 0) return { updatedCount: 0, deletedCount: 0 };
    const bundle = plan.changed.length > 0 ? await zipFiles(plan.changed) : null;
    return this.remote.push(bundle, plan.deletions);
  }
}
