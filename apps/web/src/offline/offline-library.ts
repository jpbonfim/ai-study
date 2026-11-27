import type { Notebook, SubjectFileIndex, SubjectView } from '@ai-study/server/api-types';
import { ApiError, type ChapterDocument, type MediaRef, type QuestionDocument } from '../api/client';

/**
 * Subjects copied to the device for offline reading, kept per profile (a server and a user of it,
 * since the app can sign in to several self-hosted servers):
 *
 *   profiles.json                                   profiles that have copies
 *   profiles/<profile>/library.json                 copies of that profile
 *   profiles/<profile>/subjects/<owner>/<slug>/
 *     notebook.json  state.json                     notebook and stored versions
 *     chapters/<id>.json  questions/<id>.json        parsed documents (what the reader renders)
 *     files/<path>                                  the subject's archive files, byte for byte
 *
 * The archive files make the copy exact: figures are read from them, and the subject can be sent
 * to another account with the sync protocol (see subject-upload.ts). Updates only fetch what
 * changed, an interrupted download resumes where it stopped, and the notebook is written last, so
 * a copy is readable only once complete.
 */

/** File storage of the device (the Android app's private data directory). */
export interface OfflineStorage {
  readText(path: string): Promise<string | null>;
  readBinary(path: string): Promise<Blob | null>;
  writeText(path: string, text: string): Promise<void>;
  writeBinary(path: string, data: Blob): Promise<void>;
  /** A URL an `<img>` can load for a stored file, or null when it does not exist. */
  fileUrl(path: string): Promise<string | null>;
  /** Removes a file or a directory with its contents; missing paths are ignored. */
  remove(path: string): Promise<void>;
}

/** What a download reads from the server of the current profile. */
export interface OfflineRemote {
  notebook(slug: string, ownerId: number): Promise<Notebook>;
  chapter(ownerId: number, slug: string, chapterId: string): Promise<ChapterDocument>;
  question(ownerId: number, slug: string, questionId: string): Promise<QuestionDocument>;
  fileIndex(ownerId: number, slug: string): Promise<SubjectFileIndex>;
  /** An archive file of a subject (`ref.path` relative to the subject directory). */
  file(ref: MediaRef): Promise<Blob>;
}

/** A server and one of its users: copies, downloads and uploads belong to a profile. */
export interface OfflineProfile {
  /** Storage folder name, derived from the server and the user id. */
  key: string;
  server: string;
  userId: number;
  username: string;
  displayName: string;
}

export function profileKey(server: string, userId: number): string {
  return `${server.replace(/^[a-z]+:\/\//i, '').replace(/[^a-z0-9.-]+/gi, '_')}-u${userId}`;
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

/** A copy of any profile on the device. */
export interface OfflineCopy extends OfflineSubjectEntry {
  profile: OfflineProfile;
}

export type CopyRef = Pick<OfflineCopy, 'ownerUserId' | 'slug'> & { profile: Pick<OfflineProfile, 'key'> };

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
  files: Record<string, StoredItem>;
  /** Media lookup order of the server (see SubjectFileIndex). */
  searchFolders: string[];
}

interface LibraryIndex {
  formatVersion: 1;
  subjects: OfflineSubjectEntry[];
}

type ProfileRegistry = Record<string, OfflineProfile>;

const DOWNLOAD_CONCURRENCY = 4;

const emptyState = (): PackageState => ({ chapters: {}, questions: {}, files: {}, searchFolders: [''] });

/** Document ids become file names; archive paths come from the server and must stay inside the copy. */
const documentFile = (id: string) => `${encodeURIComponent(id)}.json`;

