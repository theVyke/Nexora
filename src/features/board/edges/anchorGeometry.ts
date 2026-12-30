import { Position as FlowPosition } from '@xyflow/react'
import type { EdgeAnchor, EdgeLayer, Position, ShapeKind } from '../../../core/domain/canvas'
import type { SideHandle } from './reconnect'
import {
  getShapeAnchorPoint,
  getTriangleVertices,
  isSideHandle,
  type ShapeRect,
} from './shapeGeometry'

export type ResolvedAnchor = {
  point: Position
  side: SideHandle
  position: FlowPosition
  isInternal: boolean
  isCustom: boolean
}

export const DEFAULT_EDGE_LAYER: EdgeLayer = 'behind'
export const DEFAULT_EDGE_AVOID_OBSTACLES = true
export const PERIMETER_SNAP_THRESHOLD_PX = 14

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value))
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export function normalizeEdgeLayer(value: unknown): EdgeLayer {
  return value === 'above' ? 'above' : DEFAULT_EDGE_LAYER
}

export function normalizeEdgeAvoidObstacles(value: unknown): boolean {
  return typeof value === 'boolean' ? value : DEFAULT_EDGE_AVOID_OBSTACLES
}

export function sideHandleToFlowPosition(side: SideHandle): FlowPosition {
  switch (side) {
    case 'top':
      return FlowPosition.Top
    case 'right':
      return FlowPosition.Right
    case 'bottom':
      return FlowPosition.Bottom
    case 'left':
    default:
      return FlowPosition.Left
  }
}

/**
 * Escolhe os lados de melhor enfrentamento entre dois retângulos com base no vetor entre centros.
 */
export function chooseAutoSides(
  sourceRect: ShapeRect,
  targetRect: ShapeRect,
): { sourceSide: SideHandle; targetSide: SideHandle } {
  const sx = sourceRect.x + sourceRect.width / 2
  const sy = sourceRect.y + sourceRect.height / 2
  const tx = targetRect.x + targetRect.width / 2
  const ty = targetRect.y + targetRect.height / 2
  const dx = tx - sx
  const dy = ty - sy

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceSide: 'right', targetSide: 'left' }
      : { sourceSide: 'left', targetSide: 'right' }
  }
  return dy >= 0
    ? { sourceSide: 'bottom', targetSide: 'top' }
    : { sourceSide: 'top', targetSide: 'bottom' }
}

/**
 * Determina o lado mais próximo de um ponto dentro ou sobre o retângulo.
 */
export function nearestSideForPoint(rect: ShapeRect, point: Position): SideHandle {
  const distLeft = Math.abs(point.x - rect.x)
  const distRight = Math.abs(rect.x + rect.width - point.x)
  const distTop = Math.abs(point.y - rect.y)
  const distBottom = Math.abs(rect.y + rect.height - point.y)
  const min = Math.min(distLeft, distRight, distTop, distBottom)
  if (min === distRight) return 'right'
  if (min === distLeft) return 'left'
  if (min === distBottom) return 'bottom'
  return 'top'
}

function projectPointToSegment(point: Position, a: Position, b: Position): { point: Position; dist: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-9) {
    return { point: { x: a.x, y: a.y }, dist: Math.hypot(point.x - a.x, point.y - a.y) }
  }
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq))
  const proj = { x: a.x + t * dx, y: a.y + t * dy }
  return { point: proj, dist: Math.hypot(point.x - proj.x, point.y - proj.y) }
}

/**
 * Projeta um ponto qualquer no contorno visível da forma/cartão (retângulo, elipse ou triângulo).
 */
