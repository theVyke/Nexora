import { useEffect, useState } from 'react';
import { AlertTriangle, HardDrive, ShieldAlert, ShieldCheck } from 'lucide-react';

type StorageEstimateState =
  | { kind: 'loading' }
  | { kind: 'available'; freeBytes: number; usageBytes: number; quotaBytes: number }
  | { kind: 'unavailable' };

type PersistState =
  | 'checking'
  | 'persisted'
  | 'promptable'
  | 'requesting'
  | 'denied'
  | 'unsupported'
  | 'error';

const numberFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${numberFormat.format(value)} ${units[unitIndex]}`;
}

export function StorageStatusBar() {
  const [estimate, setEstimate] = useState<StorageEstimateState>({ kind: 'loading' });
  const [persistState, setPersistState] = useState<PersistState>('checking');

  useEffect(() => {
    let active = true;
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;

    if (storage && typeof storage.estimate === 'function') {
      storage
        .estimate()
        .then((result) => {
          if (!active) return;
          const quota = result?.quota;
          const usage = result?.usage ?? 0;
          if (
            typeof quota === 'number' &&
            Number.isFinite(quota) &&
            quota > 0 &&
            typeof usage === 'number' &&
            Number.isFinite(usage) &&
            usage >= 0
          ) {
            setEstimate({
              kind: 'available',
              freeBytes: Math.max(0, quota - usage),
              usageBytes: usage,
              quotaBytes: quota,
            });
          } else {
            setEstimate({ kind: 'unavailable' });
          }
        })
        .catch(() => {
          if (active) setEstimate({ kind: 'unavailable' });
        });
    } else {
      setEstimate({ kind: 'unavailable' });
    }

    if (storage && typeof storage.persist === 'function') {
      if (typeof storage.persisted === 'function') {
        storage
          .persisted()
          .then((isPersisted) => {
            if (!active) return;
            setPersistState(isPersisted ? 'persisted' : 'promptable');
          })
          .catch(() => {
            if (active) setPersistState('promptable');
          });
      } else {
        setPersistState('promptable');
      }
    } else {
      setPersistState('unsupported');
    }

    return () => {
      active = false;
    };
  }, []);

  const handleRequestPersist = async () => {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage || typeof storage.persist !== 'function') {
      setPersistState('unsupported');
      return;
    }

    setPersistState('requesting');
    try {
      const granted = await storage.persist();
      setPersistState(granted ? 'persisted' : 'denied');
    } catch {
      setPersistState('error');
    }
  };

  return (
    <footer className="project-dashboard__footer project-dashboard__footer--storage" aria-label="Armazenamento local">
      <div className="storage-status__main">
        <div className="storage-status__risk">
          <HardDrive size={16} strokeWidth={1.5} aria-hidden="true" />
          <p>
            Os dados ficam salvos apenas neste navegador e podem ser perdidos se você limpar os
            dados do site ou se o sistema liberar espaço. Exporte backups em JSON regularmente.
          </p>
        </div>

        <div className="storage-status__meta">
          <span className="storage-status__space">
            {estimate.kind === 'loading'
              ? 'Verificando espaço disponível…'
              : estimate.kind === 'available'
                ? `Espaço livre estimado: ${formatStorageBytes(estimate.freeBytes)} (${formatStorageBytes(estimate.usageBytes)} em uso de ${formatStorageBytes(estimate.quotaBytes)})`
                : 'Espaço disponível não informado pelo navegador.'}
          </span>

          <div className="storage-status__persist">
            {persistState === 'persisted' && (
              <span className="storage-status__badge storage-status__badge--ok" role="status">
                <ShieldCheck size={15} strokeWidth={1.5} aria-hidden="true" />
                Armazenamento persistente ativo
              </span>
            )}

            {(persistState === 'promptable' || persistState === 'requesting') && (
              <button
                type="button"
                className="storage-status__action"
                disabled={persistState === 'requesting'}
                aria-busy={persistState === 'requesting' || undefined}
                onClick={handleRequestPersist}
              >
                <ShieldAlert size={15} strokeWidth={1.5} aria-hidden="true" />
                {persistState === 'requesting'
                  ? 'Solicitando persistência…'
                  : 'Solicitar armazenamento persistente'}
              </button>
            )}

            {persistState === 'unsupported' && (
              <span className="storage-status__note">
                Armazenamento persistente não suportado neste navegador.
              </span>
            )}

            {(persistState === 'denied' || persistState === 'error') && (
              <div className="storage-status__denied" role="alert">
                <AlertTriangle size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {persistState === 'denied'
                    ? 'O navegador recusou o armazenamento persistente. Mantenha backups em JSON para evitar perda de dados.'
                    : 'Não foi possível solicitar armazenamento persistente neste navegador.'}
                </span>
                <button
                  type="button"
                  className="storage-status__retry"
                  onClick={handleRequestPersist}
                >
                  Tentar novamente
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
