import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import { AlertCircle, CopyPlus, FileJson, X } from 'lucide-react';
import type { BackupPreviewInfo } from './workspaceTransfer';
import { getErrorMessage } from './workspaceTransfer';

export type PendingImportFile = {
  fileName: string;
  json: string;
  preview: BackupPreviewInfo;
};

export type ImportProjectDialogProps = {
  pending: PendingImportFile;
  onClose: () => void;
  onConfirm: (json: string) => Promise<void>;
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute('disabled') && element.tabIndex !== -1,
  );
}

export function ImportProjectDialog({
  pending,
  onClose,
  onConfirm,
}: ImportProjectDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialog = dialogRef.current;
    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) {
          dialog.showModal();
        }
      } else {
        dialog.setAttribute('open', '');
      }
    }

    confirmButtonRef.current?.focus();

    return () => {
      mountedRef.current = false;
      if (dialog) {
        if (typeof dialog.close === 'function') {
          if (dialog.open) {
            dialog.close();
          }
        } else {
          dialog.removeAttribute('open');
        }
      }
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  const requestClose = () => {
    if (!submittingRef.current) {
      onClose();
    }
  };

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    requestClose();
  };

  const handleDialogMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    mouseDownInsideRef.current = event.target !== dialogRef.current;
  };

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    const startedInside = mouseDownInsideRef.current;
    mouseDownInsideRef.current = false;
    if (!startedInside && event.target === dialogRef.current) {
      requestClose();
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      requestClose();
      return;
    }

    if (event.key !== 'Tab') {
      return;
    }

    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const focusables = getFocusableElements(dialog);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }

    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleConfirm = async () => {
    if (submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setIsImporting(true);
    setErrorMessage(null);

    try {
      await onConfirm(pending.json);
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          getErrorMessage(
            error,
            'Não foi possível importar o projeto. Verifique se o arquivo JSON está íntegro e compatível.',
          ),
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsImporting(false);
      }
    }
  };

  const { preview } = pending;

  return (
    <dialog
      ref={dialogRef}
      className="import-project-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onMouseDown={handleDialogMouseDown}
      onClick={handleDialogClick}
      onKeyDown={handleDialogKeyDown}
    >
      <div className="import-project-dialog__body">
        <header className="import-project-dialog__header">
          <h2 id={titleId} className="import-project-dialog__title">
            Importar projeto como nova cópia
          </h2>
          <button
            type="button"
            className="import-project-dialog__icon-btn"
            aria-label="Fechar diálogo"
            title="Fechar diálogo"
            disabled={isImporting}
            onClick={requestClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="import-project-dialog__summary">
          <div className="import-project-dialog__file">
            <FileJson size={18} strokeWidth={1.5} aria-hidden="true" />
            <div className="import-project-dialog__file-meta">
              <strong>{pending.fileName}</strong>
              {preview.workspaceName ? (
                <span>
                  Projeto no backup: {preview.workspaceName}
                  {preview.canvasCount !== null
                    ? ` · ${preview.canvasCount} ${preview.canvasCount === 1 ? 'canvas' : 'canvases'}`
                    : ''}
                </span>
              ) : (
                <span>O conteúdo do arquivo será validado antes de gravar.</span>
              )}
            </div>
          </div>

          <p id={descriptionId} className="import-project-dialog__notice">
            <CopyPlus size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>
              Este backup será importado sempre como uma <strong>nova cópia</strong>. Nenhum
              projeto existente será substituído ou removido.
            </span>
          </p>
        </div>

        {errorMessage !== null && (
          <p id={errorId} className="import-project-dialog__error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="import-project-dialog__error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="import-project-dialog__actions">
          <button
            type="button"
            className="import-project-dialog__btn"
            disabled={isImporting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            className="import-project-dialog__btn import-project-dialog__btn--primary"
            disabled={isImporting}
            aria-busy={isImporting || undefined}
            aria-describedby={errorMessage !== null ? errorId : undefined}
            onClick={handleConfirm}
          >
            {isImporting ? 'Importando…' : 'Importar como cópia'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
