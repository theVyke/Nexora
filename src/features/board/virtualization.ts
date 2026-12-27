import { Position as FlowPosition, type NodeHandle } from '@xyflow/react'
import type { NodeRecord } from '../../core/domain/canvas'
import type { SideHandle } from './edges/reconnect'
import { getShapeHandleOffset } from './edges/shapeGeometry'

export const VIRTUALIZATION_NODE_THRESHOLD = 150
export const VIRTUALIZATION_EDGE_THRESHOLD = 150

const HANDLE_SIDES: ReadonlyArray<{ id: SideHandle; position: FlowPosition }> = [
  { id: 'top', position: FlowPosition.Top },
  { id: 'right', position: FlowPosition.Right },
  { id: 'bottom', position: FlowPosition.Bottom },
  { id: 'left', position: FlowPosition.Left },
]

/**
 * Ativa a virtualização nativa do React Flow (`onlyRenderVisibleElements`)
 * apenas em quadros grandes, preservando o comportamento imediato em cenas menores.
 */
export function shouldVirtualizeBoard(nodeCount: number, edgeCount: number): boolean {
  return nodeCount >= VIRTUALIZATION_NODE_THRESHOLD || edgeCount >= VIRTUALIZATION_EDGE_THRESHOLD
}

/**
 * Calcula os conectores (handles) de um nó em coordenadas relativas às suas
 * dimensões atuais, usando os mesmos IDs e âncoras de `NodeHandles`.
 * Mantém arestas visíveis conectadas a nós fora da viewport sem exigir
 * montagem no DOM dos nós fora da tela.
 */
export function computeNodeHandles(record: NodeRecord, effectiveHeight: number): NodeHandle[] {
  const width = Math.max(0, record.width)
  const height = Math.max(0, effectiveHeight)
  const shapeKind = record.type === 'shape' ? record.data.kind : null

  return HANDLE_SIDES.map((side) => {
    let x: number
    let y: number

    if (shapeKind) {
      const offset = getShapeHandleOffset(shapeKind, side.id)
      x = (width * offset.leftPercent) / 100
      y = (height * offset.topPercent) / 100
    } else {
      switch (side.id) {
        case 'top':
          x = width / 2
          y = 0
          break
        case 'right':
          x = width
          y = height / 2
          break
        case 'bottom':
          x = width / 2
          y = height
          break
        case 'left':
          x = 0
          y = height / 2
          break
      }
    }

    return {
      id: side.id,
      type: 'source',
      position: side.position,
      x,
      y,
      width: 0,
      height: 0,
    }
  })
}
