import { beforeEach, describe, expect, it } from 'vitest';
import { OfflineLibrary, type OfflineProfile, OfflineSubjectGoneError } from '../src/offline/offline-library';
import { FakeServer, MemoryStorage, profile, subject } from './offline-fixtures';

let storage: MemoryStorage;
let server: FakeServer;
let current: OfflineProfile | null;
let library: OfflineLibrary;

beforeEach(() => {
  storage = new MemoryStorage();
  server = new FakeServer();
  current = profile('https://a.example', 1);
  library = new OfflineLibrary(
    storage,
    server,
    () => current,
    () => new Date('2026-11-26T12:00:00Z'),
  );
});

const subjectDir = (p: OfflineProfile, owner: number, slug: string) => `profiles/${p.key}/subjects/${owner}/${slug}`;

describe('OfflineLibrary', () => {
  it('downloads the parsed documents and every archive file of a subject', async () => {
    const progress: string[] = [];
    const entry = await library.download(subject(1, 'pds'), (p) => progress.push(`${p.done}/${p.total}`));

    expect(server.fetched.sort()).toEqual([
      'chapter:cap-1',
      'chapter:cap-2',
      'file:materia.json',
      'file:questoes/fig.png',
      'file:questoes/q1.mdx',
      'file:resumos/cap-1.mdx',
      'question:q1',
    ]);
    expect(progress.at(0)).toBe('0/7');
    expect(progress.at(-1)).toBe('7/7');
    expect(entry).toMatchObject({ ownerUserId: 1, slug: 'pds', syncedAt: '2026-11-26T12:00:00.000Z' });
    expect(entry.bytes).toBeGreaterThan(0);

    expect((await library.readNotebook(1, 'pds'))?.otherSources).toEqual([]);
    expect((await library.readChapter(1, 'pds', 'cap-2'))?.body).toBe('# cap-2');
    expect((await library.readQuestion(1, 'pds', 'q1'))?.body).toBe('Q');
    const files = await library.readArchiveFiles({ profile: current!, ownerUserId: 1, slug: 'pds' });
    expect(files.map((f) => f.path).sort()).toEqual([
      'materia.json',
      'questoes/fig.png',
      'questoes/q1.mdx',
      'resumos/cap-1.mdx',
    ]);
  });

  it('finds figures among the archive files with the server lookup order', async () => {
    await library.download(subject(1, 'pds'));
    const url = await library.mediaUrl({ ownerId: 1, materiaSlug: 'pds', path: 'fig.png' });
    expect(url).toBe(`file://${subjectDir(current!, 1, 'pds')}/files/questoes/fig.png`);
    expect(await library.mediaUrl({ ownerId: 1, materiaSlug: 'pds', path: 'other.png' })).toBeNull();
  });

  it('updates only what changed and drops what was removed', async () => {
    await library.download(subject(1, 'pds'));
    server.fetched = [];
    server.chapters = { 'cap-1': 'v2' };
    server.archive = { 'materia.json': 'v1', 'resumos/cap-1.mdx': 'v2', 'resumos/new.svg': 'v1' };

    await library.download(subject(1, 'pds'));

    expect(server.fetched.sort()).toEqual(['chapter:cap-1', 'file:resumos/cap-1.mdx', 'file:resumos/new.svg']);
    expect(await library.readChapter(1, 'pds', 'cap-2')).toBeNull();
    const dir = subjectDir(current!, 1, 'pds');
    expect(storage.paths(`${dir}/files`)).toEqual([
      `${dir}/files/materia.json`,
      `${dir}/files/resumos/cap-1.mdx`,
      `${dir}/files/resumos/new.svg`,
    ]);
  });

  it('resumes an interrupted download without fetching again what it already stored', async () => {
    server.failOn = 'file:questoes/fig.png';
    await expect(library.download(subject(1, 'pds'))).rejects.toThrow('network down');
    // Not readable until complete.
    expect(await library.findReadable('pds', null)).toBeNull();
    expect((await library.entry(1, 'pds'))?.syncedAt).toBeNull();

    const fetchedBefore = server.fetched.length;
    server.failOn = null;
    await library.download(subject(1, 'pds'));
    expect(server.fetched.slice(fetchedBefore)).toEqual(['file:questoes/fig.png']);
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
    expect(storage.paths(`profiles/${current!.key}/subjects/2`)).toEqual([]);
  });

  it('resolves a slug like the server: explicit owner, then own subject, then shared', async () => {
    await library.download(subject(2, 'pds'));
    expect((await library.findReadable('pds', null))?.ownerUserId).toBe(2);
    await library.download(subject(1, 'pds'));
    expect((await library.findReadable('pds', null))?.ownerUserId).toBe(1);
    expect((await library.findReadable('pds', 2))?.ownerUserId).toBe(2);
    expect(await library.findReadable('pds', 3)).toBeNull();
  });

  it('keeps copies per profile (server + user) and lists every profile', async () => {
    const first = current!;
    await library.download(subject(1, 'pds'));
    // The same user id on another server is another profile.
    current = profile('http://b.example:3000', 1);
    expect(await library.list()).toEqual([]);
    await library.download(subject(1, 'redes'));

    const all = await library.listAll();
    expect(all.map((c) => `${c.profile.server} ${c.slug}`).sort()).toEqual([
      'http://b.example:3000 redes',
      'https://a.example pds',
    ]);

    current = null;
    expect(await library.list()).toEqual([]);
    await expect(library.download(subject(1, 'pds'))).rejects.toThrow();
    expect(await library.listAll()).toHaveLength(2);

    current = first;
    expect((await library.list()).map((e) => e.slug)).toEqual(['pds']);
  });

  it('removes a copy of any profile and its files', async () => {
    const first = current!;
    await library.download(subject(1, 'pds'));
    current = profile('https://b.example', 5);
    await library.remove({ profile: first, ownerUserId: 1, slug: 'pds' });
    expect(await library.listAll()).toEqual([]);
    expect(storage.paths(`profiles/${first.key}/subjects`)).toEqual([]);
  });
});
