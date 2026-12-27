import { useEffect, useRef } from 'react'
import { MiniMap } from '@xyflow/react'
import { Map, Minus, Plus } from 'lucide-react'

export function ZoomControls({
  zoomPercent,
  onZoomOut,
  onZoomIn,
  onResetZoom,
}: {
  zoomPercent: number
  onZoomOut: () => void
  onZoomIn: () => void
  onResetZoom: () => void
}) {
  return (
    <div
      role="group"
      aria-label="Controles de zoom"
      className="nexora-floating-bar nexora-zoom-controls"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="nexora-zoom-btn"
        aria-label="Diminuir zoom"
        title="Diminuir zoom"
        onClick={onZoomOut}
      >
        <Minus size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="nexora-zoom-value"
        data-testid="zoom-indicator"
        aria-label={`Zoom atual ${zoomPercent}%. Clique para redefinir para 100%`}
        title="Redefinir zoom para 100%"
        onClick={onResetZoom}
      >
        {zoomPercent}%
      </button>

      <button
        type="button"
        className="nexora-zoom-btn"
        aria-label="Aumentar zoom"
        title="Aumentar zoom"
        onClick={onZoomIn}
      >
        <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  )
}

export function MinimapControl({
  open,
  onToggle,
}: {
  open: boolean
  onToggle: () => void
}) {
  return (
    <div
      className="nexora-minimap-dock"
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {open && (
        <div className="nexora-minimap-panel" data-testid="minimap-panel">
          <MiniMap
            pannable
            zoomable
            maskColor="rgb(28 28 27 / 72%)"
            nodeColor={(node) => {
              if (node.type === 'group') {
                return 'rgb(135 135 131 / 18%)'
              }
              return node.selected ? '#EF4E03' : '#4A4A48'
            }}
            nodeStrokeColor={(node) => (node.selected ? '#EF4E03' : '#3A3A39')}
            nodeBorderRadius={2}
          />
        </div>
      )}

      <button
        type="button"
        className="nexora-minimap-toggle"
        aria-label={open ? 'Recolher minimapa' : 'Expandir minimapa'}
        aria-expanded={open}
        title={open ? 'Recolher minimapa' : 'Expandir minimapa'}
        data-testid="minimap-toggle"
        onClick={onToggle}
      >
        <Map size={18} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  )
}

export function RemoveReferenceDialog({
  title,
  onConfirm,
  onCancel,
}: {
  title: string
  onConfirm: () => void
  onCancel: () => void
}) {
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
      event.preventDefault()
      if (document.activeElement === cancelRef.current) {
        confirmRef.current?.focus()
      } else {
        cancelRef.current?.focus()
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
        aria-labelledby="remove-ref-title"
        aria-describedby="remove-ref-desc"
        className="nexora-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="remove-ref-title" className="nexora-dialog-title">
          Remover vínculo
        </h2>
        <p id="remove-ref-desc" className="nexora-dialog-body">
          Remover o cartão de referência <strong>{title}</strong> e suas conexões deste canvas? O
          canvas de destino continuará intacto.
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
            className="nexora-btn nexora-btn-danger"
            onClick={onConfirm}
          >
            Remover vínculo
          </button>
        </div>
      </div>
    </div>
  )
}
