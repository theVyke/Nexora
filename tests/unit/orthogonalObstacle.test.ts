import { Position } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import {
  canvasSnapshotSchema,
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type NodeRecord,
} from '../../src/core/domain/canvas'
import {
  computeOrthogonalLayout,
  type OrthogonalSegment,
} from '../../src/features/board/edges/orthogonalGeometry'
import { translateRoutes } from '../../src/features/board/edges/routeTranslation'
import { moveGroup } from '../../src/features/board/groupActions'
import { getHandleAnchorPosition } from '../../src/features/board/types'

type Rect = {
  x: number
  y: number
  width: number
  height: number
}

function nodeToRect(node: NodeRecord): Rect {
  return {
    x: node.position.x,
    y: node.position.y,
    width: node.width,
    height: node.height,
  }
}

function segmentIntersectsRect(segment: OrthogonalSegment, rect: Rect): boolean {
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

function pathIntersectsRect(segments: OrthogonalSegment[], rect: Rect): boolean {
  return segments.some((segment) => segmentIntersectsRect(segment, rect))
}

function makeTextNode(
  id: string,
  title: string,
  position: { x: number; y: number },
  width: number,
  height: number,
  groupId?: string,
): NodeRecord {
  return {
    id,
    canvasId: 'canvas-f07',
    ...(groupId !== undefined ? { groupId } : {}),
    type: 'text',
    position,
    width,
    height,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title,
      content: richTextDocument(title),
      presentation: 'note',
    },
  }
}

function makeHorizontalObstacleSnapshot(): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-f07',
      workspaceId: 'ws-pessoal',
      parentCanvasId: null,
      name: 'Quadro de Conexões',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    },
    groups: [
      {
        id: 'grupo-par',
        canvasId: 'canvas-f07',
        name: 'Extremidades',
        color: '#878783',
        fillOpacity: 0.07,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    ],
    nodes: [
      makeTextNode('card-origem', 'Origem', { x: 100, y: 200 }, 200, 120, 'grupo-par'),
      makeTextNode('card-meio', 'Cartão intermediário', { x: 450, y: 200 }, 200, 120),
      makeTextNode('card-destino', 'Destino', { x: 800, y: 200 }, 200, 120, 'grupo-par'),
    ],
    edges: [
      {
        id: 'edge-desvio',
        canvasId: 'canvas-f07',
        source: 'card-origem',
        target: 'card-destino',
        sourceHandle: 'right',
        targetHandle: 'left',
        label: 'Fluxo principal',
        description: 'Conexão que contorna o cartão intermediário',
        path: 'orthogonal',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
    ],
  }
}

function makeVerticalObstacleSnapshot(): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-f07',
      workspaceId: 'ws-pessoal',
      parentCanvasId: null,
      name: 'Quadro Vertical',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    },
    groups: [
      {
        id: 'grupo-vertical',
        canvasId: 'canvas-f07',
        name: 'Coluna',
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    ],
    nodes: [
      makeTextNode('card-topo', 'Topo', { x: 200, y: 100 }, 200, 100, 'grupo-vertical'),
      makeTextNode('card-centro', 'Obstáculo central', { x: 200, y: 320 }, 200, 120),
      makeTextNode('card-base', 'Base', { x: 200, y: 560 }, 200, 100, 'grupo-vertical'),
    ],
    edges: [
      {
        id: 'edge-vertical',
        canvasId: 'canvas-f07',
        source: 'card-topo',
        target: 'card-base',
        sourceHandle: 'bottom',
        targetHandle: 'top',
        label: 'Fluxo vertical',
        path: 'orthogonal',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
    ],
  }
}

function getNodeById(snapshot: CanvasSnapshot, id: string): NodeRecord {
  const node = snapshot.nodes.find((item) => item.id === id)
  if (!node) {
    throw new Error(`Cartão de teste não encontrado: ${id}`)
  }
  return node
}

