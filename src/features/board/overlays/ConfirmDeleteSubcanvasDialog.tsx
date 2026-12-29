import { useEffect, useId, useRef, useState } from 'react'
import './ConfirmDeleteCardDialog.css'

type Props = {
  canvasName: string
  onConfirm: () => Promise<void>
  onCancel: () => void
}

export function ConfirmDeleteSubcanvasDialog({ canvasName, onConfirm, onCancel }: Props) {
  const [typedName, setTypedName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()
  const descriptionId = useId()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const confirm = async () => {
    if (submitting || typedName !== canvasName) return
    setSubmitting(true)
    setError(null)
    try {
      await onConfirm()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível excluir o subcanvas.')
      setSubmitting(false)
    }
  }

  return (
    <div className="nexora-dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !submitting) onCancel()
    }}>
      <form role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
        className="nexora-dialog" autoComplete="off" onSubmit={(event) => { event.preventDefault(); void confirm() }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape' && !submitting) { event.preventDefault(); onCancel() }
          if (event.key === 'Tab') {
            const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input:not(:disabled), button:not(:disabled)'))
            const index = focusable.indexOf(document.activeElement as HTMLInputElement | HTMLButtonElement)
            if (event.shiftKey && index === 0) { event.preventDefault(); focusable.at(-1)?.focus() }
            if (!event.shiftKey && index === focusable.length - 1) { event.preventDefault(); focusable[0]?.focus() }
          }
        }}>
        <h2 id={titleId} className="nexora-dialog-title">Excluir subcanvas</h2>
        <p id={descriptionId} className="nexora-dialog-body">
          O subcanvas <strong>{canvasName}</strong>, seus elementos e conexões serão excluídos permanentemente.
          O cartão e as conexões ligadas a ele também serão removidos deste quadro. Digite o nome para confirmar.
        </p>
        <label className="nexora-delete-subcanvas-label" htmlFor={inputId}>Nome do subcanvas</label>
        <input ref={inputRef} id={inputId} className="nexora-delete-subcanvas-input" type="text"
          autoComplete="off" data-1p-ignore data-bwignore="true" data-lpignore="true" data-form-type="other"
          spellCheck={false} value={typedName} disabled={submitting}
          onChange={(event) => setTypedName(event.target.value)} />
        {error && <p className="nexora-delete-subcanvas-error" role="alert">{error}</p>}
        <div className="nexora-dialog-actions">
          <button type="button" className="nexora-btn nexora-btn-secondary" disabled={submitting} onClick={onCancel}>Cancelar</button>
          <button type="submit" className="nexora-btn nexora-btn-danger" disabled={submitting || typedName !== canvasName}>
            {submitting ? 'Excluindo…' : 'Excluir subcanvas'}
          </button>
        </div>
      </form>
    </div>
  )
}
