import { describe, expect, it } from 'vitest'
import { Position } from '@xyflow/react'
import { richTextDocument, type EdgeRecord, type NodeRecord } from '@/core/domain/canvas'
import {
  addBendToRoute,
  computeOrthogonalLayout,
  createManualRouteFromBends,
  normalizeManualBends,
  removeBendFromRoute,
  updateBendInRoute,
  type FlowPoint,
  type ObstacleRect,
  type OrthogonalSegment,
} from './orthogonalGeometry'
import { translateRoutes } from './routeTranslation'

const NOW = 1_766_400_000_000

function assertAllSegmentsOrthogonal(points: FlowPoint[]) {
  expect(points.length).toBeGreaterThanOrEqual(2)
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    expect(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5).toBe(true)
  }
}

function segmentIntersectsRect(segment: OrthogonalSegment, rect: ObstacleRect): boolean {
  const minX = Math.min(segment.x1, segment.x2)
  const maxX = Math.max(segment.x1, segment.x2)
  const minY = Math.min(segment.y1, segment.y2)
  const maxY = Math.max(segment.y1, segment.y2)
  return (
    maxX >= rect.x &&
    minX <= rect.x + rect.width &&
    maxY >= rect.y &&
    minY <= rect.y + rect.height
  )
}

function makeNode(id: string, x: number, y: number): NodeRecord {
  return {
    id,
    canvasId: 'canvas-1',
    type: 'text',
    position: { x, y },
    width: 180,
    height: 100,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    data: {
      title: `Cartão ${id}`,
      content: richTextDocument(id),
      presentation: 'note',
    },
  }
}

function makeEdge(manualRoute?: EdgeRecord['manualRoute']): EdgeRecord {
  return {
    id: 'edge-multi',
    canvasId: 'canvas-1',
    source: 'node-a',
    target: 'node-b',
    label: 'Sinaliza',
    path: 'orthogonal',
    direction: 'forward',
    color: '#878783',
    ...(manualRoute ? { manualRoute } : {}),
    createdAt: NOW,
    updatedAt: NOW,
  }
}

describe('M23 · Múltiplas dobras, cantos arredondados e translação', () => {
  it('contorna dois obstáculos em sequência mantendo segmentos ortogonais e alças independentes', () => {
    const obs1: ObstacleRect = { x: 240, y: 150, width: 120, height: 100 }
    const obs2: ObstacleRect = { x: 500, y: 110, width: 120, height: 120 }
    const route = {
      axis: 'y' as const,
      position: 90,
      bends: [
        { axis: 'x' as const, position: 430 },
        { axis: 'y' as const, position: 290 },
      ],
    }

    const layout = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 200,
      targetX: 760,
      targetY: 200,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route,
    })

    assertAllSegmentsOrthogonal(layout.points)
    expect(layout.segments.some((seg) => segmentIntersectsRect(seg, obs1))).toBe(false)
    expect(layout.segments.some((seg) => segmentIntersectsRect(seg, obs2))).toBe(false)
    expect(layout.grips).toHaveLength(3)
    expect(layout.grips.map((g) => ({ axis: g.axis, position: g.position, bendIndex: g.bendIndex }))).toEqual([
      { axis: 'y', position: 90, bendIndex: 0 },
      { axis: 'x', position: 430, bendIndex: 1 },
      { axis: 'y', position: 290, bendIndex: 2 },
    ])
  })

  it('gera cantos retos por padrão e curvas quadráticas quando rounded está ativo', () => {
    const baseParams = {
      sourceX: 100,
      sourceY: 200,
      targetX: 760,
      targetY: 200,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: {
        axis: 'y' as const,
        position: 90,
        bends: [
          { axis: 'x' as const, position: 430 },
          { axis: 'y' as const, position: 290 },
        ],
      },
    }

    const straight = computeOrthogonalLayout({ ...baseParams, rounded: false })
    const rounded = computeOrthogonalLayout({ ...baseParams, rounded: true })

    expect(straight.path).not.toContain(' Q ')
    expect(rounded.path).toContain(' Q ')
    expect(rounded.points).toEqual(straight.points)
  })

  it('adiciona, atualiza individualmente e remove dobras preservando compatibilidade legada', () => {
    const legacy = { axis: 'y' as const, position: 120 }
    expect(normalizeManualBends(legacy)).toEqual([{ axis: 'y', position: 120 }])
    expect(createManualRouteFromBends([{ axis: 'y', position: 120 }])).toEqual(legacy)

    const withAdded = addBendToRoute(
      {
        sourceX: 100,
        sourceY: 200,
        targetX: 600,
        targetY: 200,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        route: legacy,
      },
      2,
    )
    expect(withAdded.bends).toHaveLength(2)
    expect({ axis: withAdded.axis, position: withAdded.position }).toEqual({ axis: 'y', position: 120 })

    const updatedMiddle = updateBendInRoute(withAdded, 1, 380)
    expect({ axis: updatedMiddle.axis, position: updatedMiddle.position }).toEqual({ axis: 'y', position: 120 })
    expect(updatedMiddle.bends?.[0]).toEqual({ axis: 'x', position: 380 })
    expect(updatedMiddle.bends?.[1]).toEqual(withAdded.bends?.[1])

    const afterRemoveOne = removeBendFromRoute(updatedMiddle, 2)
    expect(afterRemoveOne?.bends).toHaveLength(1)

    const afterRemoveToSingle = removeBendFromRoute(afterRemoveOne, 1)
    expect(afterRemoveToSingle).toEqual({ axis: 'y', position: 120 })
    expect(afterRemoveToSingle?.bends).toBeUndefined()

    const cleared = removeBendFromRoute(afterRemoveToSingle, 0)
    expect(cleared).toBeUndefined()
  })

  it('translada todas as dobras em conjunto e conserva dobras fixas ao mover só uma ponta', () => {
    const before = [makeNode('node-a', 100, 100), makeNode('node-b', 600, 100)]
    const multiRoute = {
      axis: 'y' as const,
      position: 80,
      bends: [
        { axis: 'x' as const, position: 350 },
        { axis: 'y' as const, position: 260 },
      ],
    }
    const edge = makeEdge(multiRoute)

    // Mover apenas a origem mantém todas as dobras fixas
    const movedOne = [makeNode('node-a', 140, 130), makeNode('node-b', 600, 100)]
    const afterOne = translateRoutes([edge], before, movedOne)
    expect(afterOne[0]).toBe(edge)
    expect(afterOne[0].manualRoute).toEqual(multiRoute)

    // Mover ambas pelo mesmo vetor translada posição principal e todas as dobras
    const movedBoth = [makeNode('node-a', 150, 70), makeNode('node-b', 650, 70)]
    const afterBoth = translateRoutes([edge], before, movedBoth)
    expect(afterBoth[0].manualRoute).toEqual({
      axis: 'y',
      position: 50,
      bends: [
        { axis: 'x', position: 400 },
        { axis: 'y', position: 230 },
      ],
    })

    // Mover apenas no eixo X quando o topo é Y mas existe dobra X também translada
    const movedOnlyX = [makeNode('node-a', 130, 100), makeNode('node-b', 630, 100)]
    const afterOnlyX = translateRoutes([edge], before, movedOnlyX)
    expect(afterOnlyX[0].manualRoute).toEqual({
      axis: 'y',
      position: 80,
      bends: [
        { axis: 'x', position: 380 },
        { axis: 'y', position: 260 },
      ],
    })
  })
})
