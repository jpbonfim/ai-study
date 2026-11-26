import type { Notebook, SubjectView } from '@ai-study/server/api-types';
import { api, type ChapterDocument, type MediaRef, mediaUrl, type QuestionDocument } from '../api/client';

export interface SubjectListing {
  own: SubjectView[];
  shared: SubjectView[];
}

/**
 * Where study content is read from. The website always asks the server; the Android app reads
 * the subjects downloaded to the device first and falls back to the server for the others.
 */
export interface ContentSource {
  subjects(): Promise<SubjectListing>;
  notebook(slug: string, owner: number | null): Promise<Notebook>;
  chapter(ownerId: number, materiaSlug: string, chapterId: string): Promise<ChapterDocument>;
  question(ownerId: number, materiaSlug: string, questionId: string): Promise<QuestionDocument>;
  /**
   * Whether figures need `mediaSource()` before they can be shown. When false, the media URL
   * (`mediaUrl()`) is directly loadable by the page (same-origin cookie session).
   */
  readonly resolvesMedia: boolean;
  /** A URL an `<img>` can load for the figure. */
  mediaSource(ref: MediaRef): Promise<string>;
}

/** The server, through the API (the website's only source). */
export const remoteContentSource: ContentSource = {
  subjects: api.subjects,
  notebook: api.notebook,
  chapter: api.chapter,
  question: api.question,
  resolvesMedia: false,
  mediaSource: async (ref) => mediaUrl(ref.ownerId, ref.materiaSlug, ref.path),
};

let source: ContentSource = remoteContentSource;

export function setContentSource(next: ContentSource): void {
  source = next;
}

export function contentSource(): ContentSource {
  return source;
}
