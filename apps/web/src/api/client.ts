import type { ChapterMeta, QuestionMeta } from '@ai-study/content';
import type {
  ArchiveManifest,
  Indexed,
  LogEntry,
  Notebook,
  PermissionListing,
  PublicUser,
  SessionInfo,
  StoredDocument,
  SubjectFileIndex,
  SubjectView,
} from '@ai-study/server/api-types';
import { apiFetch } from './transport';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Non-JSON error body.
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export type ChapterDocument = StoredDocument<Indexed<ChapterMeta>>;
export type QuestionDocument = StoredDocument<Indexed<QuestionMeta>>;

export interface AdminUser extends PublicUser {
  materias: { slug: string; name: string; code: string }[];
}

export const api = {
  session: () => request<SessionInfo>('/api/session'),
  login: (username: string, password: string) => apiFetch('/api/login', jsonInit('POST', { username, password })),
  logout: () => apiFetch('/api/logout', { method: 'POST', headers: { Accept: 'application/json' } }),
  recordPageView: (path: string) =>
    apiFetch('/api/activity/page-view', jsonInit('POST', { path })).catch(() => undefined),

  subjects: () => request<{ own: SubjectView[]; shared: SubjectView[] }>('/api/subjects'),
  notebook: (slug: string, owner: number | null) =>
    request<Notebook>(`/api/subjects/${encodeURIComponent(slug)}${owner ? `?owner=${owner}` : ''}`),
  chapter: (owner: number, slug: string, id: string) =>
    request<ChapterDocument>(`/api/documents/${owner}/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(id)}`),
  question: (owner: number, slug: string, id: string) =>
    request<QuestionDocument>(
      `/api/documents/${owner}/${encodeURIComponent(slug)}/questions/${encodeURIComponent(id)}`,
    ),

  /** Every archive file of a subject with its version (offline copies). */
  subjectFiles: (owner: number, slug: string) =>
    request<SubjectFileIndex>(`/api/documents/${owner}/${encodeURIComponent(slug)}/files`),

  /** Sync protocol of the signed-in account (as used by scripts/sync_archive.py). */
  syncStatus: async () => (await request<{ manifest: ArchiveManifest }>('/api/sync/status')).manifest,
  syncPush: (bundle: Blob | null, deletions: string[]) => {
    const form = new FormData();
    if (bundle) form.set('bundle', bundle, 'bundle.zip');
    form.set('deletions', JSON.stringify(deletions));
    return request<{ updatedCount: number; deletedCount: number }>('/api/sync/push', { method: 'POST', body: form });
  },

  admin: {
    users: () => request<{ users: PublicUser[] }>('/admin/api/users'),
    permissions: () => request<{ permissions: PermissionListing[]; users: AdminUser[] }>('/admin/api/permissions'),
    logs: (params: URLSearchParams) =>
      request<{ total: number; logs: LogEntry[] }>(`/admin/api/logs?${params.toString()}`),
    createUser: (payload: Record<string, unknown>) =>
      request<{ success: true; user: PublicUser }>('/admin/api/users', jsonInit('POST', payload)),
    updateUser: (payload: Record<string, unknown>) =>
      request<{ success: true }>('/admin/api/users', jsonInit('PUT', payload)),
    deleteUser: (id: number) => request<{ success: true }>(`/admin/api/users?id=${id}`, { method: 'DELETE' }),
    grant: (payload: Record<string, unknown>) =>
      request<{ success: true }>('/admin/api/permissions', jsonInit('POST', payload)),
    revoke: (id: number) => request<{ success: true }>(`/admin/api/permissions?id=${id}`, { method: 'DELETE' }),
  },
};

/** A file of a subject (figures), addressed by its path relative to the documents that use it. */
export interface MediaRef {
  ownerId: number;
  materiaSlug: string;
  path: string;
}

const MEDIA_ENDPOINT = '/api/media';

/** Path of a subject asset served through the permission-checked media endpoint. */
export function mediaUrl(owner: number, slug: string, relPath: string): string {
  return `${MEDIA_ENDPOINT}?user=${owner}&materia=${encodeURIComponent(slug)}&path=${encodeURIComponent(relPath)}`;
}

/** Inverse of `mediaUrl()`; null for any other URL. */
export function parseMediaUrl(url: string): MediaRef | null {
  if (!url.startsWith(`${MEDIA_ENDPOINT}?`)) return null;
  const params = new URLSearchParams(url.slice(MEDIA_ENDPOINT.length + 1));
  const ownerId = Number.parseInt(params.get('user') ?? '', 10);
  const materiaSlug = params.get('materia') ?? '';
  const path = params.get('path') ?? '';
  return Number.isInteger(ownerId) && ownerId > 0 && materiaSlug && path ? { ownerId, materiaSlug, path } : null;
}
