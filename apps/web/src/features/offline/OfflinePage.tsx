import type { SessionInfo, SubjectView } from '@ai-study/server/api-types';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { HeaderActions } from '../../components/HeaderActions';
import { subjectsQueryOptions } from '../../content/queries';
import { usePageChrome } from '../../lib/page-chrome';
import { offlineKey } from '../../offline/offline-downloads';
import type { OfflineSubjectEntry } from '../../offline/offline-library';
import { offlineServices } from '../../offline/offline-services';
import { OfflineNotice } from './OfflineNotice';
import { UploadCopies } from './UploadCopies';
import {
  formatBytes,
  formatSyncDate,
  useAllCopies,
  useDownloadStatuses,
  useOfflineEntries,
  useOfflineSubject,
} from './use-offline';

const ACTION_CLASS =
  'sans-ui px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const PRIMARY_ACTION = `${ACTION_CLASS} border-[var(--accent)] bg-[var(--accent)] text-white dark:text-black hover:opacity-90`;
const SECONDARY_ACTION = `${ACTION_CLASS} border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--accent)]`;
const DANGER_ACTION = `${ACTION_CLASS} border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20`;

function SubjectRow({ subject }: { subject: SubjectView }) {
  const offline = useOfflineSubject(subject);
  if (!offline) return null;
  const { services, entry, status } = offline;
  const downloading = status?.state === 'downloading';
  const downloaded = Boolean(entry?.syncedAt);

  let detail: string;
  if (status?.state === 'downloading') {
    const { done, total } = status.progress;
    detail = total > 0 ? `Baixando… ${done} de ${total} arquivos` : 'Preparando download…';
  } else if (entry?.syncedAt) {
    detail = `Atualizada em ${formatSyncDate(entry.syncedAt)} • ${formatBytes(entry.bytes)}`;
  } else if (entry) {
    detail = 'Download incompleto: toque em Baixar para continuar.';
  } else {
    detail = 'Não baixada';
  }

  return (
    <li className="p-4 sm:p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3 shadow-2xs">
      <div className="min-w-0 space-y-1">
        <span className="sans-ui text-[11px] font-mono uppercase tracking-widest text-[var(--accent)] font-semibold block truncate">
          {[subject.code, subject.institution].filter(Boolean).join(' • ')}
        </span>
        <Link
          to={`/${subject.slug}${subject.isShared ? `?owner=${subject.ownerUserId}` : ''}`}
          className="font-serif text-lg font-bold text-[var(--text-primary)] hover:text-[var(--accent)] leading-snug block"
        >
          {subject.name}
        </Link>
        <p className="sans-ui text-xs text-[var(--text-secondary)]">{detail}</p>
        {status?.state === 'error' && (
          <p className="sans-ui text-xs text-red-600 dark:text-red-400" role="alert">
            {status.message}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={downloaded ? SECONDARY_ACTION : PRIMARY_ACTION}
          disabled={downloading}
          onClick={() => void services.downloads.download(subject)}
        >
          {downloaded ? 'Atualizar' : 'Baixar'}
        </button>
        {entry && (
          <button
            type="button"
            className={DANGER_ACTION}
            disabled={downloading}
            onClick={() => {
              if (window.confirm(`Remover a cópia offline de "${subject.name}" deste aparelho?`)) {
                const profile = services.currentProfile();
                if (profile) void services.downloads.remove({ ...subject, profile });
              }
            }}
          >
            Remover
          </button>
        )}
      </div>
    </li>
  );
}

/** Downloads, one at a time, the account's subjects that have no complete copy on the device. */
function DownloadAllButton({ listed, entries }: { listed: SubjectView[]; entries: OfflineSubjectEntry[] }) {
  const services = offlineServices();
  const statuses = useDownloadStatuses();
  if (!services) return null;
  const downloadedKeys = new Set(entries.filter((e) => e.syncedAt).map(offlineKey));
  const pending = listed.filter((s) => !downloadedKeys.has(offlineKey(s)));
  if (pending.length === 0) return null;
  const busy = Object.values(statuses).some((status) => status.state === 'downloading');

  return (
    <button
      type="button"
      className={PRIMARY_ACTION}
      disabled={busy}
      onClick={() => void services.downloads.downloadAll(pending)}
    >
      {busy ? 'Baixando…' : `Baixar todas (${pending.length})`}
    </button>
  );
}

/** Subjects the user can download, plus copies on the device the server no longer lists. */
function mergeSubjects(listed: SubjectView[], entries: OfflineSubjectEntry[]): SubjectView[] {
  const keys = new Set(listed.map(offlineKey));
  return [...listed, ...entries.filter((e) => !keys.has(offlineKey(e))).map((e) => e.subject)];
}

/** Android app: downloads subjects for offline reading and manages the copies on the device. */
export function OfflinePage({ session }: { session: SessionInfo }) {
  usePageChrome(
    'Matérias Offline | Biblioteca Acadêmica',
    'min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors duration-200 py-10 px-4 sm:px-8',
  );
  const subjectsQuery = useQuery(subjectsQueryOptions());
  const entries = useOfflineEntries();
  const listed = useMemo(
    () => (subjectsQuery.data ? [...subjectsQuery.data.own, ...subjectsQuery.data.shared] : []),
    [subjectsQuery.data],
  );
  const subjects = useMemo(() => mergeSubjects(listed, entries), [listed, entries]);
  const allCopies = useAllCopies();
  const services = offlineServices();
  const profile = services?.currentProfile() ?? null;
  const usedBytes = allCopies.reduce((sum, e) => sum + e.bytes, 0);

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <header className="flex items-center justify-between pb-6 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <div className="sans-ui flex items-center gap-2 text-xs">
            <Link to="/" className="text-[var(--accent)] hover:underline flex items-center gap-1 font-semibold">
              &larr; Voltar à Biblioteca
            </Link>
            <span className="text-[var(--text-muted)]">•</span>
            <span className="text-[var(--text-secondary)] font-mono truncate">
              {profile ? `${profile.username}@${new URL(profile.server).host}` : `@${session.user.username}`}
            </span>
          </div>
          <h1 className="font-serif text-3xl font-bold text-[var(--text-primary)]">Matérias Offline</h1>
        </div>
        <HeaderActions />
      </header>

      <OfflineNotice />

      <p className="font-serif text-sm text-[var(--text-secondary)] italic">
        Matérias baixadas abrem sem internet, com resumos, questões e figuras. Elas são atualizadas sozinhas quando o
        app abre conectado, ou pelo botão Atualizar. Espaço usado neste aparelho (todas as contas):{' '}
        {formatBytes(usedBytes)}. Para usar outra conta ou servidor, saia em{' '}
        <Link to="/conta" className="text-[var(--accent)] not-italic font-semibold hover:underline">
          Minha Conta
        </Link>
        ; as cópias continuam no aparelho.
      </p>

      <div className="flex items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-bold text-[var(--text-primary)]">Nesta conta</h2>
        <DownloadAllButton listed={listed} entries={entries} />
      </div>

      {subjectsQuery.isPending && entries.length === 0 ? (
        <p className="sans-ui text-sm text-[var(--text-muted)]">Carregando matérias…</p>
      ) : subjects.length === 0 ? (
        <p className="sans-ui text-sm text-[var(--text-muted)]">
          {subjectsQuery.error ? 'Sem conexão e nenhuma matéria baixada.' : 'Nenhuma matéria cadastrada.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {subjects.map((subject) => (
            <SubjectRow key={offlineKey(subject)} subject={subject} />
          ))}
        </ul>
      )}

      {services && profile && <UploadCopies copies={allCopies} services={services} current={profile} />}
    </div>
  );
}
