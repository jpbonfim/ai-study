import fs from 'node:fs';
import path from 'node:path';
import {
  type ChapterMeta,
  compareSubjects,
  normalizeSubject,
  type QuestionMeta,
  type Subject,
} from '@ai-study/content/model';
import type { SubjectAccessPolicy } from '../permissions/authorization';
import type { PermissionRepository } from '../permissions/permission-repository';
import type { PublicUser } from '../users/user-repository';
import type { ArchiveStore } from './archive-store';
import { countMarkdownFiles, type DocumentIndex, type Indexed } from './document-index';

/** Slug under which the built-in example subject is served. */
export const EXAMPLE_SUBJECT_SLUG = 'exemplo';

/**
 * A subject as seen by a given user: their own, shared with them by its owner, or the built-in
 * example subject (presented as the user's own while their library is empty).
 */
export interface SubjectView extends Subject {
  ownerUserId: number;
  ownerUsername?: string;
  ownerDisplayName?: string;
  isShared: boolean;
  isExample: boolean;
}

/** Subjects a user can open. `example` is set only while `own` and `shared` are both empty. */
export interface AccessibleSubjects {
  own: SubjectView[];
  shared: SubjectView[];
  example: SubjectView | null;
}

/** Content of another user's subject with the same code, offered as "tags de outros". */
export interface OtherSource {
  ownerUserId: number;
  ownerDisplayName: string;
  ownerUsername: string;
  materiaSlug: string;
  chapters: Indexed<ChapterMeta>[];
  questions: Indexed<QuestionMeta>[];
}

export interface Notebook {
  subject: SubjectView;
  primaryOwnerId: number;
  isOwnSubject: boolean;
  chapters: Indexed<ChapterMeta>[];
  questions: Indexed<QuestionMeta>[];
  otherSources: OtherSource[];
}

