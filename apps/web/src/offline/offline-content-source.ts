import type { AccessibleSubjects } from '@ai-study/server/api-types';
import type { MediaRef } from '../api/client';
import { NetworkError } from '../api/transport';
import type { ContentSource } from '../content/content-source';
import type { OfflineLibrary } from './offline-library';

/**
 * Content of the Android app: subjects downloaded to the device are read from their copy (also
 * when online, so a notebook and its documents always come from the same version); the others
 * come from the server. Without network, the subject list falls back to the downloaded ones.
 */
export function createOfflineFirstSource(options: {
  remote: ContentSource;
  library: OfflineLibrary;
  remoteMedia: (ref: MediaRef) => Promise<string>;
  currentUserId: () => number | null;
}): ContentSource {
  const { remote, library } = options;

  return {
    async subjects() {
      try {
        return await remote.subjects();
      } catch (err) {
        if (!(err instanceof NetworkError)) throw err;
        const subjects = (await library.list()).filter((e) => e.syncedAt).map((e) => e.subject);
        if (subjects.length === 0) throw err;
        const userId = options.currentUserId();
        return {
          own: subjects.filter((s) => s.ownerUserId === userId),
          shared: subjects.filter((s) => s.ownerUserId !== userId),
          // The example subject is never downloaded, and it is only offered with an empty library.
          example: null,
        } satisfies AccessibleSubjects;
      }
    },

    async notebook(slug, owner) {
      const copy = await library.findReadable(slug, owner);
      const notebook = copy ? await library.readNotebook(copy.ownerUserId, copy.slug) : null;
      return notebook ?? remote.notebook(slug, owner);
    },

    async chapter(ownerId, slug, chapterId) {
      return (await library.readChapter(ownerId, slug, chapterId)) ?? remote.chapter(ownerId, slug, chapterId);
    },

    async question(ownerId, slug, questionId) {
      return (await library.readQuestion(ownerId, slug, questionId)) ?? remote.question(ownerId, slug, questionId);
    },

    resolvesMedia: true,
    async mediaSource(ref) {
      return (await library.mediaUrl(ref)) ?? options.remoteMedia(ref);
    },
  };
}
