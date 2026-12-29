import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react';
import { AlertCircle, Search, X } from 'lucide-react';
import './relations.css';

export type CanvasChoice = {
  id: string;
  name: string;
  path: string;
};

export type CanvasDialogProps = {
  kind: 'subcanvas' | 'reference';
  parent: string;
  choices: CanvasChoice[];
  onConfirm: (nameOrTargetId: string) => Promise<void>;
  onClose: () => void;
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function normalizeQuery(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute('disabled') && element.tabIndex !== -1,
  );
}

export function CanvasDialog({
  kind,
  parent,
  choices,
  onConfirm,
  onClose,
}: CanvasDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const nameInputId = useId();
  const searchInputId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);

  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredChoices = useMemo(() => {
    const normalized = normalizeQuery(query);
    if (!normalized) {
      return choices;
    }
    return choices.filter((choice) => {
      const targetText = `${normalizeQuery(choice.name)} ${normalizeQuery(choice.path)}`;
      return targetText.includes(normalized);
    });
  }, [choices, query]);

  const effectiveSelectedId = useMemo(() => {
    if (!selectedId) {
      return null;
    }
    return filteredChoices.some((choice) => choice.id === selectedId) ? selectedId : null;
  }, [filteredChoices, selectedId]);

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

    if (kind === 'subcanvas') {
      nameInputRef.current?.focus();
    } else {
      searchInputRef.current?.focus();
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

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!isSubmitting) {
      onClose();
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!isSubmitting) {
        onClose();
      }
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

  const handleChoiceKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const list = event.currentTarget.parentElement;
    if (!list) {
      return;
    }
    const options = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    if (options.length === 0) {
      return;
    }
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (index + delta + options.length) % options.length;
    const nextOption = options[nextIndex];
    const nextChoice = filteredChoices[nextIndex];
    if (nextOption && nextChoice) {
      nextOption.focus();
      setSelectedId(nextChoice.id);
      setErrorMessage(null);
    }
  };

  const canConfirm =
    kind === 'subcanvas' ? name.trim().length > 0 : effectiveSelectedId !== null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    let payload: string;
    if (kind === 'subcanvas') {
      const trimmed = name.trim();
      if (!trimmed) {
        setErrorMessage('Informe um nome para o subcanvas.');
        nameInputRef.current?.focus();
        return;
      }
      payload = trimmed;
    } else {
      if (!effectiveSelectedId) {
        setErrorMessage('Selecione um canvas de destino.');
        return;
      }
      payload = effectiveSelectedId;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await onConfirm(payload);
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível concluir a ação. Tente novamente.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const isSubcanvas = kind === 'subcanvas';
  const dialogTitle = isSubcanvas ? 'Criar subcanvas' : 'Vincular canvas';
  const confirmLabel = isSubcanvas ? 'Criar subcanvas' : 'Adicionar vínculo';

  return (
    <dialog
      ref={dialogRef}
      className="nx-rel-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onKeyDown={handleDialogKeyDown}
    >
      <form className="nx-rel-dialog-form" autoComplete="off" onSubmit={handleSubmit} noValidate>
        <header className="nx-rel-header">
          <h2 id={titleId} className="nx-rel-title">
            {dialogTitle}
          </h2>
          <button
            type="button"
            className="nx-rel-icon-btn"
            aria-label="Fechar diálogo"
            title="Fechar diálogo"
            disabled={isSubmitting}
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <p id={descriptionId} className="nx-rel-dialog-desc">
          {isSubcanvas ? (
            <>
              O novo subcanvas será filho de{' '}
              <span className="nx-rel-dialog-parent">{parent}</span> e receberá um cartão
              neste canvas.
            </>
          ) : (
            <>
              Escolha um canvas existente para adicionar um cartão de referência em{' '}
              <span className="nx-rel-dialog-parent">{parent}</span> sem alterar sua
              hierarquia.
            </>
          )}
        </p>

        {isSubcanvas ? (
          <div className="nx-rel-field">
            <label htmlFor={nameInputId} className="nx-rel-label">
              Nome
            </label>
            <input
              ref={nameInputRef}
              id={nameInputId}
              type="text"
              className="nx-rel-input"
              value={name}
              placeholder="Ex.: Armazém da Maré"
              autoComplete="off"
              data-1p-ignore
              data-bwignore="true"
              data-lpignore="true"
              data-form-type="other"
              disabled={isSubmitting}
              aria-invalid={errorMessage !== null}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
            />
          </div>
        ) : (
          <div className="nx-rel-field">
            <label htmlFor={searchInputId} className="nx-rel-label">
              Buscar canvas
            </label>
            <div className="nx-rel-search-wrap">
              <span className="nx-rel-search-icon" aria-hidden="true">
                <Search size={16} strokeWidth={1.5} />
              </span>
              <input
                ref={searchInputRef}
                id={searchInputId}
                type="search"
                className="nx-rel-input nx-rel-search-input"
                value={query}
                placeholder="Filtrar por nome ou caminho…"
                autoComplete="off"
                data-1p-ignore
                data-bwignore="true"
                data-lpignore="true"
                data-form-type="other"
                disabled={isSubmitting}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            <div
              className="nx-rel-choices"
              role="listbox"
              aria-label="Canvases disponíveis"
            >
              {filteredChoices.length === 0 ? (
                <p className="nx-rel-empty">Nenhum canvas encontrado.</p>
              ) : (
                filteredChoices.map((choice, index) => {
                  const isSelected = effectiveSelectedId === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className="nx-rel-choice"
                      disabled={isSubmitting}
                      onClick={() => {
                        setSelectedId(choice.id);
                        setErrorMessage(null);
                      }}
                      onKeyDown={(event) => handleChoiceKeyDown(event, index)}
                    >
                      <span className="nx-rel-choice-name">{choice.name}</span>
                      <span className="nx-rel-choice-path">{choice.path}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {errorMessage !== null && (
          <p className="nx-rel-error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="nx-rel-error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="nx-rel-dialog-actions">
          <button
            type="button"
            className="nx-rel-btn"
            disabled={isSubmitting}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="nx-rel-btn nx-rel-btn-primary"
            disabled={!canConfirm || isSubmitting}
          >
            {isSubmitting ? 'Salvando…' : confirmLabel}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
