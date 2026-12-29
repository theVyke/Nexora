import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';
import { AlertCircle, AlertTriangle, X } from 'lucide-react';
import type { DataRepository } from '../../core/repositories/data-repository';
import { openNexoraRepository } from '../../infrastructure/database/dexie/dexie-repository';
import './DeleteProjectDialog.css';

export type DeleteProjectDialogProps = {
  id: string;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
};

type WorkspaceDeleterRepository = DataRepository & {
  deleteWorkspace: (id: string, confirmedName: string) => Promise<void>;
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

export function DeleteProjectDialog({
  id,
  name,
  onClose,
  onDeleted,
}: DeleteProjectDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const confirmNameId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [typedName, setTypedName] = useState('');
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

    confirmInputRef.current?.focus();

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

  const isConfirmed = typedName === name;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    if (!isConfirmed) {
      setErrorMessage('Digite exatamente o nome do projeto para confirmar a exclusão.');
      confirmInputRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const repository = (await openNexoraRepository()) as WorkspaceDeleterRepository;
      try {
        await repository.deleteWorkspace(id, typedName);
      } finally {
        repository.close();
      }

      onDeleted();
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível excluir o projeto. Tente novamente.',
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
      className="delete-project-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onMouseDown={handleDialogMouseDown}
      onClick={handleDialogClick}
      onKeyDown={handleDialogKeyDown}
    >
      <form className="delete-project-dialog__form" autoComplete="off" onSubmit={handleSubmit} noValidate>
        <header className="delete-project-dialog__header">
          <h2 id={titleId} className="delete-project-dialog__title">
            Excluir projeto
          </h2>
          <button
            type="button"
            className="delete-project-dialog__icon-btn"
            aria-label="Fechar diálogo"
            title="Fechar diálogo"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="delete-project-dialog__body">
          <p id={descriptionId} className="delete-project-dialog__impact">
            Você está prestes a excluir permanentemente o projeto{' '}
            <strong className="delete-project-dialog__project-name">{name}</strong>. Todos os
            canvases, subcanvases, notas, conexões, grupos e vínculos deste projeto serão
            removidos e não poderão ser recuperados.
          </p>

          <div className="delete-project-dialog__warning" role="note">
            <AlertTriangle
              size={16}
              strokeWidth={1.5}
              className="delete-project-dialog__warning-icon"
              aria-hidden="true"
            />
            <p className="delete-project-dialog__warning-text">
              Os dados do Nexora ficam salvos apenas neste navegador. Antes de excluir, faça um
              backup exportando o projeto caso queira manter uma cópia.
            </p>
          </div>

          <div className="delete-project-dialog__field">
            <label htmlFor={confirmNameId} className="delete-project-dialog__label">
              Digite{' '}
              <strong className="delete-project-dialog__project-name">{name}</strong> para
              confirmar
            </label>
            <input
              ref={confirmInputRef}
              id={confirmNameId}
              name="confirmProjectName"
              type="text"
              className="delete-project-dialog__input"
              value={typedName}
              placeholder={name}
              autoComplete="off"
              data-1p-ignore
              data-bwignore="true"
              data-lpignore="true"
              data-form-type="other"
              spellCheck={false}
              required
              disabled={isSubmitting}
              aria-invalid={errorMessage !== null && !isConfirmed}
              aria-describedby={errorMessage !== null ? errorId : descriptionId}
              onChange={(event) => {
                setTypedName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
            />
          </div>
        </div>

        {errorMessage !== null && (
          <p id={errorId} className="delete-project-dialog__error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="delete-project-dialog__error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="delete-project-dialog__actions">
          <button
            type="button"
            className="delete-project-dialog__btn"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="delete-project-dialog__btn delete-project-dialog__btn--danger"
            disabled={!isConfirmed || isSubmitting}
            aria-busy={isSubmitting || undefined}
          >
            {isSubmitting ? 'Excluindo…' : 'Excluir projeto'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
