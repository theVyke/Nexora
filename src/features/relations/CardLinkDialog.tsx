import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'
import { AlertCircle, Search, X } from 'lucide-react'
import {
  filterLinkTargetOptions,
  type LinkTargetOption,
} from '@/core/domain/cardLinks'
import './relations.css'

export type CardLinkDialogProps = {
  title?: string
  description?: string
  confirmLabel?: string
  options: readonly LinkTargetOption[]
  onConfirm: (target: LinkTargetOption) => Promise<void> | void
  onClose: () => void
}

export function CardLinkDialog({
  title = 'Criar cartão de vínculo',
  description = 'Escolha um cartão ou grupo de destino do projeto pelo tipo, nome e caminho.',
  confirmLabel = 'Criar vínculo',
  options,
  onConfirm,
  onClose,
}: CardLinkDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const searchInputId = useId()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const mountedRef = useRef(true)

  const [query, setQuery] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const filteredOptions = useMemo(
    () => filterLinkTargetOptions(options, query),
    [options, query],
  )

  const selectedOption = useMemo(() => {
    if (!selectedKey) return null
    return (
      filteredOptions.find(
        (option) => `${option.targetKind}:${option.targetId}` === selectedKey,
      ) ?? null
    )
  }, [filteredOptions, selectedKey])

  useEffect(() => {
    mountedRef.current = true
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const dialog = dialogRef.current
    if (dialog) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal()
      } else {
        dialog.setAttribute('open', '')
      }
    }

    searchInputRef.current?.focus()

    return () => {
      mountedRef.current = false
      if (dialog) {
        if (typeof dialog.close === 'function') {
          if (dialog.open) dialog.close()
        } else {
          dialog.removeAttribute('open')
        }
      }
      const previous = previousFocusRef.current
      if (previous && previous.isConnected) {
        previous.focus()
      }
    }
  }, [])

  const handleDialogCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault()
    if (!isSubmitting) onClose()
  }

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (!isSubmitting) onClose()
    }
  }

  const handleChoiceKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const list = event.currentTarget.parentElement
    if (!list) return
    const items = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="option"]'))
    if (items.length === 0) return
    event.preventDefault()
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const nextIndex = (index + delta + items.length) % items.length
    const nextEl = items[nextIndex]
    const nextOption = filteredOptions[nextIndex]
    if (nextEl && nextOption) {
      nextEl.focus()
      setSelectedKey(`${nextOption.targetKind}:${nextOption.targetId}`)
      setErrorMessage(null)
    }
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return
    if (!selectedOption) {
      setErrorMessage('Selecione um cartão de destino.')
      return
    }
    setErrorMessage(null)
    setIsSubmitting(true)
    try {
      await onConfirm(selectedOption)
    } catch (error) {
      if (mountedRef.current) {
        setErrorMessage(
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Não foi possível criar o vínculo.',
        )
      }
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false)
      }
    }
  }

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
            {title}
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
          {description}
        </p>

        <div className="nx-rel-field">
          <label htmlFor={searchInputId} className="nx-rel-label">
            Buscar destino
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
              disabled={isSubmitting}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <div className="nx-rel-choices" role="listbox" aria-label="Destinos disponíveis">
            {filteredOptions.length === 0 ? (
              <p className="nx-rel-empty">Nenhum destino encontrado.</p>
            ) : (
              filteredOptions.map((option, index) => {
                const key = `${option.targetKind}:${option.targetId}`
                const isSelected = selectedKey === key
                const kindLabel = option.targetKind === 'group' ? 'Grupo' : 'Cartão'
                return (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className="nx-rel-choice"
                    data-target-kind={option.targetKind}
                    disabled={isSubmitting}
                    onClick={() => {
                      setSelectedKey(key)
                      setErrorMessage(null)
                    }}
                    onKeyDown={(event) => handleChoiceKeyDown(event, index)}
                  >
                    <span className="nx-rel-choice-name">{option.name}</span>
                    <span className="nx-rel-choice-path">
                      {kindLabel} · {option.path}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>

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
            disabled={!selectedOption || isSubmitting}
          >
            {isSubmitting ? 'Salvando…' : confirmLabel}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