function isSafeRelativePath(path: string): boolean {
  const segments = path.split('/');
  return Boolean(path) && !path.startsWith('/') && segments.every((s) => s && s !== '.' && s !== '..');
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

function totalBytes(state: PackageState): number {
  return [state.chapters, state.questions, state.files]
    .flatMap((items) => Object.values(items))
    .reduce((sum, item) => sum + item.size, 0);
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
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
  private readonly indexes = new Map<string, LibraryIndex>();
  private readonly states = new Map<string, PackageState>();

  /**
   * @param currentProfile the signed-in profile; null when signed out (no copies to read or
   * download, but copies of every profile can still be listed and removed).
   */
  constructor(
    private readonly storage: OfflineStorage,
    private readonly remote: OfflineRemote,
    private readonly currentProfile: () => OfflineProfile | null,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Copies of the signed-in profile. */
  async list(): Promise<OfflineSubjectEntry[]> {
    const profile = this.currentProfile();
    return profile ? (await this.loadIndex(profile.key)).subjects : [];
  }

  /** Copies of every profile on the device. */
  async listAll(): Promise<OfflineCopy[]> {
    const profiles = Object.values(await this.loadProfiles());
    const copies = await Promise.all(
      profiles.map(async (profile) => (await this.loadIndex(profile.key)).subjects.map((e) => ({ ...e, profile }))),
    );
    return copies.flat();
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
    return candidates.find((e) => e.ownerUserId === this.currentProfile()?.userId) ?? candidates[0] ?? null;
  }

  async readNotebook(ownerId: number, slug: string): Promise<Notebook | null> {
    return this.readCurrentJson<Notebook>(ownerId, slug, 'notebook.json');
  }

  async readChapter(ownerId: number, slug: string, chapterId: string): Promise<ChapterDocument | null> {
    return this.readCurrentJson<ChapterDocument>(ownerId, slug, `chapters/${documentFile(chapterId)}`);
  }

  async readQuestion(ownerId: number, slug: string, questionId: string): Promise<QuestionDocument | null> {
    return this.readCurrentJson<QuestionDocument>(ownerId, slug, `questions/${documentFile(questionId)}`);
  }

  /** Loadable URL of a stored figure, looked up like the server's media endpoint does. */
  async mediaUrl(ref: MediaRef): Promise<string | null> {
    const profile = this.currentProfile();
    if (!profile || !(await this.findReadable(ref.materiaSlug, ref.ownerId))) return null;
    const dir = this.subjectDir(profile.key, ref.ownerId, ref.materiaSlug);
    const state = await this.loadState(dir);
    for (const folder of state.searchFolders) {
      const path = folder ? `${folder}/${ref.path}` : ref.path;
      if (state.files[path]) return this.storage.fileUrl(`${dir}/files/${path}`);
    }
    return null;
  }

  /** Archive files of a copy (any profile), with paths relative to the subject directory. */
  async readArchiveFiles(copy: CopyRef): Promise<{ path: string; data: Blob }[]> {
    const dir = this.subjectDir(copy.profile.key, copy.ownerUserId, copy.slug);
    const state = await this.loadState(dir);
    const files = await Promise.all(
      Object.keys(state.files).map(async (path) => ({
        path,
        data: await this.storage.readBinary(`${dir}/files/${path}`),
      })),
    );
    const missing = files.filter((f) => !f.data).length;
    if (missing > 0) throw new Error(`Cópia incompleta (${missing} arquivos faltando): baixe a matéria de novo.`);
    return files as { path: string; data: Blob }[];
  }

  /** Downloads a subject into the signed-in profile, or brings its copy up to date. */
  async download(subject: SubjectView, onProgress: (progress: DownloadProgress) => void = () => {}) {
    const profile = this.currentProfile();
    if (!profile) throw new Error('Nenhuma conta conectada.');
    const { ownerUserId: ownerId, slug } = subject;
    const dir = this.subjectDir(profile.key, ownerId, slug);

    let notebook: Notebook;
    let fileIndex: SubjectFileIndex;
    try {
      [notebook, fileIndex] = await Promise.all([
        this.remote.notebook(slug, ownerId),
        this.remote.fileIndex(ownerId, slug),
      ]);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        await this.remove({ profile, ownerUserId: ownerId, slug });
        throw new OfflineSubjectGoneError(subject.name);
      }
      throw err;
    }

    await this.registerProfile(profile);
    const previous = await this.entry(ownerId, slug);
    await this.saveEntry(profile.key, {
      ownerUserId: ownerId,
      slug,
      subject: notebook.subject,
      syncedAt: null,
      bytes: 0,
      ...previous,
    });

    const state = await this.loadState(dir);
    state.searchFolders = fileIndex.searchFolders;
    const tasks: (() => Promise<void>)[] = [];

    for (const chapter of notebook.chapters) {
      if (state.chapters[chapter.id]?.version === chapter.version) continue;
      tasks.push(async () => {
        const doc = await this.remote.chapter(ownerId, slug, chapter.id);
        const size = await this.writeJson(dir, `chapters/${documentFile(chapter.id)}`, doc);
        state.chapters[chapter.id] = { version: chapter.version, size };
      });
    }
    for (const question of notebook.questions) {
      if (state.questions[question.id]?.version === question.version) continue;
      tasks.push(async () => {
        const doc = await this.remote.question(ownerId, slug, question.id);
        const size = await this.writeJson(dir, `questions/${documentFile(question.id)}`, doc);
        state.questions[question.id] = { version: question.version, size };
      });
    }
    const files = fileIndex.files.filter((file) => isSafeRelativePath(file.path));
    for (const file of files) {
      if (state.files[file.path]?.version === file.version) continue;
      tasks.push(async () => {
        const data = await this.remote.file({ ownerId, materiaSlug: slug, path: file.path });
        await this.storage.writeBinary(`${dir}/files/${file.path}`, data);
        state.files[file.path] = { version: file.version, size: data.size };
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
      files: new Set(files.map((f) => f.path)),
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
    await this.saveEntry(profile.key, entry);
    return entry;
  }

  /** Removes a copy of any profile. */
  async remove(copy: CopyRef): Promise<void> {
    const key = copy.profile.key;
    const index = await this.loadIndex(key);
    index.subjects = index.subjects.filter((e) => !(e.ownerUserId === copy.ownerUserId && e.slug === copy.slug));
    await this.saveIndex(key, index);
    const dir = this.subjectDir(key, copy.ownerUserId, copy.slug);
    this.states.delete(dir);
    await this.storage.remove(dir);
  }

  private subjectDir(key: string, ownerId: number, slug: string): string {
    return `profiles/${key}/subjects/${ownerId}/${encodeURIComponent(slug)}`;
  }

  private async readCurrentJson<T>(ownerId: number, slug: string, file: string): Promise<T | null> {
    const profile = this.currentProfile();
    if (!profile) return null;
    return parseJson<T>(await this.storage.readText(`${this.subjectDir(profile.key, ownerId, slug)}/${file}`));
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
    current: { chapters: Set<string>; questions: Set<string>; files: Set<string> },
  ): Promise<void> {
    const stale = [
      ...Object.keys(state.chapters)
        .filter((id) => !current.chapters.has(id))
        .map((id) => ({ items: state.chapters, key: id, file: `chapters/${documentFile(id)}` })),
      ...Object.keys(state.questions)
        .filter((id) => !current.questions.has(id))
        .map((id) => ({ items: state.questions, key: id, file: `questions/${documentFile(id)}` })),
      ...Object.keys(state.files)
        .filter((path) => !current.files.has(path))
        .map((path) => ({ items: state.files, key: path, file: `files/${path}` })),
    ];
    if (stale.length === 0) return;
    for (const { items, key, file } of stale) {
      await this.storage.remove(`${dir}/${file}`);
      delete items[key];
    }
    await this.saveState(dir, state);
  }

  private async loadProfiles(): Promise<ProfileRegistry> {
    return parseJson<ProfileRegistry>(await this.storage.readText('profiles.json')) ?? {};
  }

  private async registerProfile(profile: OfflineProfile): Promise<void> {
    const profiles = await this.loadProfiles();
    profiles[profile.key] = profile;
    await this.storage.writeText('profiles.json', JSON.stringify(profiles));
  }

  private async loadIndex(key: string): Promise<LibraryIndex> {
    let index = this.indexes.get(key);
    if (!index) {
      // A missing or corrupted index starts empty; its copies are downloaded again.
      index = parseJson<LibraryIndex>(await this.storage.readText(`profiles/${key}/library.json`)) ?? {
        formatVersion: 1,
        subjects: [],
      };
      this.indexes.set(key, index);
    }
    return index;
  }

  private async saveIndex(key: string, index: LibraryIndex): Promise<void> {
    this.indexes.set(key, index);
    await this.storage.writeText(`profiles/${key}/library.json`, JSON.stringify(index));
  }

  private async saveEntry(key: string, entry: OfflineSubjectEntry): Promise<void> {
    const index = await this.loadIndex(key);
    const others = index.subjects.filter((e) => !(e.ownerUserId === entry.ownerUserId && e.slug === entry.slug));
    index.subjects = [...others, entry].sort((a, b) => a.subject.name.localeCompare(b.subject.name));
    await this.saveIndex(key, index);
  }

  private async loadState(dir: string): Promise<PackageState> {
    let state = this.states.get(dir);
    if (!state) {
      // An unreadable state downloads every item again on the next update.
      state = {
        ...emptyState(),
        ...parseJson<Partial<PackageState>>(await this.storage.readText(`${dir}/state.json`)),
      };
      this.states.set(dir, state);
    }
    return state;
  }

  private async saveState(dir: string, state: PackageState): Promise<void> {
    this.states.set(dir, state);
    await this.storage.writeText(`${dir}/state.json`, JSON.stringify(state));
  }
}
