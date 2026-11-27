import type { Notebook, SubjectMediaIndex, SubjectView } from '@ai-study/server/api-types';
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, type ChapterDocument, type MediaRef, type QuestionDocument } from '../src/api/client';
import {
  OfflineLibrary,
  type OfflineRemote,
  type OfflineStorage,
  OfflineSubjectGoneError,
} from '../src/offline/offline-library';

class MemoryStorage implements OfflineStorage {
  readonly files = new Map<string, string | Blob>();

  async readText(path: string) {
    const value = this.files.get(path);
    return typeof value === 'string' ? value : null;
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

const subject = (ownerUserId: number, slug: string): SubjectView =>
  ({ ownerUserId, slug, name: slug.toUpperCase(), code: 'X1', isShared: ownerUserId !== 1 }) as SubjectView;

/** In-memory server: documents and figures with versions, counting what is fetched. */
class FakeServer implements OfflineRemote {
  chapters: Record<string, string> = { 'cap-1': 'v1', 'cap-2': 'v1' };
  questions: Record<string, string> = { q1: 'v1' };
  figures: Record<string, string> = { 'questoes/fig.png': 'v1' };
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
  async mediaIndex(): Promise<SubjectMediaIndex> {
    return {
      searchFolders: ['', 'questoes', 'resumos'],
      files: Object.entries(this.figures).map(([path, version]) => ({ path, version, size: 3 })),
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
  async media(ref: MediaRef) {
    this.track(`media:${ref.path}`);
    return new Blob(['PNG']);
  }
}

let storage: MemoryStorage;
let server: FakeServer;
let accountId: number | null;
let library: OfflineLibrary;

beforeEach(() => {
  storage = new MemoryStorage();
  server = new FakeServer();
  accountId = 1;
  library = new OfflineLibrary(
    storage,
    server,
    () => accountId,
    () => new Date('2026-11-26T12:00:00Z'),
  );
});

describe('OfflineLibrary', () => {
  it('downloads every document and figure of a subject', async () => {
    const progress: string[] = [];
    const entry = await library.download(subject(1, 'pds'), (p) => progress.push(`${p.done}/${p.total}`));

    expect(server.fetched.sort()).toEqual(['chapter:cap-1', 'chapter:cap-2', 'media:questoes/fig.png', 'question:q1']);
    expect(progress.at(0)).toBe('0/4');
    expect(progress.at(-1)).toBe('4/4');
    expect(entry).toMatchObject({ ownerUserId: 1, slug: 'pds', syncedAt: '2026-11-26T12:00:00.000Z' });
    expect(entry.bytes).toBeGreaterThan(0);

    const notebook = await library.readNotebook(1, 'pds');
    expect(notebook?.otherSources).toEqual([]);
    expect((await library.readChapter(1, 'pds', 'cap-2'))?.body).toBe('# cap-2');
    expect((await library.readQuestion(1, 'pds', 'q1'))?.body).toBe('Q');
    expect(await library.list()).toHaveLength(1);
  });

  it('finds figures with the server lookup order', async () => {
    await library.download(subject(1, 'pds'));
    const url = await library.mediaUrl({ ownerId: 1, materiaSlug: 'pds', path: 'fig.png' });
    expect(url).toBe('file://accounts/1/subjects/1/pds/media/questoes/fig.png');
    expect(await library.mediaUrl({ ownerId: 1, materiaSlug: 'pds', path: 'other.png' })).toBeNull();
  });

  it('updates only what changed and drops what was removed', async () => {
    await library.download(subject(1, 'pds'));
    server.fetched = [];
    server.chapters = { 'cap-1': 'v2' };
    server.figures = { 'questoes/fig.png': 'v1', 'resumos/new.svg': 'v1' };

    await library.download(subject(1, 'pds'));

    expect(server.fetched.sort()).toEqual(['chapter:cap-1', 'media:resumos/new.svg']);
    expect(await library.readChapter(1, 'pds', 'cap-2')).toBeNull();
    expect(storage.paths('accounts/1/subjects/1/pds/chapters')).toEqual([
      'accounts/1/subjects/1/pds/chapters/cap-1.json',
    ]);
  });

  it('resumes an interrupted download without fetching again what it already stored', async () => {
    server.failOn = 'media:questoes/fig.png';
    await expect(library.download(subject(1, 'pds'))).rejects.toThrow('network down');
    // Not readable until complete.
    expect(await library.findReadable('pds', null)).toBeNull();
    expect((await library.entry(1, 'pds'))?.syncedAt).toBeNull();

    const fetchedBefore = server.fetched.length;
    server.failOn = null;
    await library.download(subject(1, 'pds'));
    expect(server.fetched.slice(fetchedBefore)).toEqual(['media:questoes/fig.png']);
    expect(await library.findReadable('pds', null)).not.toBeNull();
  });

  it('keeps the previous copy readable while an update fails', async () => {
    await library.download(subject(1, 'pds'));
    server.chapters = { 'cap-1': 'v2', 'cap-2': 'v1' };
    server.failOn = 'chapter:cap-1';
    await expect(library.download(subject(1, 'pds'))).rejects.toThrow();
    expect(await library.findReadable('pds', 1)).not.toBeNull();
    expect((await library.readChapter(1, 'pds', 'cap-1'))?.body).toBe('# cap-1');
  });

  it('removes the copy when the subject is no longer accessible', async () => {
    await library.download(subject(2, 'shared'));
    server.gone = true;
    await expect(library.download(subject(2, 'shared'))).rejects.toBeInstanceOf(OfflineSubjectGoneError);
    expect(await library.list()).toEqual([]);
    expect(storage.paths('accounts/1/subjects/2')).toEqual([]);
  });

  it('resolves a slug like the server: explicit owner, then own subject, then shared', async () => {
    await library.download(subject(2, 'pds'));
    expect((await library.findReadable('pds', null))?.ownerUserId).toBe(2);
    await library.download(subject(1, 'pds'));
    expect((await library.findReadable('pds', null))?.ownerUserId).toBe(1);
    expect((await library.findReadable('pds', 2))?.ownerUserId).toBe(2);
    expect(await library.findReadable('pds', 3)).toBeNull();
  });

  it('keeps copies per account and is empty when signed out', async () => {
    await library.download(subject(1, 'pds'));
    accountId = 7;
    expect(await library.list()).toEqual([]);
    accountId = null;
    expect(await library.list()).toEqual([]);
    await expect(library.download(subject(1, 'pds'))).rejects.toThrow();
    accountId = 1;
    expect(await library.list()).toHaveLength(1);
  });

  it('removes a subject copy and its files', async () => {
    await library.download(subject(1, 'pds'));
    await library.remove(1, 'pds');
    expect(await library.list()).toEqual([]);
    expect(storage.paths('accounts/1/subjects')).toEqual([]);
  });
});
