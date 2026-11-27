import type { Notebook, SubjectFileIndex, SubjectView } from '@ai-study/server/api-types';
import { ApiError, type ChapterDocument, type MediaRef, type QuestionDocument } from '../src/api/client';
import {
  type OfflineProfile,
  type OfflineRemote,
  type OfflineStorage,
  profileKey,
} from '../src/offline/offline-library';

/** Test doubles of the offline copies: device storage in memory and a fake server. */

/** OfflineStorage in memory, for tests. */
export class MemoryStorage implements OfflineStorage {
  readonly files = new Map<string, string | Blob>();

  async readText(path: string) {
    const value = this.files.get(path);
    return typeof value === 'string' ? value : null;
  }
  async readBinary(path: string) {
    const value = this.files.get(path);
    if (value === undefined) return null;
    return typeof value === 'string' ? new Blob([value]) : value;
  }
  async writeText(path: string, text: string) {
    this.files.set(path, text);
  }
  async writeBinary(path: string, data: Blob) {
    this.files.set(path, data);
  }
  async fileUrl(path: string) {
    return this.files.has(path) ? `file://${path}` : null;
  }
  async remove(path: string) {
    for (const key of [...this.files.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.files.delete(key);
    }
  }
  paths(prefix: string) {
    return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

export const subject = (ownerUserId: number, slug: string): SubjectView =>
  ({ ownerUserId, slug, name: slug.toUpperCase(), code: 'X1', isShared: ownerUserId !== 1 }) as SubjectView;

export const profile = (server: string, userId: number): OfflineProfile => ({
  key: profileKey(server, userId),
  server,
  userId,
  username: `user${userId}`,
  displayName: `User ${userId}`,
});

/** In-memory server: documents and archive files with versions, counting what is fetched. */
export class FakeServer implements OfflineRemote {
  chapters: Record<string, string> = { 'cap-1': 'v1', 'cap-2': 'v1' };
  questions: Record<string, string> = { q1: 'v1' };
  archive: Record<string, string> = {
    'materia.json': 'v1',
    'resumos/cap-1.mdx': 'v1',
    'questoes/q1.mdx': 'v1',
    'questoes/fig.png': 'v1',
  };
  fetched: string[] = [];
  failOn: string | null = null;
  gone = false;

  async notebook(slug: string, ownerId: number): Promise<Notebook> {
    if (this.gone) throw new ApiError(403, 'Acesso negado');
    return {
      subject: subject(ownerId, slug),
      primaryOwnerId: ownerId,
      isOwnSubject: ownerId === 1,
      chapters: Object.entries(this.chapters).map(([id, version]) => ({ id, version })),
      questions: Object.entries(this.questions).map(([id, version]) => ({ id, version })),
      otherSources: [{ ownerUserId: 9 }],
    } as unknown as Notebook;
  }
  async fileIndex(): Promise<SubjectFileIndex> {
    return {
      searchFolders: ['', 'questoes', 'resumos'],
      files: Object.entries(this.archive).map(([path, version]) => ({ path, version, size: 3 })),
    };
  }
  private track(name: string) {
    if (this.failOn === name) throw new TypeError('network down');
    this.fetched.push(name);
  }
  async chapter(_owner: number, _slug: string, id: string) {
    this.track(`chapter:${id}`);
    return { meta: { id, version: this.chapters[id] }, body: `# ${id}`, sha: 'x' } as unknown as ChapterDocument;
  }
  async question(_owner: number, _slug: string, id: string) {
    this.track(`question:${id}`);
    return { meta: { id, version: this.questions[id] }, body: 'Q', sha: 'x' } as unknown as QuestionDocument;
  }
  async file(ref: MediaRef) {
    this.track(`file:${ref.path}`);
    return new Blob([`${ref.path}@${this.archive[ref.path]}`]);
  }
}
