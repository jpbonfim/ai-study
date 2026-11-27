import type { Notebook, SubjectMediaIndex, SubjectView } from '@ai-study/server/api-types';
import { ApiError, type ChapterDocument, type MediaRef, type QuestionDocument } from '../api/client';

/**
 * Subjects copied to the device for offline reading. Each copy holds the notebook, every chapter
 * and question document and every figure of the subject, stored per signed-in account:
 *
 *   accounts/<accountId>/library.json                  downloaded subjects
 *   accounts/<accountId>/subjects/<owner>/<slug>/
 *     notebook.json  state.json  chapters/<id>.json  questions/<id>.json  media/<path>
 *
 * Updates only fetch what changed (document and figure versions) and an interrupted download
 * resumes where it stopped. The notebook is written last, so a copy is readable only once complete.
 */

/** File storage of the device (the Android app's private data directory). */
export interface OfflineStorage {
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  writeBinary(path: string, data: Blob): Promise<void>;
  /** A URL an `<img>` can load for a stored file, or null when it does not exist. */
  fileUrl(path: string): Promise<string | null>;
  /** Removes a file or a directory with its contents; missing paths are ignored. */
  remove(path: string): Promise<void>;
}

/** What a download reads from the server. */
export interface OfflineRemote {
  notebook(slug: string, ownerId: number): Promise<Notebook>;
  chapter(ownerId: number, slug: string, chapterId: string): Promise<ChapterDocument>;
  question(ownerId: number, slug: string, questionId: string): Promise<QuestionDocument>;
  mediaIndex(ownerId: number, slug: string): Promise<SubjectMediaIndex>;
  media(ref: MediaRef): Promise<Blob>;
}

export interface OfflineSubjectEntry {
  ownerUserId: number;
  slug: string;
  subject: SubjectView;
  /** Last complete download or update; null while the first download has not completed. */
  syncedAt: string | null;
  /** Space used on the device. */
  bytes: number;
}

export interface DownloadProgress {
  done: number;
  total: number;
}

/** The subject no longer exists on the server or the user lost access to it. */
export class OfflineSubjectGoneError extends Error {
  constructor(readonly subjectName: string) {
    super(`"${subjectName}" não está mais disponível para esta conta; a cópia offline foi removida.`);
  }
}

interface StoredItem {
  version: string;
  size: number;
}

/** Versions of the items a subject copy holds (what an update compares against). */
interface PackageState {
  chapters: Record<string, StoredItem>;
  questions: Record<string, StoredItem>;
  media: Record<string, StoredItem>;
  /** Media lookup order of the server (see SubjectMediaIndex). */
  searchFolders: string[];
}

interface LibraryIndex {
  formatVersion: 1;
  subjects: OfflineSubjectEntry[];
}

const DOWNLOAD_CONCURRENCY = 4;

const emptyState = (): PackageState => ({ chapters: {}, questions: {}, media: {}, searchFolders: [''] });

const subjectKey = (ownerId: number, slug: string) => `${ownerId}/${slug}`;

/** Document ids become file names; media paths come from the server and must stay inside the copy. */
const documentFile = (id: string) => `${encodeURIComponent(id)}.json`;

