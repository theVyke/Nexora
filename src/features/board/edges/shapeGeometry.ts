import { Position as FlowPosition, type ReactFlowState } from '@xyflow/react'
import type { Position, ShapeKind } from '../../../core/domain/canvas'
import type { SideHandle } from './reconnect'

export type ShapeRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ShapeHandleOffset = {
  leftPercent: number
  topPercent: number
}

const GEOMETRY_EPSILON = 1e-9

export const TRIANGLE_SVG_POINTS = '50,0 0,100 100,100'

export function isSideHandle(value: string | null | undefined): value is SideHandle {
  return value === 'top' || value === 'right' || value === 'bottom' || value === 'left'
}

export function positionToSideHandle(position: FlowPosition): SideHandle {
  switch (position) {
    case FlowPosition.Top:
      return 'top'
    case FlowPosition.Right:
      return 'right'
    case FlowPosition.Bottom:
      return 'bottom'
    case FlowPosition.Left:
      return 'left'
  }
}

export function resolveSideHandle(
  handleId: string | null | undefined,
  fallbackPosition: FlowPosition,
): SideHandle {
  if (isSideHandle(handleId)) {
    return handleId
  }
  return positionToSideHandle(fallbackPosition)
}

/**
 * Retorna os vértices do triângulo em coordenadas do canvas:
 * topo-centro, base-esquerda e base-direita.
 */
export function getTriangleVertices(rect: ShapeRect): [Position, Position, Position] {
  return [
    { x: rect.x + rect.width / 2, y: rect.y },
    { x: rect.x, y: rect.y + rect.height },
    { x: rect.x + rect.width, y: rect.y + rect.height },
  ]
}

/**
 * Retorna a posição percentual (0–100%) do conector sobre o contorno visível da forma.
 * - Retângulo e elipse (kind "circle"): pontos cardeais no contorno (50/0, 100/50, 50/100, 0/50).
 * - Triângulo (topo-centro, base-esquerda, base-direita):
 *   top em (50%, 0%), bottom em (50%, 100%), left em (25%, 50%) e right em (75%, 50%).
 */
export function getShapeHandleOffset(kind: ShapeKind, side: SideHandle): ShapeHandleOffset {
  if (kind === 'triangle') {
    switch (side) {
      case 'top':
        return { leftPercent: 50, topPercent: 0 }
      case 'right':
        return { leftPercent: 75, topPercent: 50 }
      case 'bottom':
        return { leftPercent: 50, topPercent: 100 }
      case 'left':
        return { leftPercent: 25, topPercent: 50 }
    }
  }

  switch (side) {
    case 'top':
      return { leftPercent: 50, topPercent: 0 }
    case 'right':
      return { leftPercent: 100, topPercent: 50 }
    case 'bottom':
      return { leftPercent: 50, topPercent: 100 }
    case 'left':
      return { leftPercent: 0, topPercent: 50 }
  }
}

/**
 * Calcula a âncora exata no contorno visível de uma forma em coordenadas do canvas.
 */
export function getShapeAnchorPoint(
  kind: ShapeKind,
  rect: ShapeRect,
  side: SideHandle,
): Position {
  const offset = getShapeHandleOffset(kind, side)
  return {
    x: rect.x + (rect.width * offset.leftPercent) / 100,
    y: rect.y + (rect.height * offset.topPercent) / 100,
  }
}

/**
 * Verifica se um ponto (px, py) está dentro ou sobre a borda do triângulo
 * de vértices topo-centro, base-esquerda e base-direita.
 */
export function isPointInTriangle(px: number, py: number, rect: ShapeRect): boolean {
  const { x, y, width, height } = rect
  if (width <= 0 || height <= 0) {
    return false
  }
  if (px < x || px > x + width || py < y || py > y + height) {
    return false
  }
  const u = (px - x) / width
  const v = (py - y) / height
  return Math.abs(u - 0.5) <= 0.5 * v + GEOMETRY_EPSILON
}

function pointToSegmentDistance(point: Position, a: Position, b: Position): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq <= GEOMETRY_EPSILON) {
    return Math.hypot(point.x - a.x, point.y - a.y)
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq))
  const projX = a.x + t * dx
  const projY = a.y + t * dy
  return Math.hypot(point.x - projX, point.y - projY)
}

/**
 * Verifica se um ponto está sobre o contorno visível da forma dentro da tolerância informada.
 */
