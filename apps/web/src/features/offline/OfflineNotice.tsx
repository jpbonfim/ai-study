import { useOnline } from '../../lib/connectivity';
import { offlineServices } from '../../offline/offline-services';

/** Banner shown in the app while the device has no connection. */
export function OfflineNotice() {
  const online = useOnline();
  if (online || !offlineServices()) return null;
  return (
    <div
      role="status"
      className="sans-ui p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs leading-relaxed"
    >
      Sem conexão: mostrando as matérias baixadas neste aparelho.
    </div>
  );
}
