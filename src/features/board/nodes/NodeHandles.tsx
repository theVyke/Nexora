import type { CSSProperties } from 'react'
import { Handle, Position } from '@xyflow/react'
import type { ShapeKind } from '../../../core/domain/canvas'
import type { SideHandle } from '../edges/reconnect'
import { getShapeHandleOffset } from '../edges/shapeGeometry'
import type { NodeInteractionCallbacks } from '../types'

const SIDES: Array<{ id: SideHandle; position: Position; label: string }> = [
  { id: 'top', position: Position.Top, label: 'Conector superior' },
  { id: 'right', position: Position.Right, label: 'Conector direito' },
  { id: 'bottom', position: Position.Bottom, label: 'Conector inferior' },
  { id: 'left', position: Position.Left, label: 'Conector esquerdo' },
]

export function NodeHandles({
  nodeId,
  callbacks,
  shapeKind,
}: {
  nodeId: string
  callbacks: NodeInteractionCallbacks
  shapeKind?: ShapeKind
}) {
  const isSource = callbacks.connectSourceId === nodeId
  const isAvailableTarget =
    callbacks.isConnecting && callbacks.connectSourceId !== null && callbacks.connectSourceId !== nodeId
  const isVisible = callbacks.isConnecting
  const contourKind = shapeKind === 'triangle' || shapeKind === 'circle' ? shapeKind : null

  return (
    <>
      {SIDES.map((side) => {
        const connectState = isSource ? 'source' : isAvailableTarget ? 'target' : 'idle'
        const offset = contourKind ? getShapeHandleOffset(contourKind, side.id) : null
        const handleStyle: CSSProperties | undefined = offset
          ? {
              left: `${offset.leftPercent}%`,
              top: `${offset.topPercent}%`,
              right: 'auto',
              bottom: 'auto',
              transform: 'translate(-50%, -50%)',
            }
          : undefined
        return (
          <Handle
            key={side.id}
            id={side.id}
            type="source"
            position={side.position}
            aria-label={side.label}
            className="nexora-handle"
            style={handleStyle}
            data-visible={isVisible ? 'true' : 'false'}
            data-connect-state={connectState}
            data-side={side.id}
            {...(shapeKind ? { 'data-shape-kind': shapeKind } : {})}
            onClick={(event) => {
              if (!callbacks.isConnecting) {
                return
              }
              event.stopPropagation()
              callbacks.onHandleConnectClick(nodeId, side.id)
            }}
          />
        )
      })}
    </>
  )
}
