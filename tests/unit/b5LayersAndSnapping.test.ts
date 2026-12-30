import { describe, expect, it } from 'vitest'
import {
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type TextNodeRecord,
} from '@/core/domain/canvas'
import {
  getNodeLayerBounds,
  reorderNodeLayerInSnapshot,
  sortNodesByLayer,
} from '@/features/board/cardActions'
import { translateRoutes } from '@/features/board/edges/routeTranslation'
import {
  computeBoundingRect,
  computeSnap,
  GRID_STEP,
  snapCoordinateToGrid,
} from '@/features/board/snapping'

function makeTextNode(
  id: string,
  x: number,
  y: number,
  zIndex = 0,
  width = 200,
  height = 120,
): TextNodeRecord {
  return {
    id,
    canvasId: 'c1',
    type: 'text',
    position: { x, y },
    width,
    height,
    zIndex,
    schemaVersion: 1,
    createdAt: 1000,
    updatedAt: 1000,
    data: {
      title: `Nota ${id}`,
      content: richTextDocument(''),
      presentation: 'note',
    },
  }
}

function makeSnapshot(nodes: TextNodeRecord[], edges: EdgeRecord[] = []): CanvasSnapshot {
  return {
    canvas: {
      id: 'c1',
      workspaceId: 'w1',
      parentCanvasId: null,
      name: 'Canvas Teste',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 1000,
      updatedAt: 1000,
    },
    nodes,
    edges,
    groups: [],
  }
}

describe('NX-22 · Ordem das camadas', () => {
  it('desempata nós com mesmo zIndex preservando a ordem original', () => {
    const a = makeTextNode('a', 0, 0, 0)
    const b = makeTextNode('b', 10, 10, 0)
    const c = makeTextNode('c', 20, 20, 0)

    const ordered = sortNodesByLayer([a, b, c])
    expect(ordered.map((n) => n.id)).toEqual(['a', 'b', 'c'])
  })

  it('ordena com Para frente, Para trás, Para o topo e Para o fundo', () => {
    const initial = makeSnapshot([
      makeTextNode('a', 0, 0, 0),
      makeTextNode('b', 20, 20, 0),
      makeTextNode('c', 40, 40, 0),
    ])

    const aFront = reorderNodeLayerInSnapshot(initial, 'a', 'front', 2000)
    expect(aFront).not.toBeNull()
    expect(sortNodesByLayer(aFront!.nodes).map((n) => n.id)).toEqual(['b', 'c', 'a'])
    expect(sortNodesByLayer(aFront!.nodes).map((n) => n.zIndex)).toEqual([0, 1, 2])

    const cForward = reorderNodeLayerInSnapshot(aFront!, 'c', 'forward', 3000)
    expect(cForward).not.toBeNull()
    expect(sortNodesByLayer(cForward!.nodes).map((n) => n.id)).toEqual(['b', 'a', 'c'])

    const aBack = reorderNodeLayerInSnapshot(cForward!, 'a', 'back', 4000)
    expect(aBack).not.toBeNull()
    expect(sortNodesByLayer(aBack!.nodes).map((n) => n.id)).toEqual(['a', 'b', 'c'])

    const bBackward = reorderNodeLayerInSnapshot(aBack!, 'b', 'backward', 5000)
    expect(bBackward).not.toBeNull()
    expect(sortNodesByLayer(bBackward!.nodes).map((n) => n.id)).toEqual(['b', 'a', 'c'])
  })

  it('retorna null em extremos sem gerar alteração desnecessária', () => {
    const snapshot = makeSnapshot([
      makeTextNode('fundo', 0, 0, 0),
      makeTextNode('meio', 10, 10, 1),
      makeTextNode('topo', 20, 20, 2),
    ])

    expect(reorderNodeLayerInSnapshot(snapshot, 'topo', 'front')).toBeNull()
    expect(reorderNodeLayerInSnapshot(snapshot, 'topo', 'forward')).toBeNull()
    expect(reorderNodeLayerInSnapshot(snapshot, 'fundo', 'back')).toBeNull()
    expect(reorderNodeLayerInSnapshot(snapshot, 'fundo', 'backward')).toBeNull()
    expect(reorderNodeLayerInSnapshot(snapshot, 'inexistente', 'front')).toBeNull()
  })

  it('informa limites corretos da camada', () => {
    const nodes = [
      makeTextNode('fundo', 0, 0, 0),
      makeTextNode('meio', 10, 10, 1),
      makeTextNode('topo', 20, 20, 2),
    ]

    expect(getNodeLayerBounds(nodes, 'fundo')).toEqual({
      index: 0,
      total: 3,
      isTop: false,
      isBottom: true,
    })
    expect(getNodeLayerBounds(nodes, 'meio')).toEqual({
      index: 1,
      total: 3,
      isTop: false,
      isBottom: false,
    })
    expect(getNodeLayerBounds(nodes, 'topo')).toEqual({
      index: 2,
      total: 3,
      isTop: true,
      isBottom: false,
    })
    expect(getNodeLayerBounds(nodes, 'ausente')).toBeNull()
  })
})

