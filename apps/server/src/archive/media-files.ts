import fs from 'node:fs';
import path from 'node:path';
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

/** Media a document can show inline (what offline copies of a subject need). */
const FIGURE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);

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

export interface MediaFileEntry {
  /** POSIX path relative to the subject directory (loadable as the media path). */
  path: string;
  /** Changes whenever the file changes (modification time and size). */
  version: string;
  size: number;
}

/** Every figure file of a subject, so a client can copy them for offline reading. */
export interface SubjectMediaIndex {
  /** Order in which a document's media path is looked up (see `MEDIA_SEARCH_FOLDERS`). */
  searchFolders: string[];
  files: MediaFileEntry[];
}

export function indexSubjectMedia(subjectDir: string): SubjectMediaIndex {
  const files: MediaFileEntry[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && FIGURE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const stat = fs.statSync(full);
        files.push({
          path: path.relative(subjectDir, full).split(path.sep).join('/'),
          version: `${Math.floor(stat.mtimeMs)}-${stat.size}`,
          size: stat.size,
        });
      }
    }
  };
  walk(subjectDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { searchFolders: [...MEDIA_SEARCH_FOLDERS], files };
}