/** Reads `materia.json` of a subject directory; null when missing or unreadable. */
function readSubjectAt(dir: string, dirName: string): Subject | null {
  const jsonPath = path.join(dir, 'materia.json');
  if (!fs.existsSync(jsonPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as Record<string, unknown>;
    return normalizeSubject(data, dirName, {
      chapters: countMarkdownFiles(path.join(dir, 'resumos')),
      questions: countMarkdownFiles(path.join(dir, 'questoes')),
    });
  } catch (err) {
    console.error(`[subjects] invalid materia.json at ${jsonPath}:`, err);
    return null;
  }
}

export class SubjectCatalog {
  constructor(
    private readonly store: ArchiveStore,
    private readonly documents: DocumentIndex,
    private readonly permissions: PermissionRepository,
    private readonly access: SubjectAccessPolicy,
    /** Directory of the built-in example subject; null disables it. */
    private readonly exampleSubjectDir: string | null = null,
  ) {}

  /** Reads `materia.json` of a subject in the owner's archive; null when missing or unreadable. */
  readSubject(ownerId: number, dirName: string): Subject | null {
    const dir = this.store.subjectDir(ownerId, dirName);
    return dir ? readSubjectAt(dir, dirName) : null;
  }

  /** Like `readSubject`, but also finds the example subject while the owner's library is empty. */
  findSubject(ownerId: number, slug: string): Subject | null {
    return this.readSubject(ownerId, slug) ?? (slug === EXAMPLE_SUBJECT_SLUG ? this.exampleFor(ownerId) : null);
  }

  /**
   * Directory holding a subject's files: the owner's archive, or the example subject while the
   * owner's library is empty. Null when the slug is invalid; existence is not guaranteed.
   */
  locateSubjectDir(ownerId: number, slug: string): string | null {
    const dir = this.store.subjectDir(ownerId, slug);
    if (dir && fs.existsSync(dir)) return dir;
    return slug === EXAMPLE_SUBJECT_SLUG && this.exampleFor(ownerId) ? this.exampleSubjectDir : dir;
  }

  listOwn(userId: number): SubjectView[] {
    const seen = new Set<string>();
    const subjects: SubjectView[] = [];
    for (const dirName of this.store.listSubjectDirNames(userId)) {
      const subject = this.readSubject(userId, dirName);
      if (!subject || seen.has(subject.slug)) continue;
      seen.add(subject.slug);
      subjects.push({ ...subject, ownerUserId: userId, isShared: false, isExample: false });
    }
    return subjects.sort(compareSubjects);
  }

  listShared(userId: number): SubjectView[] {
    return this.permissions.listGrantedTo(userId).flatMap((grant) => {
      const subject = this.readSubject(grant.ownerUserId, grant.materiaSlug);
      if (!subject) return [];
      return [
        {
          ...subject,
          ownerUserId: grant.ownerUserId,
          ownerUsername: grant.ownerUsername,
          ownerDisplayName: grant.ownerDisplayName,
          isShared: true,
          isExample: false,
        },
      ];
    });
  }

  listAccessible(userId: number): AccessibleSubjects {
    const own = this.listOwn(userId);
    const shared = this.listShared(userId);
    const example = own.length === 0 && shared.length === 0 ? this.exampleView(userId) : null;
    return { own, shared, example };
  }

  /**
   * Resolves which subject `/:slug` shows: an explicit `owner` (shared with the user, or any
   * subject for admins / granted users), the user's own subject, one shared with them, or the
   * example subject while their library is empty.
   */
  resolveNotebook(user: PublicUser, slug: string, requestedOwnerId: number | null): Notebook | null {
    const { own, shared, example } = this.listAccessible(user.id);
    let primaryOwnerId = user.id;
    let subject: SubjectView | undefined = own.find((s) => s.slug === slug);

    if (requestedOwnerId !== null) {
      const sharedMatch = shared.find((s) => s.slug === slug && s.ownerUserId === requestedOwnerId);
      if (sharedMatch || this.access.canRead(user, requestedOwnerId, slug)) {
        primaryOwnerId = requestedOwnerId;
        subject = sharedMatch ?? this.listOwn(requestedOwnerId).find((s) => s.slug === slug);
      }
    } else if (!subject) {
      const sharedMatch = shared.find((s) => s.slug === slug);
      if (sharedMatch) {
        primaryOwnerId = sharedMatch.ownerUserId;
        subject = sharedMatch;
      } else if (example?.slug === slug) {
        subject = example;
      }
    }
    if (!subject) return null;

    const subjectDir = this.locateSubjectDir(primaryOwnerId, slug);
    if (!subjectDir) return null;
    const isOwnSubject = user.id === primaryOwnerId;
    const code = subject.code.trim().toUpperCase();

    const otherSources: OtherSource[] =
      code && isOwnSubject
        ? shared
            .filter((s) => s.ownerUserId !== primaryOwnerId && s.code.trim().toUpperCase() === code)
            .map((s) => this.loadOtherSource(s))
        : [];

    return {
      subject,
      primaryOwnerId,
      isOwnSubject,
      chapters: this.documents.listChapters(subjectDir, slug),
      questions: this.documents.listQuestions(subjectDir, slug),
      otherSources,
    };
  }

  /** The example subject as seen by `userId`, available only while their library is empty. */
  private exampleFor(userId: number): SubjectView | null {
    if (this.listOwn(userId).length > 0 || this.listShared(userId).length > 0) return null;
    return this.exampleView(userId);
  }

  private exampleView(userId: number): SubjectView | null {
    if (!this.exampleSubjectDir) return null;
    const subject = readSubjectAt(this.exampleSubjectDir, EXAMPLE_SUBJECT_SLUG);
    return subject ? { ...subject, ownerUserId: userId, isShared: false, isExample: true } : null;
  }

  private loadOtherSource(subject: SubjectView): OtherSource {
    const dir = this.store.subjectDir(subject.ownerUserId, subject.slug);
    return {
      ownerUserId: subject.ownerUserId,
      ownerDisplayName: subject.ownerDisplayName || subject.ownerUsername || `Usuário ${subject.ownerUserId}`,
      ownerUsername: subject.ownerUsername || '',
      materiaSlug: subject.slug,
      chapters: dir ? this.documents.listChapters(dir, subject.slug) : [],
      questions: dir ? this.documents.listQuestions(dir, subject.slug) : [],
    };
  }
}
