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
import { AlertCircle, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { normalizeTagName, type WorkspaceTag } from '@/core/domain/canvas';
import './TagsDialog.css';

export interface TagsDialogProps {
  workspaceName: string;
  canvasName: string;
  initialTags: readonly WorkspaceTag[];
  initialSelectedTagIds: readonly string[];
  onSave: (tags: WorkspaceTag[], selectedTagIds: string[]) => Promise<void>;
  onClose: () => void;
}

const TAG_COLORS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '#EF4E03', label: 'Laranja' },
  { value: '#4F46E5', label: 'Índigo' },
  { value: '#2563EB', label: 'Azul' },
  { value: '#0891B2', label: 'Ciano' },
  { value: '#059669', label: 'Verde' },
  { value: '#D97706', label: 'Âmbar' },
  { value: '#DC2626', label: 'Vermelho' },
  { value: '#9333EA', label: 'Violeta' },
];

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

function createTagId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function TagsDialog({
  workspaceName,
  canvasName,
  initialTags,
  initialSelectedTagIds,
  onSave,
  onClose,
}: TagsDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const newTagInputId = useId();
  const errorId = useId();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const mouseDownInsideRef = useRef(false);

  const [tags, setTags] = useState<WorkspaceTag[]>(() =>
    initialTags.map((tag) => ({ ...tag })),
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const validIds = new Set(initialTags.map((tag) => tag.id));
    const unique: string[] = [];
    for (const id of initialSelectedTagIds) {
      if (validIds.has(id) && !unique.includes(id)) {
        unique.push(id);
      }
    }
    return unique;
  });
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_COLORS[0]!.value);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingColor, setEditingColor] = useState(TAG_COLORS[0]!.value);
  const [removedAnyExisting, setRemovedAnyExisting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const initialTagIdsRef = useRef<Set<string>>(new Set(initialTags.map((tag) => tag.id)));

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

    newTagInputRef.current?.focus();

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

  useEffect(() => {
    if (editingTagId) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editingTagId]);

  const requestClose = () => {
    if (!submittingRef.current) {
      onClose();
    }
  };

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (editingTagId) {
      setEditingTagId(null);
      setErrorMessage(null);
      return;
    }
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
    event.stopPropagation();
    event.nativeEvent.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
      if (editingTagId) {
        setEditingTagId(null);
        setErrorMessage(null);
        return;
      }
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

  const handleCreateTag = () => {
    if (submittingRef.current) return;
    const trimmed = newTagName.trim();
    if (!trimmed) {
      setErrorMessage('Informe um nome para a tag.');
      newTagInputRef.current?.focus();
      return;
    }

    const normalized = normalizeTagName(trimmed);
    if (tags.some((tag) => normalizeTagName(tag.name) === normalized)) {
      setErrorMessage('Já existe uma tag com este nome neste projeto.');
      newTagInputRef.current?.focus();
      return;
    }

    const created: WorkspaceTag = {
      id: createTagId(),
      name: trimmed,
      color: newTagColor,
    };

    setTags((previous) => [...previous, created]);
    setSelectedIds((previous) => [...previous, created.id]);
    setNewTagName('');
    setErrorMessage(null);
    newTagInputRef.current?.focus();
  };

  const handleToggleTag = (tagId: string) => {
    if (submittingRef.current) return;
    setErrorMessage(null);
    setSelectedIds((previous) =>
      previous.includes(tagId)
        ? previous.filter((id) => id !== tagId)
        : [...previous, tagId],
    );
  };

  const handleStartRename = (tag: WorkspaceTag) => {
    if (submittingRef.current) return;
    setEditingTagId(tag.id);
    setEditingName(tag.name);
    setEditingColor(tag.color);
    setErrorMessage(null);
  };

  const applyPendingRename = (currentTags: WorkspaceTag[]): WorkspaceTag[] | null => {
    if (!editingTagId) return currentTags;

    const trimmed = editingName.trim();
    if (!trimmed) {
      setErrorMessage('Informe um nome válido para a tag.');
      editInputRef.current?.focus();
      return null;
    }

    const normalized = normalizeTagName(trimmed);
    const duplicate = currentTags.some(
      (tag) => tag.id !== editingTagId && normalizeTagName(tag.name) === normalized,
    );
    if (duplicate) {
      setErrorMessage('Já existe outra tag com este nome neste projeto.');
      editInputRef.current?.focus();
      return null;
    }

    return currentTags.map((tag) =>
      tag.id === editingTagId ? { ...tag, name: trimmed, color: editingColor } : tag,
    );
  };

  const handleConfirmRename = () => {
    if (submittingRef.current || !editingTagId) return;
    const updated = applyPendingRename(tags);
    if (!updated) return;
    setTags(updated);
    setEditingTagId(null);
    setErrorMessage(null);
  };

  const handleRemoveTag = (tagId: string) => {
    if (submittingRef.current) return;
    if (editingTagId === tagId) {
      setEditingTagId(null);
    }
    if (initialTagIdsRef.current.has(tagId)) {
      setRemovedAnyExisting(true);
    }
    setTags((previous) => previous.filter((tag) => tag.id !== tagId));
    setSelectedIds((previous) => previous.filter((id) => id !== tagId));
    setErrorMessage(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;

    const resolvedTags = applyPendingRename(tags);
    if (!resolvedTags) {
      return;
    }

    if (editingTagId) {
      setTags(resolvedTags);
      setEditingTagId(null);
    }

    const validIds = new Set(resolvedTags.map((tag) => tag.id));
    const resolvedSelectedIds = selectedIds.filter((id) => validIds.has(id));

    submittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onSave(resolvedTags, resolvedSelectedIds);
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível salvar as tags. Tente novamente.',
        );
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const appliedCount = selectedIds.length;

  return (
    <dialog
      ref={dialogRef}
      className="nx-tags-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleDialogCancel}
      onMouseDown={handleDialogMouseDown}
      onClick={handleDialogClick}
      onKeyDown={handleDialogKeyDown}
      onKeyUp={(event) => {
        event.stopPropagation();
        event.nativeEvent.stopPropagation();
      }}
    >
      <form className="nx-tags-dialog-form" autoComplete="off" onSubmit={handleSubmit} noValidate>
        <header className="nx-tags-dialog-header">
          <h2 id={titleId} className="nx-tags-dialog-title">
            Tags do projeto
          </h2>
          <button
            type="button"
            className="nx-tags-dialog-icon-btn"
            aria-label="Fechar diálogo de tags"
            title="Fechar"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <p id={descriptionId} className="nx-tags-dialog-desc">
          Crie ou edite as tags de <strong>{workspaceName}</strong> e selecione as que se
          aplicam ao canvas <strong>{canvasName}</strong>.
        </p>

        <div className="nx-tags-create-box">
          <label htmlFor={newTagInputId} className="nx-tags-field-label">
            Nome da tag
          </label>
          <div className="nx-tags-create-row">
            <input
              ref={newTagInputRef}
              id={newTagInputId}
              type="text"
              className="nx-tags-input"
              value={newTagName}
              placeholder="Nome da tag"
              autoComplete="off"
              data-1p-ignore
              data-bwignore="true"
              data-lpignore="true"
              data-form-type="other"
              disabled={isSubmitting}
              aria-invalid={errorMessage !== null}
              aria-describedby={errorMessage !== null ? errorId : undefined}
              onChange={(event) => {
                setNewTagName(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleCreateTag();
                }
              }}
            />
            <button
              type="button"
              className="nx-tags-btn"
              disabled={isSubmitting}
              onClick={handleCreateTag}
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Criar tag</span>
            </button>
          </div>

          <div className="nx-tags-swatches" role="group" aria-label="Cor da nova tag">
            {TAG_COLORS.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                className="nx-tags-swatch"
                aria-label={`Cor ${swatch.label}`}
                aria-pressed={newTagColor === swatch.value}
                title={swatch.label}
                disabled={isSubmitting}
                onClick={() => setNewTagColor(swatch.value)}
              >
                <span
                  className="nx-tags-swatch-dot"
                  style={{ backgroundColor: swatch.value }}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </div>

        <section className="nx-tags-list-section" aria-label="Tags disponíveis no projeto">
          <div className="nx-tags-list-header">
            <span className="nx-tags-field-label">Aplicadas neste canvas</span>
            <span className="nx-tags-list-count">
              {appliedCount} {appliedCount === 1 ? 'selecionada' : 'selecionadas'}
            </span>
          </div>

          {tags.length === 0 ? (
            <p className="nx-tags-empty">
              Nenhuma tag criada neste projeto ainda.
            </p>
          ) : (
            <ul className="nx-tags-list">
              {tags.map((tag) => {
                const isSelected = selectedIds.includes(tag.id);
                const isEditing = editingTagId === tag.id;

                return (
                  <li key={tag.id} className="nx-tags-item">
                    {isEditing ? (
                      <>
                        <div className="nx-tags-edit-row">
                          <input
                            ref={editInputRef}
                            type="text"
                            className="nx-tags-input nx-tags-edit-input"
                            aria-label={`Renomear tag ${tag.name}`}
                            value={editingName}
                            autoComplete="off"
                            data-1p-ignore
                            data-bwignore="true"
                            data-lpignore="true"
                            data-form-type="other"
                            disabled={isSubmitting}
                            onChange={(event) => {
                              setEditingName(event.target.value);
                              if (errorMessage) setErrorMessage(null);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                handleConfirmRename();
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                event.stopPropagation();
                                setEditingTagId(null);
                                setErrorMessage(null);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="nx-tags-dialog-icon-btn"
                            aria-label={`Confirmar novo nome de ${tag.name}`}
                            title="Confirmar"
                            disabled={isSubmitting}
                            onClick={handleConfirmRename}
                          >
                            <Check size={15} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="nx-tags-dialog-icon-btn"
                            aria-label="Cancelar renomeação"
                            title="Cancelar"
                            disabled={isSubmitting}
                            onClick={() => {
                              setEditingTagId(null);
                              setErrorMessage(null);
                            }}
                          >
                            <X size={15} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="nx-tags-swatches" role="group" aria-label={`Cor de ${tag.name}`}>
                          {TAG_COLORS.map((swatch) => (
                            <button
                              key={swatch.value}
                              type="button"
                              className="nx-tags-swatch"
                              aria-label={`Cor ${swatch.label}`}
                              aria-pressed={editingColor === swatch.value}
                              title={swatch.label}
                              disabled={isSubmitting}
                              onClick={() => setEditingColor(swatch.value)}
                            >
                              <span
                                className="nx-tags-swatch-dot"
                                style={{ backgroundColor: swatch.value }}
                                aria-hidden="true"
                              />
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="nx-tags-item-row">
                        <label className="nx-tags-item-check">
                          <input
                            type="checkbox"
                            className="nx-tags-checkbox"
                            checked={isSelected}
                            disabled={isSubmitting}
                            onChange={() => handleToggleTag(tag.id)}
                          />
                          <span
                            className="nx-tags-item-dot"
                            style={{ backgroundColor: tag.color }}
                            aria-hidden="true"
                          />
                          <span className="nx-tags-item-name">{tag.name}</span>
                        </label>

                        <div className="nx-tags-item-actions">
                          <button
                            type="button"
                            className="nx-tags-dialog-icon-btn"
                            aria-label={`Renomear tag ${tag.name}`}
                            title="Renomear tag"
                            disabled={isSubmitting}
                            onClick={() => handleStartRename(tag)}
                          >
                            <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="nx-tags-dialog-icon-btn nx-tags-dialog-icon-btn-danger"
                            aria-label={`Remover tag ${tag.name}`}
                            title="Remover tag"
                            disabled={isSubmitting}
                            onClick={() => handleRemoveTag(tag.id)}
                          >
                            <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {removedAnyExisting && (
          <p className="nx-tags-hint">
            Tags removidas também serão retiradas dos demais canvases deste projeto ao salvar.
          </p>
        )}

        {errorMessage !== null && (
          <p id={errorId} className="nx-tags-dialog-error" role="alert">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="nx-tags-dialog-error-icon"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </p>
        )}

        <footer className="nx-tags-dialog-actions">
          <button
            type="button"
            className="nx-tags-btn"
            disabled={isSubmitting}
            onClick={requestClose}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="nx-tags-btn nx-tags-btn-primary"
            disabled={isSubmitting}
            aria-busy={isSubmitting || undefined}
          >
            {isSubmitting ? 'Salvando…' : 'Salvar tags'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
