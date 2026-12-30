import type { CSSProperties } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { clampFillOpacity, hexToRgba, normalizeHexColor } from '../nodeStyle'
import { RESIZE_HANDLES, type ResizeHandle } from '../resize'
import type { GroupNodeData } from '../types'
import { toGroupFlowId } from '../types'
import { NodeHandles } from './NodeHandles'

const DEFAULT_GROUP_COLOR = '#878783'
const DEFAULT_GROUP_FILL_OPACITY = 0.07

const GROUP_RESIZE_HANDLE_LABELS: Record<ResizeHandle, string> = {
  nw: 'Redimensionar moldura pelo canto superior esquerdo (segure Shift para escalar membros)',
  n: 'Redimensionar moldura pela borda superior (segure Shift para escalar membros)',
  ne: 'Redimensionar moldura pelo canto superior direito (segure Shift para escalar membros)',
  e: 'Redimensionar moldura pela borda direita (segure Shift para escalar membros)',
  se: 'Redimensionar moldura pelo canto inferior direito (segure Shift para escalar membros)',
  s: 'Redimensionar moldura pela borda inferior (segure Shift para escalar membros)',
  sw: 'Redimensionar moldura pelo canto inferior esquerdo (segure Shift para escalar membros)',
  w: 'Redimensionar moldura pela borda esquerda (segure Shift para escalar membros)',
}

const DROP_PREVIEW_LABELS: Record<'enter' | 'exit' | 'dissolve', string> = {
  enter: 'Soltar para entrar no grupo',
  exit: 'Soltar para sair do grupo',
  dissolve: 'Soltar para sair e dissolver',
}

export function GroupNode({ data }: NodeProps<Node<GroupNodeData, 'group'>>) {
  const {
    record,
    isSelected,
    isDragging,
    isResizing = false,
    dropPreview = null,
    callbacks,
    onSelectGroup,
    onStartGroupDrag,
    onStartGroupResize,
  } = data
  const customColor = record.color ? normalizeHexColor(record.color) : null
  const fillColorBase = customColor ?? DEFAULT_GROUP_COLOR
  const fillOpacity =
    record.fillOpacity !== undefined
      ? clampFillOpacity(record.fillOpacity)
      : DEFAULT_GROUP_FILL_OPACITY
  const fillOpacityPercent = Math.round(fillOpacity * 100)

  const frameStyle: CSSProperties = {
    backgroundColor: fillOpacity > 0 ? hexToRgba(fillColorBase, fillOpacity) : 'transparent',
    ...(!isSelected && !isDragging && !isResizing && !dropPreview && customColor
      ? { borderColor: customColor }
      : {}),
  }

  const cornerStyle: CSSProperties | undefined =
    !isSelected && !isDragging && !isResizing && !dropPreview && customColor
      ? { borderColor: customColor }
      : undefined

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    onStartGroupDrag(record.id, event)
  }

  const handleResizePointerDown = (handle: ResizeHandle, event: React.PointerEvent<HTMLElement>) => {
    if (!onStartGroupResize) {
      return
    }
    event.stopPropagation()
    onStartGroupResize(record.id, handle, event)
  }

  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    event.stopPropagation()
    onSelectGroup(record.id)
  }

  const handleTitleKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      onSelectGroup(record.id)
    }
  }

  const showResizeHandles = Boolean(onStartGroupResize && (isSelected || isResizing))

  return (
    <div
      className="nexora-group-frame"
      data-testid={`group-${record.id}`}
      data-selected={isSelected ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      data-resizing={isResizing ? 'true' : 'false'}
      data-drop-preview={dropPreview ?? undefined}
      data-fill-opacity={fillOpacityPercent}
      style={frameStyle}
      onClick={handleClick}
    >
      {callbacks && (
        <NodeHandles nodeId={toGroupFlowId(record.id)} callbacks={callbacks} />
      )}
      <span className="nexora-group-corner tl" style={cornerStyle} aria-hidden="true" />
      <span className="nexora-group-corner tr" style={cornerStyle} aria-hidden="true" />
      <span className="nexora-group-corner bl" style={cornerStyle} aria-hidden="true" />
      <span className="nexora-group-corner br" style={cornerStyle} aria-hidden="true" />

      <div
        className="nexora-group-edge-hit top nodrag nopan"
        aria-hidden="true"
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      />
      <div
        className="nexora-group-edge-hit right nodrag nopan"
        aria-hidden="true"
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      />
      <div
        className="nexora-group-edge-hit bottom nodrag nopan"
        aria-hidden="true"
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      />
      <div
        className="nexora-group-edge-hit left nodrag nopan"
        aria-hidden="true"
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      />

      <span
        className="nexora-group-title nodrag nopan"
        role="button"
        tabIndex={0}
        aria-label={`Grupo ${record.name}`}
        aria-pressed={isSelected}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
        onKeyDown={handleTitleKeyDown}
      >
        {record.name}
      </span>

      {dropPreview && (
        <span
          className="nexora-group-drop-badge"
          data-testid={`group-drop-badge-${record.id}`}
          data-mode={dropPreview}
          role="status"
          aria-live="polite"
        >
          {DROP_PREVIEW_LABELS[dropPreview]}
        </span>
      )}

      {showResizeHandles &&
        RESIZE_HANDLES.map((handle) => (
          <div
            key={handle}
            className={`nexora-group-resize-handle ${handle} nodrag nopan`}
            data-testid={`group-resize-handle-${record.id}-${handle}`}
            role="presentation"
            title={GROUP_RESIZE_HANDLE_LABELS[handle]}
            aria-label={GROUP_RESIZE_HANDLE_LABELS[handle]}
            onPointerDown={(event) => handleResizePointerDown(handle, event)}
            onClick={(event) => event.stopPropagation()}
          />
        ))}
    </div>
  )
}