describe('F07.3 · Desvio ortogonal ao redor de cartão intermediário', () => {
  it('desvia trecho horizontal do cartão intermediário, mantém a dobra ao mover uma ponta, restaura automático e acompanha moveGroup com translateRoutes', () => {
    const initial = makeHorizontalObstacleSnapshot()
    expect(() => canvasSnapshotSchema.parse(initial)).not.toThrow()

    const sourceNode = getNodeById(initial, 'card-origem')
    const middleNode = getNodeById(initial, 'card-meio')
    const targetNode = getNodeById(initial, 'card-destino')
    const obstacleRect = nodeToRect(middleNode)

    const sourceAnchor = getHandleAnchorPosition(sourceNode, 'right')
    const targetAnchor = getHandleAnchorPosition(targetNode, 'left')

    // 1. Trajeto automático entre extremidades alinhadas cruza o cartão intermediário
    const autoLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: targetAnchor.x,
      targetY: targetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    })

    expect(autoLayout.segments).toHaveLength(1)
    expect(autoLayout.segments[0].orientation).toBe('horizontal')
    expect(pathIntersectsRect(autoLayout.segments, obstacleRect)).toBe(true)

    const primaryGrip = autoLayout.grips.find((grip) => grip.primary)
    expect(primaryGrip).toBeDefined()
    expect(primaryGrip?.axis).toBe('y')
    expect(primaryGrip?.position).toBe(260)

    // 2. Arrastar pela alça perpendicular (eixo y) cria desvio livre do cartão intermediário
    const manualRoute = {
      axis: primaryGrip!.axis,
      position: 140,
    } as const

    const detouredEdge: EdgeRecord = {
      ...initial.edges[0],
      manualRoute,
    }
    const detouredSnapshot: CanvasSnapshot = {
      ...initial,
      edges: [detouredEdge],
    }
    expect(() => canvasSnapshotSchema.parse(detouredSnapshot)).not.toThrow()

    const detouredLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: targetAnchor.x,
      targetY: targetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: detouredEdge.manualRoute,
    })

    expect(detouredLayout.segments.length).toBeGreaterThan(1)
    expect(pathIntersectsRect(detouredLayout.segments, obstacleRect)).toBe(false)
    expect(
      detouredLayout.segments.some(
        (seg) => seg.orientation === 'horizontal' && seg.fixedCoordinate === 140,
      ),
    ).toBe(true)

    // 3. Mover apenas uma extremidade mantém o desvio fixo em coordenadas do canvas
    const movedSingleNodes = detouredSnapshot.nodes.map((node) =>
      node.id === 'card-destino'
        ? ({
            ...node,
            position: { x: node.position.x + 60, y: node.position.y + 40 },
          } as NodeRecord)
        : node,
    )
    const edgesAfterSingleMove = translateRoutes(
      detouredSnapshot.edges,
      detouredSnapshot.nodes,
      movedSingleNodes,
    )

    expect(edgesAfterSingleMove).toBe(detouredSnapshot.edges)
    expect(edgesAfterSingleMove[0].manualRoute).toEqual({ axis: 'y', position: 140 })

    const movedTargetNode = movedSingleNodes.find((node) => node.id === 'card-destino')!
    const movedTargetAnchor = getHandleAnchorPosition(movedTargetNode, 'left')
    const singleMoveLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: movedTargetAnchor.x,
      targetY: movedTargetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: edgesAfterSingleMove[0].manualRoute,
    })

    expect(pathIntersectsRect(singleMoveLayout.segments, obstacleRect)).toBe(false)
    expect(
      singleMoveLayout.segments.some(
        (seg) => seg.orientation === 'horizontal' && seg.fixedCoordinate === 140,
      ),
    ).toBe(true)
    expect(singleMoveLayout.points[singleMoveLayout.points.length - 1]).toEqual(movedTargetAnchor)

    // 4. Restaurar trajeto automático remove manualRoute e volta ao percurso reto original
    const { manualRoute: _clearedRoute, ...restoredEdgeBase } = detouredEdge
    const restoredEdge: EdgeRecord = restoredEdgeBase
    const restoredSnapshot: CanvasSnapshot = {
      ...detouredSnapshot,
      edges: [restoredEdge],
    }
    expect(() => canvasSnapshotSchema.parse(restoredSnapshot)).not.toThrow()
    expect(restoredEdge.manualRoute).toBeUndefined()
    expect(restoredEdge.id).toBe('edge-desvio')
    expect(restoredEdge.label).toBe('Fluxo principal')
    expect(restoredEdge.color).toBe('#878783')
    expect(restoredEdge.source).toBe('card-origem')
    expect(restoredEdge.target).toBe('card-destino')

    const restoredLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: targetAnchor.x,
      targetY: targetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: restoredEdge.manualRoute,
    })

    expect(restoredLayout.path).toBe(autoLayout.path)
    expect(restoredLayout.points).toEqual(autoLayout.points)
    expect(pathIntersectsRect(restoredLayout.segments, obstacleRect)).toBe(true)

    // 5. Mover ambas as extremidades juntas com moveGroup + translateRoutes mantém o cartão do meio parado
    const groupDelta = { x: 40, y: -50 }
    const movedGroupSnapshot = moveGroup(detouredSnapshot, 'grupo-par', groupDelta)
    const translatedEdges = translateRoutes(
      detouredSnapshot.edges,
      detouredSnapshot.nodes,
      movedGroupSnapshot.nodes,
    )
    const finalSnapshot: CanvasSnapshot = {
      ...movedGroupSnapshot,
      edges: translatedEdges,
    }
    expect(() => canvasSnapshotSchema.parse(finalSnapshot)).not.toThrow()

    const movedMiddle = getNodeById(finalSnapshot, 'card-meio')
    expect(movedMiddle.position).toEqual(middleNode.position)
    expect(translatedEdges[0].manualRoute).toEqual({ axis: 'y', position: 90 })

    const groupSourceAnchor = getHandleAnchorPosition(
      getNodeById(finalSnapshot, 'card-origem'),
      'right',
    )
    const groupTargetAnchor = getHandleAnchorPosition(
      getNodeById(finalSnapshot, 'card-destino'),
      'left',
    )

    // Sem o desvio transladado, a linha reta automática ainda bateria no cartão do meio
    const autoAfterGroupMove = computeOrthogonalLayout({
      sourceX: groupSourceAnchor.x,
      sourceY: groupSourceAnchor.y,
      targetX: groupTargetAnchor.x,
      targetY: groupTargetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    })
    expect(pathIntersectsRect(autoAfterGroupMove.segments, nodeToRect(movedMiddle))).toBe(true)

    // Com manualRoute transladado pelo mesmo delta vertical, todos os trechos seguem livres do obstáculo
    const translatedLayout = computeOrthogonalLayout({
      sourceX: groupSourceAnchor.x,
      sourceY: groupSourceAnchor.y,
      targetX: groupTargetAnchor.x,
      targetY: groupTargetAnchor.y,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: translatedEdges[0].manualRoute,
    })
    expect(pathIntersectsRect(translatedLayout.segments, nodeToRect(movedMiddle))).toBe(false)
    expect(
      translatedLayout.segments.some(
        (seg) => seg.orientation === 'horizontal' && seg.fixedCoordinate === 90,
      ),
    ).toBe(true)
  })

  it('desvia trecho vertical no eixo x ao redor de obstáculo central e translada com moveGroup + translateRoutes', () => {
    const initial = makeVerticalObstacleSnapshot()
    expect(() => canvasSnapshotSchema.parse(initial)).not.toThrow()

    const sourceNode = getNodeById(initial, 'card-topo')
    const middleNode = getNodeById(initial, 'card-centro')
    const targetNode = getNodeById(initial, 'card-base')
    const obstacleRect = nodeToRect(middleNode)

    const sourceAnchor = getHandleAnchorPosition(sourceNode, 'bottom')
    const targetAnchor = getHandleAnchorPosition(targetNode, 'top')

    const autoLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: targetAnchor.x,
      targetY: targetAnchor.y,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
    })

    expect(autoLayout.segments).toHaveLength(1)
    expect(autoLayout.segments[0].orientation).toBe('vertical')
    expect(pathIntersectsRect(autoLayout.segments, obstacleRect)).toBe(true)

    const primaryGrip = autoLayout.grips.find((grip) => grip.primary)
    expect(primaryGrip?.axis).toBe('x')
    expect(primaryGrip?.position).toBe(300)

    const detouredSnapshot: CanvasSnapshot = {
      ...initial,
      edges: [
        {
          ...initial.edges[0],
          manualRoute: { axis: primaryGrip!.axis, position: 460 },
        },
      ],
    }

    const detouredLayout = computeOrthogonalLayout({
      sourceX: sourceAnchor.x,
      sourceY: sourceAnchor.y,
      targetX: targetAnchor.x,
      targetY: targetAnchor.y,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      route: detouredSnapshot.edges[0].manualRoute,
    })

    expect(pathIntersectsRect(detouredLayout.segments, obstacleRect)).toBe(false)
    expect(
      detouredLayout.segments.some(
        (seg) => seg.orientation === 'vertical' && seg.fixedCoordinate === 460,
      ),
    ).toBe(true)

    const movedGroupSnapshot = moveGroup(detouredSnapshot, 'grupo-vertical', { x: 50, y: 20 })
    const translatedEdges = translateRoutes(
      detouredSnapshot.edges,
      detouredSnapshot.nodes,
      movedGroupSnapshot.nodes,
    )

    expect(getNodeById(movedGroupSnapshot, 'card-centro').position).toEqual(middleNode.position)
    expect(translatedEdges[0].manualRoute).toEqual({ axis: 'x', position: 510 })

    const movedSourceAnchor = getHandleAnchorPosition(
      getNodeById(movedGroupSnapshot, 'card-topo'),
      'bottom',
    )
    const movedTargetAnchor = getHandleAnchorPosition(
      getNodeById(movedGroupSnapshot, 'card-base'),
      'top',
    )
    const translatedLayout = computeOrthogonalLayout({
      sourceX: movedSourceAnchor.x,
      sourceY: movedSourceAnchor.y,
      targetX: movedTargetAnchor.x,
      targetY: movedTargetAnchor.y,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      route: translatedEdges[0].manualRoute,
    })

    expect(pathIntersectsRect(translatedLayout.segments, obstacleRect)).toBe(false)
    expect(
      translatedLayout.segments.some(
        (seg) => seg.orientation === 'vertical' && seg.fixedCoordinate === 510,
      ),
    ).toBe(true)
  })
})
