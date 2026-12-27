import { RESIZE_HANDLES, type ResizeHandle } from '../resize'
import type { NodeInteractionCallbacks } from '../types'

const HANDLE_LABELS: Record<ResizeHandle, string> = {
  nw: 'Redimensionar canto superior esquerdo',
  n: 'Redimensionar borda superior',
  ne: 'Redimensionar canto superior direito',
  e: 'Redimensionar borda direita',
  se: 'Redimensionar canto inferior direito',
  s: 'Redimensionar borda inferior',
  sw: 'Redimensionar canto inferior esquerdo',
  w: 'Redimensionar borda esquerda',
}

export function ResizeHandles({
  nodeId,
  callbacks,
  hintSquareLock = false,
}: {
  nodeId: string
  callbacks: NodeInteractionCallbacks
  hintSquareLock?: boolean
}) {
  return (
    <>
      {RESIZE_HANDLES.map((handle) => (
        <div
          key={handle}
          role="presentation"
          aria-hidden="true"
          title={
            hintSquareLock
              ? `${HANDLE_LABELS[handle]} (segure Shift para travar 1:1)`
              : HANDLE_LABELS[handle]
          }
          data-testid={`resize-${handle}`}
          data-resize-handle={handle}
          data-active={callbacks.resizingNodeId === nodeId && callbacks.resizingHandle === handle}
          className={`nexora-resize-handle nexora-resize-handle--${handle} nodrag nopan`}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return
            }
            event.stopPropagation()
            event.preventDefault()
            callbacks.onStartResize(nodeId, handle, event)
          }}
          onMouseDown={(event) => {
            event.stopPropagation()
          }}
          onClick={(event) => {
            event.stopPropagation()
          }}
          onDoubleClick={(event) => {
            event.stopPropagation()
          }}
        />
      ))}
    </>
  )
}
