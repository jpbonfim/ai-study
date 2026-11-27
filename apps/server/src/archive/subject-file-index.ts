import fs from 'node:fs';
import path from 'node:path';
import { ARCHIVE_EXTENSIONS } from './archive-store';
import { MEDIA_SEARCH_FOLDERS } from './media-files';

export interface SubjectFileEntry {
  /** POSIX path relative to the subject directory; loadable through `/api/media` as the media path. */
  path: string;
  /** Changes whenever the file changes (modification time and size). */
  version: string;
  size: number;
}

/**
 * Every archive file of a subject (documents, `materia.json`, figures), so a client can keep an
 * exact copy: to read it offline and to send it back to an archive with the sync protocol.
 */
export interface SubjectFileIndex {
  /** Order in which a document's media path is looked up (see `MEDIA_SEARCH_FOLDERS`). */
  searchFolders: string[];
  files: SubjectFileEntry[];
}

export function indexSubjectFiles(subjectDir: string): SubjectFileIndex {
  const files: SubjectFileEntry[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name.startsWith('_temp')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && ARCHIVE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        const stat = fs.statSync(full);
        files.push({
          path: path.relative(subjectDir, full).split(path.sep).join('/'),
          version: `${Math.floor(stat.mtimeMs)}-${stat.size}`,
          size: stat.size,
        });
      }
    }
  };
  if (fs.existsSync(subjectDir)) walk(subjectDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { searchFolders: [...MEDIA_SEARCH_FOLDERS], files };
}