function safeMediaPath(path: string): string | null {
  const segments = path.split('/');
  const valid = path && !path.startsWith('/') && segments.every((s) => s && s !== '.' && s !== '..');
  return valid ? path : null;
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

function totalBytes(state: PackageState): number {
  return [state.chapters, state.questions, state.media]
    .flatMap((items) => Object.values(items))
    .reduce((sum, item) => sum + item.size, 0);
}

/** Runs tasks with bounded concurrency; stops starting new ones after the first failure. */
async function runAll(tasks: (() => Promise<void>)[], concurrency: number, onDone: () => void): Promise<void> {
  let next = 0;
  let failed = false;
  let failure: unknown;
  const worker = async () => {
    while (!failed && next < tasks.length) {
      const task = tasks[next++] as () => Promise<void>;
      try {
        await task();
        onDone();
      } catch (err) {
        if (!failed) failure = err;
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  if (failed) throw failure;
}

export class OfflineLibrary {
  private index: { accountId: number; data: LibraryIndex } | null = null;
  private readonly states = new Map<string, PackageState>();

  /**
   * @param accountId the signed-in user (copies are kept per account); null when signed out,
   * in which case the library is empty.
   */
  constructor(
    private readonly storage: OfflineStorage,
    private readonly remote: OfflineRemote,
    private readonly accountId: () => number | null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(): Promise<OfflineSubjectEntry[]> {
    return (await this.loadIndex())?.subjects ?? [];
  }

  async entry(ownerId: number, slug: string): Promise<OfflineSubjectEntry | null> {
    return (await this.list()).find((e) => e.ownerUserId === ownerId && e.slug === slug) ?? null;
  }

  /**
   * The complete copy `/:slug` would show, resolved like the server does: the explicit owner,
   * else the user's own subject, else one shared with them.
   */
  async findReadable(slug: string, ownerId: number | null): Promise<OfflineSubjectEntry | null> {
    const candidates = (await this.list()).filter((e) => e.slug === slug && e.syncedAt);
    if (ownerId !== null) return candidates.find((e) => e.ownerUserId === ownerId) ?? null;
    return candidates.find((e) => e.ownerUserId === this.accountId()) ?? candidates[0] ?? null;
  }

  async readNotebook(ownerId: number, slug: string): Promise<Notebook | null> {
    return this.readJson<Notebook>(ownerId, slug, 'notebook.json');
  }

  async readChapter(ownerId: number, slug: string, chapterId: string): Promise<ChapterDocument | null> {
    return this.readJson<ChapterDocument>(ownerId, slug, `chapters/${documentFile(chapterId)}`);
  }

  async readQuestion(ownerId: number, slug: string, questionId: string): Promise<QuestionDocument | null> {
    return this.readJson<QuestionDocument>(ownerId, slug, `questions/${documentFile(questionId)}`);
  }

  /** Loadable URL of a stored figure, looked up like the server's media endpoint does. */
  async mediaUrl(ref: MediaRef): Promise<string | null> {
    const dir = this.subjectDir(ref.ownerId, ref.materiaSlug);
    if (!dir || !(await this.findReadable(ref.materiaSlug, ref.ownerId))) return null;
    const state = await this.loadState(dir);
    for (const folder of state.searchFolders) {
      const path = folder ? `${folder}/${ref.path}` : ref.path;
      if (state.media[path]) return this.storage.fileUrl(`${dir}/media/${path}`);
    }
    return null;
  }

  /** Downloads a subject, or brings an existing copy up to date. */
  async download(subject: SubjectView, onProgress: (progress: DownloadProgress) => void = () => {}) {
    const { ownerUserId: ownerId, slug } = subject;
    const dir = this.subjectDir(ownerId, slug);
    if (!dir) throw new Error('Nenhuma conta conectada.');

    let notebook: Notebook;
    let mediaIndex: SubjectMediaIndex;
    try {
      [notebook, mediaIndex] = await Promise.all([
        this.remote.notebook(slug, ownerId),
        this.remote.mediaIndex(ownerId, slug),
      ]);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        await this.remove(ownerId, slug);
        throw new OfflineSubjectGoneError(subject.name);
      }
      throw err;
    }

    const previous = await this.entry(ownerId, slug);
    await this.saveEntry({
      ownerUserId: ownerId,
      slug,
      subject: notebook.subject,
      syncedAt: null,
      bytes: 0,
      ...previous,
    });

    const state = await this.loadState(dir);
    state.searchFolders = mediaIndex.searchFolders;
    const tasks: (() => Promise<void>)[] = [];

    for (const chapter of notebook.chapters) {
      if (state.chapters[chapter.id]?.version === chapter.version) continue;
      tasks.push(async () => {
        const doc = await this.remote.chapter(ownerId, slug, chapter.id);
        state.chapters[chapter.id] = {
          version: chapter.version,
          size: await this.writeJson(dir, `chapters/${documentFile(chapter.id)}`, doc),
        };
      });
    }
    for (const question of notebook.questions) {
      if (state.questions[question.id]?.version === question.version) continue;
      tasks.push(async () => {
        const doc = await this.remote.question(ownerId, slug, question.id);
        state.questions[question.id] = {
          version: question.version,
          size: await this.writeJson(dir, `questions/${documentFile(question.id)}`, doc),
        };
      });
    }
    const mediaFiles = mediaIndex.files.filter((file) => safeMediaPath(file.path));
    for (const file of mediaFiles) {
      if (state.media[file.path]?.version === file.version) continue;
      tasks.push(async () => {
        const data = await this.remote.media({ ownerId, materiaSlug: slug, path: file.path });
        await this.storage.writeBinary(`${dir}/media/${file.path}`, data);
        state.media[file.path] = { version: file.version, size: data.size };
      });
    }

    let done = 0;
    onProgress({ done, total: tasks.length });
    try {
      await runAll(tasks, DOWNLOAD_CONCURRENCY, () => onProgress({ done: ++done, total: tasks.length }));
    } finally {
      // What was downloaded is kept even when the download stops: a retry resumes from here.
      await this.saveState(dir, state);
    }

    await this.removeStale(dir, state, {
      chapters: new Set(notebook.chapters.map((c) => c.id)),
      questions: new Set(notebook.questions.map((q) => q.id)),
      media: new Set(mediaFiles.map((f) => f.path)),
    });
    // Other users' tags are not part of the copy: reading offline shows the subject itself.
    const offlineNotebook: Notebook = { ...notebook, otherSources: [] };
    const notebookBytes = await this.writeJson(dir, 'notebook.json', offlineNotebook);

    const entry: OfflineSubjectEntry = {
      ownerUserId: ownerId,
      slug,
      subject: notebook.subject,
      syncedAt: this.now().toISOString(),
      bytes: totalBytes(state) + notebookBytes,
    };
    await this.saveEntry(entry);
    return entry;
  }

  async remove(ownerId: number, slug: string): Promise<void> {
    const dir = this.subjectDir(ownerId, slug);
    const index = await this.loadIndex();
    if (!dir || !index) return;
    index.subjects = index.subjects.filter((e) => !(e.ownerUserId === ownerId && e.slug === slug));
    await this.saveIndex(index);
    this.states.delete(dir);
    await this.storage.remove(dir);
  }

  private accountRoot(): string | null {
    const accountId = this.accountId();
    return accountId === null ? null : `accounts/${accountId}`;
  }

  private subjectDir(ownerId: number, slug: string): string | null {
    const root = this.accountRoot();
    return root ? `${root}/subjects/${subjectKey(ownerId, encodeURIComponent(slug))}` : null;
  }

  private async readJson<T>(ownerId: number, slug: string, file: string): Promise<T | null> {
    const dir = this.subjectDir(ownerId, slug);
    const text = dir ? await this.storage.readText(`${dir}/${file}`) : null;
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  /** Writes a JSON file of a subject copy; returns its size. */
  private async writeJson(dir: string, file: string, value: unknown): Promise<number> {
    const text = JSON.stringify(value);
    await this.storage.writeText(`${dir}/${file}`, text);
    return byteLength(text);
  }

  private async removeStale(
    dir: string,
    state: PackageState,
    current: { chapters: Set<string>; questions: Set<string>; media: Set<string> },
  ): Promise<void> {
    const stale = [
      ...Object.keys(state.chapters)
        .filter((id) => !current.chapters.has(id))
        .map((id) => ({ items: state.chapters, key: id, file: `chapters/${documentFile(id)}` })),
      ...Object.keys(state.questions)
        .filter((id) => !current.questions.has(id))
        .map((id) => ({ items: state.questions, key: id, file: `questions/${documentFile(id)}` })),
      ...Object.keys(state.media)
        .filter((path) => !current.media.has(path))
        .map((path) => ({ items: state.media, key: path, file: `media/${path}` })),
    ];
    if (stale.length === 0) return;
    for (const { items, key, file } of stale) {
      await this.storage.remove(`${dir}/${file}`);
      delete items[key];
    }
    await this.saveState(dir, state);
  }

  private async loadIndex(): Promise<LibraryIndex | null> {
    const accountId = this.accountId();
    const root = this.accountRoot();
    if (accountId === null || !root) return null;
    if (this.index?.accountId === accountId) return this.index.data;
    const text = await this.storage.readText(`${root}/library.json`);
    let data: LibraryIndex = { formatVersion: 1, subjects: [] };
    if (text) {
      try {
        data = JSON.parse(text) as LibraryIndex;
      } catch {
        // A corrupted index starts over; the copies are downloaded again.
      }
    }
    this.index = { accountId, data };
    return data;
  }

  private async saveIndex(index: LibraryIndex): Promise<void> {
    const root = this.accountRoot();
    if (root) await this.storage.writeText(`${root}/library.json`, JSON.stringify(index));
  }

  private async saveEntry(entry: OfflineSubjectEntry): Promise<void> {
    const index = await this.loadIndex();
    if (!index) return;
    const others = index.subjects.filter((e) => !(e.ownerUserId === entry.ownerUserId && e.slug === entry.slug));
    index.subjects = [...others, entry].sort((a, b) => a.subject.name.localeCompare(b.subject.name));
    await this.saveIndex(index);
  }

  private async loadState(dir: string): Promise<PackageState> {
    let state = this.states.get(dir);
    if (!state) {
      state = emptyState();
      const text = await this.storage.readText(`${dir}/state.json`);
      try {
        if (text) state = { ...state, ...(JSON.parse(text) as Partial<PackageState>) };
      } catch {
        // Unreadable state: every item is downloaded again on the next update.
      }
      this.states.set(dir, state);
    }
    return state;
  }

  private async saveState(dir: string, state: PackageState): Promise<void> {
    this.states.set(dir, state);
    await this.storage.writeText(`${dir}/state.json`, JSON.stringify(state));
  }
}
