import { useEffect, useId, useRef } from 'react'

export type ConfirmImageBatchDialogProps = {
  count: number
  source: 'local' | 'web'
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmImageBatchDialog({
  count,
  source,
  onConfirm,
  onCancel,
}: ConfirmImageBatchDialogProps) {
  const titleId = useId()
  const descId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
      return
    }
    if (event.key === 'Tab') {
      const focusable = [cancelRef.current, confirmRef.current].filter(
        (el): el is HTMLButtonElement => el !== null,
      )
      if (focusable.length === 0) {
        return
      }
      const currentIndex = focusable.indexOf(document.activeElement as HTMLButtonElement)
      event.preventDefault()
      if (event.shiftKey) {
        focusable[currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1]?.focus()
      } else {
        focusable[currentIndex === -1 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1]?.focus()
      }
    }
  }

  return (
    <div
      className="nexora-dialog-backdrop"
      role="presentation"
      onClick={onCancel}
      onKeyDown={handleKeyDown}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="nexora-dialog"
        data-testid="confirm-image-batch-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="nexora-dialog-title">
          Importar {count} imagens?
        </h2>
        <p id={descId} className="nexora-dialog-body">
          Você está prestes a importar <strong>{count} imagens</strong>{' '}
          {source === 'web' ? 'arrastadas da web' : 'locais'} de uma vez. Os cartões serão criados
          em cascata a partir do cursor, preservando a proporção original. Se cancelar, nenhum
          cartão ou arquivo será salvo.
        </p>

        <div className="nexora-dialog-actions">
          <button
            ref={cancelRef}
            type="button"
            className="nexora-btn nexora-btn-secondary"
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="nexora-btn nexora-btn-primary"
            onClick={onConfirm}
          >
            Importar {count} imagens
          </button>
        </div>
      </div>
    </div>
  )
}

export type RemoteImageErrorDialogProps = {
  message: string
  onChooseLocal: () => void
  onClose: () => void
}

export function RemoteImageErrorDialog({
  message,
  onChooseLocal,
  onClose,
}: RemoteImageErrorDialogProps) {
  const titleId = useId()
  const descId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const localRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    localRef.current?.focus()
  }, [])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key === 'Tab') {
      const focusable = [closeRef.current, localRef.current].filter(
        (el): el is HTMLButtonElement => el !== null,
      )
      if (focusable.length === 0) {
        return
      }
      const currentIndex = focusable.indexOf(document.activeElement as HTMLButtonElement)
      event.preventDefault()
      if (event.shiftKey) {
        focusable[currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1]?.focus()
      } else {
        focusable[currentIndex === -1 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1]?.focus()
      }
    }
  }

  return (
    <div
      className="nexora-dialog-backdrop"
      role="presentation"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="nexora-dialog"
        data-testid="remote-image-error-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="nexora-dialog-title">
          Não foi possível importar da web
        </h2>
        <p id={descId} className="nexora-dialog-body">
          {message}
        </p>

        <div className="nexora-dialog-actions">
          <button
            ref={closeRef}
            type="button"
            className="nexora-btn nexora-btn-secondary"
            onClick={onClose}
          >
            Fechar
          </button>
          <button
            ref={localRef}
            type="button"
            className="nexora-btn nexora-btn-primary"
            onClick={onChooseLocal}
          >
            Escolher arquivo local
          </button>
        </div>
      </div>
    </div>
  )
}
