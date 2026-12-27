import type { CSSProperties } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { clampFillOpacity, hexToRgba, normalizeHexColor } from '../nodeStyle'
import type { GroupNodeData } from '../types'

const DEFAULT_GROUP_COLOR = '#878783'
const DEFAULT_GROUP_FILL_OPACITY = 0.07

export function GroupNode({ data }: NodeProps<Node<GroupNodeData, 'group'>>) {
  const { record, isSelected, isDragging, onSelectGroup, onStartGroupDrag } = data
  const customColor = record.color ? normalizeHexColor(record.color) : null
  const fillColorBase = customColor ?? DEFAULT_GROUP_COLOR
  const fillOpacity =
    record.fillOpacity !== undefined
      ? clampFillOpacity(record.fillOpacity)
      : DEFAULT_GROUP_FILL_OPACITY
  const fillOpacityPercent = Math.round(fillOpacity * 100)

  const frameStyle: CSSProperties = {
    backgroundColor: fillOpacity > 0 ? hexToRgba(fillColorBase, fillOpacity) : 'transparent',
    ...(!isSelected && !isDragging && customColor ? { borderColor: customColor } : {}),
  }

  const cornerStyle: CSSProperties | undefined =
    !isSelected && !isDragging && customColor ? { borderColor: customColor } : undefined

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    event.stopPropagation()
    onStartGroupDrag(record.id, event)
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

  return (
    <div
      className="nexora-group-frame"
      data-testid={`group-${record.id}`}
      data-selected={isSelected ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      data-fill-opacity={fillOpacityPercent}
      style={frameStyle}
      onClick={handleClick}
    >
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
    </div>
  )
}
