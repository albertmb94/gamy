import { useStore } from '../store/useStore';
import { cn } from '../utils/cn';
import type { DbStatus } from '../types';

const STATUS: Record<DbStatus, { label: string; dot: string }> = {
  connected: { label: 'Conectado', dot: 'bg-green-600' },
  reconnecting: { label: 'Reconectando', dot: 'bg-orange-500 animate-pulse' },
  local: { label: 'Sin nube', dot: 'bg-sky-600' },
  disconnected: { label: 'Sin conexión', dot: 'bg-neutral-500' },
};

/** Estado de la nube. El sondeo que lo alimenta vive en App. */
export function SyncStatus() {
  const dbStatus = useStore((s) => s.dbStatus);
  const pending = useStore((s) => s.pendingSyncQueue.length);
  const syncPendingItems = useStore((s) => s.syncPendingItems);
  const { label, dot } = STATUS[dbStatus];

  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
      <span className={cn('h-2.5 w-2.5 rounded-full', dot)} role="img" aria-label={label} title={label} />
      {dbStatus !== 'connected' && <span aria-hidden>{label}</span>}
      {dbStatus !== 'local' && pending > 0 && (
        <button onClick={syncPendingItems} className="underline underline-offset-2" title="Subir los cambios pendientes">
          {pending} sin subir
        </button>
      )}
    </span>
  );
}