export function isPointOnShapeContour(
  kind: ShapeKind,
  rect: ShapeRect,
  point: Position,
  tolerance = 0.5,
): boolean {
  const { x, y, width, height } = rect
  if (width <= 0 || height <= 0) {
    return false
  }

  if (kind === 'triangle') {
    const [top, bottomLeft, bottomRight] = getTriangleVertices(rect)
    const minDist = Math.min(
      pointToSegmentDistance(point, top, bottomLeft),
      pointToSegmentDistance(point, top, bottomRight),
      pointToSegmentDistance(point, bottomLeft, bottomRight),
    )
    return minDist <= tolerance
  }

  if (kind === 'circle') {
    const rx = width / 2
    const ry = height / 2
    const cx = x + rx
    const cy = y + ry
    const dx = point.x - cx
    const dy = point.y - cy
    const norm = Math.hypot(dx / rx, dy / ry)
    if (norm <= GEOMETRY_EPSILON) {
      return false
    }
    const radialScale = 1 / norm
    const boundaryX = cx + dx * radialScale
    const boundaryY = cy + dy * radialScale
    return Math.hypot(point.x - boundaryX, point.y - boundaryY) <= tolerance
  }

  const tl: Position = { x, y }
  const tr: Position = { x: x + width, y }
  const br: Position = { x: x + width, y: y + height }
  const bl: Position = { x, y: y + height }
  const minDist = Math.min(
    pointToSegmentDistance(point, tl, tr),
    pointToSegmentDistance(point, tr, br),
    pointToSegmentDistance(point, br, bl),
    pointToSegmentDistance(point, bl, tl),
  )
  return minDist <= tolerance
}

type ShapeNodeDataLike = {
  record?: {
    type?: unknown
    width?: unknown
    height?: unknown
    data?: {
      kind?: unknown
    }
  }
}

/**
 * Resolve a âncora exata no contorno de uma forma (elipse ou triângulo) a partir do estado
 * ao vivo do React Flow, garantindo precisão durante redimensionamento e movimento em grupo.
 * Nas notas, usa o retângulo medido, independente da borda e do estado dos conectores.
 */
export function resolveShapeContourEndpoint(
  state: ReactFlowState,
  nodeId: string,
  side: SideHandle,
): Position | null {
  const internalNode = state.nodeLookup.get(nodeId)
  if (!internalNode || (internalNode.type !== 'shape' && internalNode.type !== 'text')) {
    return null
  }

  const data = internalNode.data as ShapeNodeDataLike | undefined
  const record = data?.record
  const kind = internalNode.type === 'text' ? 'rectangle' : record?.data?.kind
  if (kind !== 'circle' && kind !== 'triangle' && kind !== 'rectangle') {
    return null
  }

  const position = internalNode.internals?.positionAbsolute ?? internalNode.position
  const width =
    (typeof internalNode.width === 'number' && internalNode.width > 0
      ? internalNode.width
      : undefined) ??
    (typeof internalNode.measured?.width === 'number' && internalNode.measured.width > 0
      ? internalNode.measured.width
      : undefined) ??
    (typeof record?.width === 'number' && record.width > 0 ? record.width : undefined)

  const height =
    (typeof internalNode.height === 'number' && internalNode.height > 0
      ? internalNode.height
      : undefined) ??
    (typeof internalNode.measured?.height === 'number' && internalNode.measured.height > 0
      ? internalNode.measured.height
      : undefined) ??
    (typeof record?.height === 'number' && record.height > 0 ? record.height : undefined)

  if (!width || !height) {
    return null
  }

  return getShapeAnchorPoint(
    kind,
    { x: position.x, y: position.y, width, height },
    side,
  )
}

export function serializeEndpointOverrides(
  source: Position | null,
  target: Position | null,
): string {
  const s = source ? `${source.x},${source.y}` : ''
  const t = target ? `${target.x},${target.y}` : ''
  return `${s}|${t}`
}

function parsePoint(raw: string): Position | null {
  if (!raw) {
    return null
  }
  const [xStr, yStr] = raw.split(',')
  const x = Number(xStr)
  const y = Number(yStr)
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null
  }
  return { x, y }
}

export function parseEndpointOverrides(serialized: string): {
  source: Position | null
  target: Position | null
} {
  const [rawSource = '', rawTarget = ''] = serialized.split('|')
  return {
    source: parsePoint(rawSource),
    target: parsePoint(rawTarget),
  }
}
