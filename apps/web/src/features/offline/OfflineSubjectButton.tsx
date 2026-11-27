import type { SubjectView } from '@ai-study/server/api-types';
import { Link } from 'react-router';
import { useOfflineSubject } from './use-offline';

const BUTTON_CLASS =
  'sans-ui inline-flex items-center justify-center gap-1 p-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] hover:border-[var(--accent)] transition-all shrink-0 cursor-pointer shadow-xs text-[10px] font-mono';

/**
 * Sidebar button of the app: downloads the subject for offline reading, shows the progress, and
 * once downloaded leads to the downloads page (update / remove).
 */
export function OfflineSubjectButton({ subject }: { subject: SubjectView }) {
  const offline = useOfflineSubject(subject);
  if (!offline) return null;
  const { services, entry, status } = offline;

  if (status?.state === 'downloading') {
    const { done, total } = status.progress;
    return (
      <span className={BUTTON_CLASS} role="status" title="Baixando para uso offline">
        {total > 0 ? `${Math.round((done / total) * 100)}%` : '…'}
      </span>
    );
  }

  if (entry?.syncedAt && status?.state !== 'error') {
    return (
      <Link
        to="/offline"
        className={`${BUTTON_CLASS} text-emerald-600 dark:text-emerald-400`}
        title="Disponível offline"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
        </svg>
        <span className="sr-only">Disponível offline</span>
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={BUTTON_CLASS}
      title={status?.state === 'error' ? status.message : `Baixar ${subject.name} para usar offline`}
      aria-label={`Baixar ${subject.name} para usar offline`}
      onClick={() => void services.downloads.download(subject)}
    >
      <svg
        className={`w-4 h-4${status?.state === 'error' ? ' text-red-500' : ''}`}
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
        />
      </svg>
    </button>
  );
}
