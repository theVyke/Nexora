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
import './WorkspaceManageDialog.css';

export type WorkspaceManageDialogKind =
  | 'create-root'
  | 'rename-workspace'
  | 'rename-canvas';

export interface WorkspaceManageDialogProps {
  kind: WorkspaceManageDialogKind;
  workspaceName: string;
  initialValue?: string;
  onConfirm: (value: string) => Promise<void>;
  onClose: () => void;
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

const DIALOG_COPY: Record<
  WorkspaceManageDialogKind,
  {
    title: string;
    label: string;
    placeholder: string;
    confirmLabel: string;
    busyLabel: string;
    emptyError: string;
    fallbackError: string;
  }
> = {
  'create-root': {
    title: 'Novo canvas principal',
    label: 'Nome do canvas',
    placeholder: 'Ex.: Mapa principal',
    confirmLabel: 'Criar canvas',
    busyLabel: 'Criando…',
    emptyError: 'Informe um nome para o canvas.',
    fallbackError: 'Não foi possível criar o canvas. Tente novamente.',
  },
  'rename-workspace': {
    title: 'Renomear projeto',
    label: 'Nome do projeto',
    placeholder: 'Ex.: Atlas',
    confirmLabel: 'Salvar nome',
    busyLabel: 'Salvando…',
    emptyError: 'Informe um nome para o projeto.',
    fallbackError: 'Não foi possível renomear o projeto. Tente novamente.',
  },
  'rename-canvas': {
    title: 'Renomear canvas',
    label: 'Nome do canvas',
    placeholder: 'Ex.: Início',
    confirmLabel: 'Salvar nome',
    busyLabel: 'Salvando…',
    emptyError: 'Informe um nome para o canvas.',
    fallbackError: 'Não foi possível renomear o canvas. Tente novamente.',
  },
};

export function WorkspaceManageDialog({
  kind,
  workspaceName,
  initialValue = '',
  onConfirm,
  onClose,
}: WorkspaceManageDialogProps) {
  const copy = DIALOG_COPY[kind];
  const titleId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [value, setValue] = useState(initialValue);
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

    const input = inputRef.current;
    if (input) {
      input.focus();
      if (kind !== 'create-root') {
        input.select();
      }
    }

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
  }, [kind]);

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

  const trimmedValue = value.trim();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    if (!trimmedValue) {
      setErrorMessage(copy.emptyError);
      inputRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onConfirm(trimmedValue);
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : copy.fallbackError,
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
      <form className="nx-ws-dialog-form" autoComplete="off" onSubmit={handleSubmit} noValidate>
        <header className="nx-ws-dialog-header">
          <h2 id={titleId} className="nx-ws-dialog-title">
            {copy.title}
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

        {kind === 'create-root' ? (
          <div id={descriptionId} className="nx-ws-dialog-field">
            <p className="nx-ws-dialog-desc">
              Projeto: <strong>{workspaceName}</strong> · Canvas pai:{' '}
              <strong>Nenhum (raiz do projeto)</strong>
            </p>
            <p className="nx-ws-dialog-desc">
              Cria um canvas independente no nível principal, sem alterar o conteúdo existente.
              Para criar um filho dentro de um canvas, use <strong>Criar subcanvas</strong>; para
              apontar para um canvas existente, use <strong>Vincular canvas</strong>.
            </p>
          </div>
        ) : (
          <p id={descriptionId} className="nx-ws-dialog-desc">
            {kind === 'rename-workspace' && (
              <>Atualiza o nome do projeto na barra superior, na navegação e nos caminhos.</>
            )}
            {kind === 'rename-canvas' && (
              <>Atualiza o nome deste canvas na árvore, no caminho e nos cartões vinculados.</>
            )}
          </p>
        )}

        <div className="nx-ws-dialog-field">
          <label htmlFor={inputId} className="nx-ws-dialog-label">
            {copy.label}
          </label>
          <input
            ref={inputRef}
            id={inputId}
            name="title"
            type="text"
            className="nx-ws-dialog-input"
            value={value}
            placeholder={copy.placeholder}
            autoComplete="off"
            data-1p-ignore
            data-bwignore="true"
            data-lpignore="true"
            data-form-type="other"
            disabled={isSubmitting}
            aria-invalid={errorMessage !== null}
            aria-describedby={errorMessage !== null ? errorId : undefined}
            onChange={(event) => {
              setValue(event.target.value);
              if (errorMessage) {
                setErrorMessage(null);
              }
            }}
          />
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
            type="button"
            className="nx-ws-dialog-btn"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="nx-ws-dialog-btn nx-ws-dialog-btn-primary"
            disabled={isSubmitting}
            aria-busy={isSubmitting || undefined}
          >
            {isSubmitting ? copy.busyLabel : copy.confirmLabel}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