describe('NX-03 · Atração à grade e guias de alinhamento', () => {
  it('atrai coordenadas positivas e negativas à grade de passo 24 sem -0', () => {
    expect(snapCoordinateToGrid(22, GRID_STEP)).toBe(24)
    expect(snapCoordinateToGrid(2, GRID_STEP)).toBe(0)
    expect(snapCoordinateToGrid(-3, GRID_STEP)).toBe(0)
    expect(Object.is(snapCoordinateToGrid(-3, GRID_STEP), -0)).toBe(false)
    expect(snapCoordinateToGrid(-20, GRID_STEP)).toBe(-24)
  })

  it('respeita limiar de atração e desativa quando solicitado', () => {
    const offGrid = computeSnap({
      movingRect: { x: 12, y: 12, width: 100, height: 80 },
      otherRects: [],
      gridStep: 24,
      threshold: 6,
    })
    expect(offGrid.dx).toBe(0)
    expect(offGrid.dy).toBe(0)
    expect(offGrid.snappedX).toBe(false)
    expect(offGrid.snappedY).toBe(false)

    const nearGrid = computeSnap({
      movingRect: { x: 21, y: -2, width: 100, height: 80 },
      otherRects: [],
      gridStep: 24,
      threshold: 6,
    })
    expect(nearGrid.dx).toBe(3)
    expect(nearGrid.dy).toBe(2)
    expect(nearGrid.snappedX).toBe(true)
    expect(nearGrid.snappedY).toBe(true)

    const disabled = computeSnap({
      movingRect: { x: 21, y: 21, width: 100, height: 80 },
      otherRects: [{ id: 'b', x: 22, y: 22, width: 100, height: 80 }],
      snapToGrid: false,
      snapToCards: false,
    })
    expect(disabled).toEqual({
      dx: 0,
      dy: 0,
      snappedX: false,
      snappedY: false,
      guides: [],
    })
  })

  it('gera guias de alinhamento entre cartões priorizando cartão sobre grade', () => {
    const result = computeSnap({
      movingRect: { x: 103, y: 200, width: 120, height: 80 },
      otherRects: [{ id: 'ref', x: 100, y: 40, width: 120, height: 80 }],
      gridStep: 24,
      threshold: 6,
    })

    // Esquerda do cartão ref está em x=100 (distância 3), mais prioritária que grade x=96 (distância 7)
    expect(result.dx).toBe(-3)
    expect(result.snappedX).toBe(true)
    expect(result.guides).toContainEqual(
      expect.objectContaining({ axis: 'x', position: 100 }),
    )
  })

  it('preserva deslocamento relativo em seleção/grupo e acompanha rotas manuais', () => {
    const nodeA = makeTextNode('a', 100, 100, 0, 120, 80)
    const nodeB = makeTextNode('b', 340, 100, 0, 120, 80)
    const other = makeTextNode('ref', 100, 300, 0, 120, 80)

    const rawDx = 4
    const rawDy = 0
    const movingRect = computeBoundingRect([
      { x: nodeA.position.x + rawDx, y: nodeA.position.y + rawDy, width: nodeA.width, height: nodeA.height },
      { x: nodeB.position.x + rawDx, y: nodeB.position.y + rawDy, width: nodeB.width, height: nodeB.height },
    ])!

    const snap = computeSnap({
      movingRect,
      otherRects: [{ id: other.id, x: other.position.x, y: other.position.y, width: other.width, height: other.height }],
      gridStep: 24,
      threshold: 6,
    })

    const finalDx = rawDx + snap.dx
    const finalDy = rawDy + snap.dy
    expect(finalDx).toBe(0)
    // y=100 atrai para a grade y=96 (4 * 24)
    expect(finalDy).toBe(-4)

    const edge: EdgeRecord = {
      id: 'e1',
      canvasId: 'c1',
      source: 'a',
      target: 'b',
      sourceHandle: 'right',
      targetHandle: 'left',
      label: '',
      path: 'orthogonal',
      color: '#ef4e03',
      direction: 'forward',
      manualRoute: { axis: 'x', position: 280 },
      createdAt: 1000,
      updatedAt: 1000,
    }

    const shiftX = 24
    const shiftY = 48
    const movedNodes = [
      { ...nodeA, position: { x: nodeA.position.x + shiftX, y: nodeA.position.y + shiftY } },
      { ...nodeB, position: { x: nodeB.position.x + shiftX, y: nodeB.position.y + shiftY } },
    ]
    // Distância relativa entre A e B preservada
    expect(movedNodes[1]!.position.x - movedNodes[0]!.position.x).toBe(
      nodeB.position.x - nodeA.position.x,
    )
    const translated = translateRoutes([edge], [nodeA, nodeB], movedNodes)
    expect(translated[0]?.manualRoute?.position).toBe(280 + shiftX)
  })
})
