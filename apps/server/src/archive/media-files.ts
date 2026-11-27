import fs from 'node:fs';
import { resolveInside } from './archive-store';

export const MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};

/**
 * Folders, relative to the subject directory, searched in order for a media path: figures live
 * next to the documents that use them and documents reference them as `./name`.
 */
export const MEDIA_SEARCH_FOLDERS = ['', 'questoes', 'resumos', 'resumos/materia'];

/**
 * The file a media path refers to inside a subject, or null when none exists.
 * Throws `InvalidPathError` for paths escaping the subject directory.
 */
export function findMediaFile(subjectDir: string, relPath: string): string | null {
  for (const folder of MEDIA_SEARCH_FOLDERS) {
    const candidate = resolveInside(subjectDir, folder ? `${folder}/${relPath}` : relPath);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}
