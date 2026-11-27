import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { OfflineCopy, OfflineProfile } from '../../offline/offline-library';
import type { OfflineServices } from '../../offline/offline-services';
import type { UploadPlan } from '../../offline/subject-upload';
import { formatBytes, formatSyncDate } from './use-offline';

const ACTION_CLASS =
  'sans-ui px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const SECONDARY_ACTION = `${ACTION_CLASS} border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--accent)]`;
const DANGER_ACTION = `${ACTION_CLASS} border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20`;

type UploadState =
  | { step: 'idle' }
  | { step: 'working'; label: string }
  | { step: 'done'; message: string }
  | { step: 'error'; message: string };

const accountLabel = (profile: Pick<OfflineProfile, 'username' | 'server'>) =>
  `${profile.username}@${new URL(profile.server).host}`;

function describeOrigin(copy: OfflineCopy, current: OfflineProfile): string {
  if (copy.profile.key !== current.key) return `Baixada pela conta ${accountLabel(copy.profile)}`;
  const owner = copy.subject.ownerDisplayName || copy.subject.ownerUsername || `usuário ${copy.ownerUserId}`;
  return `Compartilhada com você por ${owner}`;
}

function confirmationText(plan: UploadPlan, copy: OfflineCopy, current: OfflineProfile): string {
  const lines = [`Enviar "${copy.subject.name}" para ${accountLabel(current)}?`, ''];
  if (plan.replacesExisting) {
    lines.push(`Esta conta já tem a matéria "${plan.slug}": ela ficará igual à cópia do aparelho.`);
  }
  lines.push(`${plan.changed.length} arquivo(s) novos ou alterados serão enviados.`);
  if (plan.deletions.length > 0) lines.push(`${plan.deletions.length} arquivo(s) que a cópia não tem serão apagados.`);
  return lines.join('\n');
}

function CopyRow({
  copy,
  services,
  current,
}: {
  copy: OfflineCopy;
  services: OfflineServices;
  current: OfflineProfile;
}) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<UploadState>({ step: 'idle' });
  const busy = state.step === 'working';

  async function upload() {
    try {
      setState({ step: 'working', label: 'Comparando com o servidor…' });
      const plan = await services.uploader.plan(copy);
      if (plan.changed.length === 0 && plan.deletions.length === 0) {
        setState({ step: 'done', message: 'A conta já tem esta matéria igual à cópia.' });
        return;
      }
      if (!window.confirm(confirmationText(plan, copy, current))) {
        setState({ step: 'idle' });
        return;
      }
      setState({ step: 'working', label: `Enviando ${plan.changed.length} arquivo(s)…` });
      const result = await services.uploader.execute(plan);
      setState({
        step: 'done',
        message: `Enviada: ${result.updatedCount} arquivo(s) atualizados, ${result.deletedCount} removidos. Ela já aparece em "Nesta conta".`,
      });
      await queryClient.invalidateQueries({ queryKey: ['subjects'] });
    } catch (err) {
      setState({ step: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <li className="p-4 sm:p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3 shadow-2xs">
      <div className="min-w-0 space-y-1">
        <span className="sans-ui text-[11px] font-mono uppercase tracking-widest text-[var(--accent)] font-semibold block truncate">
          {[copy.subject.code, copy.subject.institution].filter(Boolean).join(' • ')}
        </span>
        <p className="font-serif text-lg font-bold text-[var(--text-primary)] leading-snug">{copy.subject.name}</p>
        <p className="sans-ui text-xs text-[var(--text-secondary)]">
          {describeOrigin(copy, current)}
          {copy.syncedAt ? ` • ${formatSyncDate(copy.syncedAt)} • ${formatBytes(copy.bytes)}` : ''}
        </p>
        {state.step === 'working' && (
          <p className="sans-ui text-xs text-[var(--text-secondary)]" role="status">
            {state.label}
          </p>
        )}
        {state.step === 'done' && (
          <p className="sans-ui text-xs text-emerald-600 dark:text-emerald-400" role="status">
            {state.message}
          </p>
        )}
        {state.step === 'error' && (
          <p className="sans-ui text-xs text-red-600 dark:text-red-400" role="alert">
            {state.message}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={SECONDARY_ACTION} disabled={busy} onClick={() => void upload()}>
          Enviar para esta conta
        </button>
        {copy.profile.key !== current.key && (
          <button
            type="button"
            className={DANGER_ACTION}
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  `Remover a cópia de "${copy.subject.name}" (${accountLabel(copy.profile)}) deste aparelho?`,
                )
              ) {
                void services.downloads.remove(copy);
              }
            }}
          >
            Remover do aparelho
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Copies on the device that are not subjects of the signed-in account (downloaded by another
 * account or server, or shared with the user), which can be sent to the account's archive.
 */
export function UploadCopies({
  copies,
  services,
  current,
}: {
  copies: OfflineCopy[];
  services: OfflineServices;
  current: OfflineProfile;
}) {
  const uploadable = copies.filter(
    (c) => c.syncedAt && !(c.profile.key === current.key && c.ownerUserId === current.userId),
  );
  if (uploadable.length === 0) return null;
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="font-serif text-xl font-bold text-[var(--text-primary)]">Enviar para esta conta</h2>
        <p className="font-serif text-sm text-[var(--text-secondary)] italic">
          Cópias deste aparelho que não são matérias de {accountLabel(current)}. Enviar uma delas cria (ou substitui) a
          matéria no seu archive, como o script de sincronização faz.
        </p>
      </div>
      <ul className="space-y-3">
        {uploadable.map((copy) => (
          <CopyRow
            key={`${copy.profile.key}:${copy.ownerUserId}/${copy.slug}`}
            copy={copy}
            services={services}
            current={current}
          />
        ))}
      </ul>
    </section>
  );
}
