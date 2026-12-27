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
import { AlertCircle, X } from 'lucide-react';
import './CreateProjectDialog.css';

export type CreateProjectDialogProps = {
  onClose: () => void;
  onCreate: (name: string, canvasName: string) => Promise<void>;
};

const DEFAULT_CANVAS_NAME = 'Início';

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

export function CreateProjectDialog({
  onClose,
  onCreate,
}: CreateProjectDialogProps) {
  const titleId = useId();
  const projectNameId = useId();
  const canvasNameId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const projectNameInputRef = useRef<HTMLInputElement>(null);
  const canvasNameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [projectName, setProjectName] = useState('');
  const [canvasName, setCanvasName] = useState(DEFAULT_CANVAS_NAME);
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

    projectNameInputRef.current?.focus();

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

  const trimmedProjectName = projectName.trim();
  const trimmedCanvasName = canvasName.trim();
  const canSubmit = trimmedProjectName.length > 0 && trimmedCanvasName.length > 0;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    if (!trimmedProjectName) {
      setErrorMessage('Informe um nome para o projeto.');
      projectNameInputRef.current?.focus();
      return;
    }

    if (!trimmedCanvasName) {
      setErrorMessage('Informe um nome para o canvas.');
      canvasNameInputRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onCreate(trimmedProjectName, trimmedCanvasName);
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível criar o projeto. Tente novamente.',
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
      className="create-project-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={handleDialogCancel}
      onMouseDown={handleDialogMouseDown}
      onClick={handleDialogClick}
      onKeyDown={handleDialogKeyDown}
    >
      <form className="create-project-dialog__form" autoComplete="off" onSubmit={handleSubmit} noValidate>
        <header className="create-project-dialog__header">
          <h2 id={titleId} className="create-project-dialog__title">
            Novo projeto
          </h2>
          <button
            type="button"
            className="create-project-dialog__icon-btn"
            aria-label="Fechar diálogo"
            title="Fechar diálogo"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="create-project-dialog__fields">
          <div className="create-project-dialog__field">
            <label htmlFor={projectNameId} className="create-project-dialog__label">
              Nome do projeto
            </label>
            <input
              ref={projectNameInputRef}
              id={projectNameId}
              name="project-title"
              type="text"
              className="create-project-dialog__input"
              value={projectName}
              placeholder="Ex.: Lore de Senhor dos Anéis"
              autoComplete="off"
              data-1p-ignore
              data-bwignore="true"
              data-lpignore="true"
              data-form-type="other"
              disabled={isSubmitting}
              aria-invalid={errorMessage !== null && trimmedProjectName.length === 0}
              aria-describedby={errorMessage !== null ? errorId : undefined}
              onChange={(event) => {
                setProjectName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
            />
          </div>

          <div className="create-project-dialog__field">
            <label htmlFor={canvasNameId} className="create-project-dialog__label">
              Nome do canvas
            </label>
            <input
              ref={canvasNameInputRef}
              id={canvasNameId}
              name="canvas-title"
              type="text"
              className="create-project-dialog__input"
              value={canvasName}
              placeholder="Início"
              autoComplete="off"
              data-1p-ignore
              data-bwignore="true"
              data-lpignore="true"
              data-form-type="other"
              disabled={isSubmitting}
              aria-invalid={errorMessage !== null && trimmedCanvasName.length === 0}
              aria-describedby={errorMessage !== null ? errorId : undefined}
              onChange={(event) => {
                setCanvasName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
            />
          </div>
        </div>

        {errorMessage !== null && (
          <p id={errorId} className="create-project-dialog__error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="create-project-dialog__error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="create-project-dialog__actions">
          <button
            type="button"
            className="create-project-dialog__btn"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="create-project-dialog__btn create-project-dialog__btn--primary"
            disabled={!canSubmit || isSubmitting}
            aria-busy={isSubmitting || undefined}
          >
            {isSubmitting ? 'Criando…' : 'Criar projeto'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
