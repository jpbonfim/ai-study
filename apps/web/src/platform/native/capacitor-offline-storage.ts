import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { OfflineStorage } from '../../offline/offline-library';

/** Root of the offline copies inside the app's private data directory (not visible to other apps). */
const ROOT = 'offline';
const directory = Directory.Data;

const fullPath = (path: string) => `${ROOT}/${path}`;

/** Browsers only render an SVG `<img>` from a blob typed as SVG; other archive files are opaque. */
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};
const imageType = (path: string) =>
  IMAGE_TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function exists(path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory });
    return true;
  } catch {
    return false;
  }
}

/**
 * Directories already created in this session. Downloads write many files in parallel, and
 * concurrent recursive creations of folders sharing ancestors race ("directory already exists"),
 * so folders are created one at a time, each once.
 */
const createdDirs = new Map<string, Promise<void>>();
let creationQueue: Promise<unknown> = Promise.resolve();

function ensureParentDir(path: string): Promise<void> {
  const dir = path.slice(0, path.lastIndexOf('/'));
  let created = createdDirs.get(dir);
  if (!created) {
    created = creationQueue.then(async () => {
      if (await exists(dir)) return;
      await Filesystem.mkdir({ path: dir, directory, recursive: true });
    });
    creationQueue = created.catch(() => undefined);
    createdDirs.set(dir, created);
    created.catch(() => createdDirs.delete(dir));
  }
  return created;
}

async function writeFile(path: string, data: string, encoding?: Encoding): Promise<void> {
  const target = fullPath(path);
  await ensureParentDir(target);
  await Filesystem.writeFile({ path: target, directory, data, ...(encoding ? { encoding } : {}) });
}

/** Offline copies stored with @capacitor/filesystem in the app's data directory. */
export const capacitorOfflineStorage: OfflineStorage = {
  async readText(path) {
    try {
      const { data } = await Filesystem.readFile({ path: fullPath(path), directory, encoding: Encoding.UTF8 });
      return typeof data === 'string' ? data : await data.text();
    } catch {
      return null;
    }
  },

  async readBinary(path) {
    try {
      const { data } = await Filesystem.readFile({ path: fullPath(path), directory });
      if (typeof data !== 'string') return data;
      return await (await fetch(`data:${imageType(path)};base64,${data}`)).blob();
    } catch {
      return null;
    }
  },

  async writeText(path, text) {
    await writeFile(path, text, Encoding.UTF8);
  },

  async writeBinary(path, data) {
    await writeFile(path, await blobToBase64(data));
  },

  async fileUrl(path) {
    if (!(await exists(fullPath(path)))) return null;
    if (Capacitor.isNativePlatform()) {
      // Served by the WebView's local server straight from the file (no copy through JavaScript).
      const { uri } = await Filesystem.getUri({ path: fullPath(path), directory });
      return Capacitor.convertFileSrc(uri);
    }
    // Native bundle running in a desktop browser (development): files live in IndexedDB.
    const blob = await capacitorOfflineStorage.readBinary(path);
    if (!blob) return null;
    const type = imageType(path);
    return URL.createObjectURL(blob.type === type ? blob : new Blob([blob], { type }));
  },

  async remove(path) {
    const target = fullPath(path);
    for (const dir of createdDirs.keys()) {
      if (dir === target || dir.startsWith(`${target}/`)) createdDirs.delete(dir);
    }
    try {
      const { type } = await Filesystem.stat({ path: target, directory });
      if (type === 'directory') await Filesystem.rmdir({ path: target, directory, recursive: true });
      else await Filesystem.deleteFile({ path: target, directory });
    } catch {
      // Already gone.
    }
  },
};
