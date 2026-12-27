import { useEffect, useId, useRef, useState } from 'react'
import type { DeletableNodeRecord } from '../cardActions'
import { getNodeLabel } from '../types'
import './ConfirmDeleteCardDialog.css'

export type ConfirmDeleteCardDialogProps = {
  node: DeletableNodeRecord
  incidentEdgeCount: number
  onConfirm: (dontAskAgain: boolean) => void
  onCancel: () => void
}

export function ConfirmDeleteCardDialog({
  node,
  incidentEdgeCount,
  onConfirm,
  onCancel,
}: ConfirmDeleteCardDialogProps) {
  const [dontAskAgain, setDontAskAgain] = useState(false)
  const titleId = useId()
  const descId = useId()
  const checkboxId = useId()

  const checkboxRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  const isReference = node.type === 'reference'
  const label = getNodeLabel(node)
  const headingText = isReference ? 'Remover vínculo' : 'Excluir cartão'
  const confirmLabel = isReference ? 'Remover vínculo' : 'Excluir cartão'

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
      const focusable = [checkboxRef.current, cancelRef.current, confirmRef.current].filter(
        (el): el is HTMLInputElement | HTMLButtonElement => el !== null,
      )
      if (focusable.length === 0) {
        return
      }
      const currentIndex = focusable.indexOf(
        document.activeElement as HTMLInputElement | HTMLButtonElement,
      )
      event.preventDefault()
      if (event.shiftKey) {
        const prevIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1
        focusable[prevIndex]?.focus()
      } else {
        const nextIndex = currentIndex === -1 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1
        focusable[nextIndex]?.focus()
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
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="nexora-dialog-title">
          {headingText}
        </h2>
        <p id={descId} className="nexora-dialog-body">
          {isReference ? (
            <>
              Remover o cartão de referência <strong>{label}</strong> e suas conexões deste canvas?
              O canvas de destino continuará intacto.
            </>
          ) : (
            <>
              Excluir o cartão <strong>{label}</strong>
              {incidentEdgeCount > 0
                ? incidentEdgeCount === 1
                  ? ' e a conexão ligada a ele'
                  : ` e as ${incidentEdgeCount} conexões ligadas a ele`
                : ''}
              ? Você pode desfazer essa ação logo em seguida.
            </>
          )}
        </p>

        <label className="nexora-dialog-checkbox-row" htmlFor={checkboxId}>
          <input
            ref={checkboxRef}
            id={checkboxId}
            type="checkbox"
            checked={dontAskAgain}
            onChange={(event) => setDontAskAgain(event.target.checked)}
          />
          <span>Não perguntar novamente</span>
        </label>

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
            className="nexora-btn nexora-btn-danger"
            onClick={() => onConfirm(dontAskAgain)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