export function projectPointOntoContour(
  kind: ShapeKind,
  rect: ShapeRect,
  rawPoint: Position,
): { point: Position; side: SideHandle; distance: number } {
  const width = Math.max(1, rect.width)
  const height = Math.max(1, rect.height)
  const safeRect: ShapeRect = { x: rect.x, y: rect.y, width, height }

  if (kind === 'circle') {
    const cx = safeRect.x + width / 2
    const cy = safeRect.y + height / 2
    const rx = width / 2
    const ry = height / 2
    const dx = rawPoint.x - cx
    const dy = rawPoint.y - cy
    const norm = Math.hypot(dx / rx, dy / ry)
    if (norm <= 1e-6) {
      const point = { x: cx + rx, y: cy }
      return { point, side: 'right', distance: Math.hypot(rawPoint.x - point.x, rawPoint.y - point.y) }
    }
    const point = { x: cx + dx / norm, y: cy + dy / norm }
    return {
      point,
      side: nearestSideForPoint(safeRect, point),
      distance: Math.hypot(rawPoint.x - point.x, rawPoint.y - point.y),
    }
  }

  if (kind === 'triangle') {
    const [top, bottomLeft, bottomRight] = getTriangleVertices(safeRect)
    const candidates = [
      { ...projectPointToSegment(rawPoint, top, bottomLeft), side: 'left' as SideHandle },
      { ...projectPointToSegment(rawPoint, top, bottomRight), side: 'right' as SideHandle },
      { ...projectPointToSegment(rawPoint, bottomLeft, bottomRight), side: 'bottom' as SideHandle },
    ]
    let best = candidates[0]!
    for (let i = 1; i < candidates.length; i += 1) {
      if (candidates[i]!.dist < best.dist) {
        best = candidates[i]!
      }
    }
    return { point: best.point, side: best.side, distance: best.dist }
  }

  const tl = { x: safeRect.x, y: safeRect.y }
  const tr = { x: safeRect.x + width, y: safeRect.y }
  const br = { x: safeRect.x + width, y: safeRect.y + height }
  const bl = { x: safeRect.x, y: safeRect.y + height }

  const edges: Array<{ a: Position; b: Position; side: SideHandle }> = [
    { a: tl, b: tr, side: 'top' },
    { a: tr, b: br, side: 'right' },
    { a: br, b: bl, side: 'bottom' },
    { a: bl, b: tl, side: 'left' },
  ]
  let bestEdge = edges[0]!
  let bestProj = projectPointToSegment(rawPoint, bestEdge.a, bestEdge.b)
  for (let i = 1; i < edges.length; i += 1) {
    const proj = projectPointToSegment(rawPoint, edges[i]!.a, edges[i]!.b)
    if (proj.dist < bestProj.dist) {
      bestProj = proj
      bestEdge = edges[i]!
    }
  }
  return { point: bestProj.point, side: bestEdge.side, distance: bestProj.dist }
}

/**
 * Pontos úteis no perímetro para atração suave durante o arraste.
 */
export function getUsefulPerimeterPoints(
  kind: ShapeKind,
  rect: ShapeRect,
): Array<{ point: Position; side: SideHandle; isCardinal: boolean }> {
  const cardinals: Array<{ point: Position; side: SideHandle; isCardinal: boolean }> = (
    ['top', 'right', 'bottom', 'left'] as const
  ).map((side) => ({
    point: getShapeAnchorPoint(kind, rect, side),
    side,
    isCardinal: true,
  }))

  if (kind === 'triangle') {
    const [top, bottomLeft, bottomRight] = getTriangleVertices(rect)
    return [
      ...cardinals,
      { point: top, side: 'top', isCardinal: false },
      { point: bottomLeft, side: 'left', isCardinal: false },
      { point: bottomRight, side: 'right', isCardinal: false },
    ]
  }

  if (kind === 'circle') {
    const cx = rect.x + rect.width / 2
    const cy = rect.y + rect.height / 2
    const rx = rect.width / 2
    const ry = rect.height / 2
    const s = Math.SQRT1_2
    return [
      ...cardinals,
      { point: { x: cx + rx * s, y: cy - ry * s }, side: 'top', isCardinal: false },
      { point: { x: cx + rx * s, y: cy + ry * s }, side: 'bottom', isCardinal: false },
      { point: { x: cx - rx * s, y: cy + ry * s }, side: 'bottom', isCardinal: false },
      { point: { x: cx - rx * s, y: cy - ry * s }, side: 'top', isCardinal: false },
    ]
  }

  return [
    ...cardinals,
    { point: { x: rect.x, y: rect.y }, side: 'top', isCardinal: false },
    { point: { x: rect.x + rect.width, y: rect.y }, side: 'top', isCardinal: false },
    { point: { x: rect.x + rect.width, y: rect.y + rect.height }, side: 'bottom', isCardinal: false },
    { point: { x: rect.x, y: rect.y + rect.height }, side: 'bottom', isCardinal: false },
    { point: { x: rect.x + rect.width * 0.25, y: rect.y }, side: 'top', isCardinal: false },
    { point: { x: rect.x + rect.width * 0.75, y: rect.y }, side: 'top', isCardinal: false },
    { point: { x: rect.x + rect.width * 0.25, y: rect.y + rect.height }, side: 'bottom', isCardinal: false },
    { point: { x: rect.x + rect.width * 0.75, y: rect.y + rect.height }, side: 'bottom', isCardinal: false },
  ]
}

export function normalizePointInRect(rect: ShapeRect, point: Position): { x: number; y: number } {
  const w = rect.width > 0 ? rect.width : 1
  const h = rect.height > 0 ? rect.height : 1
  return {
    x: round3(clamp01((point.x - rect.x) / w)),
    y: round3(clamp01((point.y - rect.y) / h)),
  }
}

