import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import { AlertCircle, Trash2, X } from 'lucide-react';
import { deletionEnabled } from './deletion';
import './WorkspaceManageDialog.css';

export interface DeleteCanvasControlProps {
  canvasName: string;
  onDelete: () => Promise<void>;
  onOpenChange?: (open: boolean) => void;
  enabled?: boolean;
}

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

interface DeleteCanvasDialogProps {
  canvasName: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

function DeleteCanvasDialog({
  canvasName,
  onConfirm,
  onClose,
}: DeleteCanvasDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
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

    cancelBtnRef.current?.focus();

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
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onConfirm();
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível excluir o canvas. Tente novamente.',
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="nx-ws-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onMouseDown={handleDialogMouseDown}
      onClick={handleDialogClick}
      onKeyDown={handleDialogKeyDown}
    >
      <div className="nx-ws-dialog-form">
        <header className="nx-ws-dialog-header">
          <h2 id={titleId} className="nx-ws-dialog-title">
            Excluir canvas
          </h2>
          <button
            type="button"
            className="nx-ws-dialog-icon-btn"
            aria-label="Fechar diálogo"
            title="Fechar diálogo"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div id={descriptionId} className="nx-ws-dialog-impact">
          <p>
            Esta ação remove permanentemente o canvas <strong>{canvasName}</strong> e
            todos os seus cartões, notas, grupos e conexões. Não é possível desfazer.
          </p>
          <p>
            A exclusão é bloqueada se o canvas possuir subcanvases, referências recebidas
            de outros quadros ou se for o último canvas raiz do projeto.
          </p>
        </div>

        {errorMessage !== null && (
          <p id={errorId} className="nx-ws-dialog-error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="nx-ws-dialog-error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="nx-ws-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="nx-ws-dialog-btn"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="nx-ws-dialog-btn nx-ws-dialog-btn-danger"
            disabled={isSubmitting}
            aria-busy={isSubmitting || undefined}
            aria-describedby={errorMessage !== null ? errorId : undefined}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {isSubmitting ? 'Excluindo…' : 'Excluir canvas'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

export function DeleteCanvasControl({
  canvasName,
  onDelete,
  onOpenChange,
  enabled = deletionEnabled,
}: DeleteCanvasControlProps) {
  const [open, setOpen] = useState(false);

  const updateOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    return () => {
      onOpenChange?.(false);
    };
  }, [onOpenChange]);

  const handleConfirm = async () => {
    await onDelete();
    updateOpen(false);
  };

  return (
    <>
      <button
        type="button"
        className="nx-ws-panel-action nx-ws-panel-action-danger"
        disabled={!enabled}
        title={
          enabled
            ? 'Excluir o canvas atual'
            : 'Excluir canvas disponível após validar backup e recuperação'
        }
        onClick={() => updateOpen(true)}
      >
        <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Excluir canvas</span>
      </button>

      {open && enabled && (
        <DeleteCanvasDialog
          canvasName={canvasName}
          onConfirm={handleConfirm}
          onClose={() => updateOpen(false)}
        />
      )}
    </>
  );
}
