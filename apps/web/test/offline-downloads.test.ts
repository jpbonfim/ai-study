import { describe, expect, it } from 'vitest';
import { OfflineDownloads } from '../src/offline/offline-downloads';
import type { DownloadProgress, OfflineLibrary } from '../src/offline/offline-library';
import { subject } from './offline-fixtures';

/** Library whose downloads finish when the test resolves them, recording how many run at once. */
function controlledLibrary(failing: string[] = []) {
  const started: string[] = [];
  let running = 0;
  let maxRunning = 0;
  const library = {
    async download(s: { slug: string }, onProgress?: (p: DownloadProgress) => void) {
      started.push(s.slug);
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      onProgress?.({ done: 0, total: 1 });
      await Promise.resolve();
      running -= 1;
      if (failing.includes(s.slug)) throw new Error(`falhou ${s.slug}`);
    },
  } as unknown as OfflineLibrary;
  return { library, started, maxRunning: () => maxRunning };
}

describe('OfflineDownloads.downloadAll', () => {
  it('downloads every subject, one at a time', async () => {
    const { library, started, maxRunning } = controlledLibrary();
    let changes = 0;
    const downloads = new OfflineDownloads(library, () => {
      changes += 1;
    });

    await downloads.downloadAll([subject(1, 'pds'), subject(1, 'calc'), subject(2, 'redes')]);

    expect(started).toEqual(['pds', 'calc', 'redes']);
    expect(maxRunning()).toBe(1);
    expect(changes).toBe(3);
    expect(downloads.snapshot()).toEqual({});
  });

  it('keeps going after a failure and records it on that subject', async () => {
    const { library, started } = controlledLibrary(['calc']);
    const downloads = new OfflineDownloads(library, () => undefined);

    await downloads.downloadAll([subject(1, 'pds'), subject(1, 'calc'), subject(2, 'redes')]);

    expect(started).toEqual(['pds', 'calc', 'redes']);
    expect(downloads.snapshot()).toEqual({ '1/calc': { state: 'error', message: 'falhou calc' } });
  });
});
