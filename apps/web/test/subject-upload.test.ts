import { createHash } from 'node:crypto';
import type { ArchiveManifest } from '@ai-study/server/api-types';
import { strFromU8, unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { OfflineLibrary, type OfflineProfile } from '../src/offline/offline-library';
import { type ArchiveSyncRemote, SubjectUploader } from '../src/offline/subject-upload';
import { FakeServer, MemoryStorage, profile, subject } from './offline-fixtures';

/** The signed-in account's archive, behind the sync protocol (status + push), like the server. */
class FakeArchive implements ArchiveSyncRemote {
  files = new Map<string, string>();
  pushes = 0;

  async status(): Promise<ArchiveManifest> {
    const files: ArchiveManifest['files'] = {};
    for (const [path, content] of this.files) {
      files[path] = { size: content.length, mtime: 0, hash: createHash('sha256').update(content).digest('hex') };
    }
    return { userId: 7, username: 'dest', generatedAt: '', files };
  }

  async push(bundle: Blob | null, deletions: string[]) {
    this.pushes++;
    let updatedCount = 0;
    if (bundle) {
      for (const [path, data] of Object.entries(unzipSync(new Uint8Array(await bundle.arrayBuffer())))) {
        this.files.set(path, strFromU8(data));
        updatedCount++;
      }
    }
    for (const path of deletions) this.files.delete(path);
    return { updatedCount, deletedCount: deletions.length };
  }
}

let current: OfflineProfile;
let library: OfflineLibrary;
let archive: FakeArchive;
let uploader: SubjectUploader;
let source: OfflineProfile;

beforeEach(async () => {
  source = profile('https://origem.example', 1);
  current = source;
  library = new OfflineLibrary(new MemoryStorage(), new FakeServer(), () => current);
  // A copy downloaded by another account, then the app signs in to the destination account.
  await library.download(subject(1, 'pds'));
  current = profile('https://destino.example', 7);
  archive = new FakeArchive();
  uploader = new SubjectUploader(library, archive);
});

const copyRef = () => ({ profile: source, ownerUserId: 1, slug: 'pds' });

describe('SubjectUploader', () => {
  it('creates the subject in the account from a copy of another account', async () => {
    archive.files.set('redes/materia.json', 'outra matéria');

    const plan = await uploader.plan(copyRef());
    expect(plan.replacesExisting).toBe(false);
    expect(plan.changed.map((f) => f.path).sort()).toEqual([
      'pds/materia.json',
      'pds/questoes/fig.png',
      'pds/questoes/q1.mdx',
      'pds/resumos/cap-1.mdx',
    ]);
    expect(plan.deletions).toEqual([]);

    expect(await uploader.execute(plan)).toEqual({ updatedCount: 4, deletedCount: 0 });
    expect(archive.files.get('pds/questoes/q1.mdx')).toBe('questoes/q1.mdx@v1');
    expect(archive.files.get('redes/materia.json')).toBe('outra matéria');
  });

  it('sends only what differs and deletes what the copy does not have', async () => {
    archive.files.set('pds/materia.json', 'materia.json@v1');
    archive.files.set('pds/resumos/cap-1.mdx', 'versão antiga');
    archive.files.set('pds/resumos/extra.mdx', 'só no servidor');

    const plan = await uploader.plan(copyRef());
    expect(plan.replacesExisting).toBe(true);
    expect(plan.unchangedCount).toBe(1);
    expect(plan.changed.map((f) => f.path).sort()).toEqual([
      'pds/questoes/fig.png',
      'pds/questoes/q1.mdx',
      'pds/resumos/cap-1.mdx',
    ]);
    expect(plan.deletions).toEqual(['pds/resumos/extra.mdx']);

    await uploader.execute(plan);
    expect([...archive.files.keys()].sort()).toEqual([
      'pds/materia.json',
      'pds/questoes/fig.png',
      'pds/questoes/q1.mdx',
      'pds/resumos/cap-1.mdx',
    ]);
    expect(archive.files.get('pds/resumos/cap-1.mdx')).toBe('resumos/cap-1.mdx@v1');
  });

  it('sends nothing when the account already matches the copy', async () => {
    await uploader.execute(await uploader.plan(copyRef()));
    archive.pushes = 0;

    const plan = await uploader.plan(copyRef());
    expect(plan.changed).toEqual([]);
    expect(plan.deletions).toEqual([]);
    expect(await uploader.execute(plan)).toEqual({ updatedCount: 0, deletedCount: 0 });
    expect(archive.pushes).toBe(0);
  });

  it('refuses a copy without materia.json', async () => {
    const server = new FakeServer();
    server.archive = { 'resumos/cap-1.mdx': 'v1' };
    current = source;
    const other = new OfflineLibrary(new MemoryStorage(), server, () => current);
    await other.download(subject(1, 'pds'));
    await expect(new SubjectUploader(other, archive).plan(copyRef())).rejects.toThrow('materia.json');
  });
});
