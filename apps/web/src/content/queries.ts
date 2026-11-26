import { queryOptions } from '@tanstack/react-query';
import { contentSource } from './content-source';

/** Subjects the user can open (own + shared), shared by every page that lists them. */
export const subjectsQueryOptions = () =>
  queryOptions({ queryKey: ['subjects'], queryFn: () => contentSource().subjects() });

/** Notebook of `/:materia` (the `owner` query selects a subject shared by another user). */
export const notebookQueryOptions = (slug: string, owner: number | null) =>
  queryOptions({ queryKey: ['notebook', slug, owner], queryFn: () => contentSource().notebook(slug, owner) });