export function createPerimeterAnchorFromPointer(
  kind: ShapeKind,
  rect: ShapeRect,
  pointerFlow: Position,
  snapThresholdPx = PERIMETER_SNAP_THRESHOLD_PX,
): { anchor: EdgeAnchor; point: Position; side: SideHandle; snappedToUseful: boolean } {
  const projected = projectPointOntoContour(kind, rect, pointerFlow)
  const usefulPoints = getUsefulPerimeterPoints(kind, rect)

  let bestUseful: (typeof usefulPoints)[number] | null = null
  let bestDist = Infinity
  for (const candidate of usefulPoints) {
    const d = Math.hypot(projected.point.x - candidate.point.x, projected.point.y - candidate.point.y)
    if (d <= snapThresholdPx && d < bestDist) {
      bestDist = d
      bestUseful = candidate
    }
  }

  const finalPoint = bestUseful ? bestUseful.point : projected.point
  const finalSide = bestUseful ? bestUseful.side : projected.side
  const norm = normalizePointInRect(rect, finalPoint)

  return {
    anchor: {
      mode: 'perimeter',
      x: norm.x,
      y: norm.y,
      side: finalSide,
    },
    point: finalPoint,
    side: finalSide,
    snappedToUseful: bestUseful !== null,
  }
}

export function createInternalAnchorFromPointer(
  rect: ShapeRect,
  pointerFlow: Position,
  preferredSide?: SideHandle,
): { anchor: EdgeAnchor; point: Position; side: SideHandle } {
  const norm = normalizePointInRect(rect, pointerFlow)
  const clampedPoint = {
    x: rect.x + norm.x * rect.width,
    y: rect.y + norm.y * rect.height,
  }
  const side = preferredSide ?? nearestSideForPoint(rect, clampedPoint)
  return {
    anchor: {
      mode: 'internal',
      x: norm.x,
      y: norm.y,
      side,
    },
    point: clampedPoint,
    side,
  }
}

/**
 * Resolve a geometria final de uma âncora preservando compatibilidade total com arestas legadas.
 * Separa claramente o modo (`auto` | `fixed` | `perimeter` | `internal`) da geometria (`x`, `y`).
 */
export function resolveAnchorGeometry(params: {
  kind: ShapeKind
  rect: ShapeRect
  handleId?: string | null
  anchor?: EdgeAnchor | null
  fallbackSide: SideHandle
  otherRect?: ShapeRect | null
  isSource: boolean
}): ResolvedAnchor {
  const { kind, rect, handleId, anchor, fallbackSide, otherRect, isSource } = params

  if (anchor?.mode === 'internal') {
    const nx = clamp01(anchor.x ?? 0.5)
    const ny = clamp01(anchor.y ?? 0.5)
    const point = {
      x: rect.x + nx * rect.width,
      y: rect.y + ny * rect.height,
    }
    const side = anchor.side && isSideHandle(anchor.side)
      ? anchor.side
      : nearestSideForPoint(rect, point)
    return {
      point,
      side,
      position: sideHandleToFlowPosition(side),
      isInternal: true,
      isCustom: true,
    }
  }

  if (anchor?.mode === 'perimeter') {
    const nx = clamp01(anchor.x ?? 0.5)
    const ny = clamp01(anchor.y ?? 0.5)
    const rawPoint = {
      x: rect.x + nx * rect.width,
      y: rect.y + ny * rect.height,
    }
    const projected = projectPointOntoContour(kind, rect, rawPoint)
    const side = anchor.side && isSideHandle(anchor.side) ? anchor.side : projected.side
    return {
      point: projected.point,
      side,
      position: sideHandleToFlowPosition(side),
      isInternal: false,
      isCustom: true,
    }
  }

  if (anchor?.mode === 'auto' && otherRect) {
    const autoSides = isSource
      ? chooseAutoSides(rect, otherRect).sourceSide
      : chooseAutoSides(otherRect, rect).targetSide
    return {
      point: getShapeAnchorPoint(kind, rect, autoSides),
      side: autoSides,
      position: sideHandleToFlowPosition(autoSides),
      isInternal: false,
      isCustom: false,
    }
  }

  // Modo 'fixed' ou legado (anchor ausente)
  const resolvedSide = handleId && isSideHandle(handleId) ? handleId : fallbackSide
  return {
    point: getShapeAnchorPoint(kind, rect, resolvedSide),
    side: resolvedSide,
    position: sideHandleToFlowPosition(resolvedSide),
    isInternal: false,
    isCustom: false,
  }
}

export function serializeAnchorKey(source: ResolvedAnchor, target: ResolvedAnchor): string {
  return [
    source.point.x,
    source.point.y,
    source.side,
    source.isInternal ? '1' : '0',
    target.point.x,
    target.point.y,
    target.side,
    target.isInternal ? '1' : '0',
  ].join(',')
}
