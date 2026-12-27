import '@testing-library/jest-dom/vitest'
import { useEffect } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  Position,
  ReactFlowProvider,
  useStoreApi,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  richTextDocument,
  type EdgeRecord,
  type ShapeNodeRecord,
  type TextNodeRecord,
} from '../../src/core/domain/canvas'
import {
  AUTO_DARK_TITLE,
  AUTO_LIGHT_TITLE,
  computeTextNodeContrast,
  nodeRecordToBackdropLayer,
} from '../../src/features/board/contrast'
import { BoardEdge } from '../../src/features/board/edges/BoardEdge'
import { SIDE_HANDLES, type SideHandle } from '../../src/features/board/edges/reconnect'
import {
  TRIANGLE_SVG_POINTS,
  getShapeAnchorPoint,
  getShapeHandleOffset,
  getTriangleVertices,
  isPointInTriangle,
  isPointOnShapeContour,
} from '../../src/features/board/edges/shapeGeometry'
import { ShapeNode } from '../../src/features/board/nodes/ShapeNode'
import type {
  BoardEdge as BoardEdgeType,
  NodeInteractionCallbacks,
  ShapeNodeData,
} from '../../src/features/board/types'

afterEach(() => {
  cleanup()
})

function makeCallbacks(
  overrides: Partial<NodeInteractionCallbacks> = {},
): NodeInteractionCallbacks {
  return {
    isConnecting: false,
    connectSourceId: null,
    connectKeyboardTargetId: null,
    editingNodeId: null,
    singleSelectedNodeId: null,
    resizingNodeId: null,
    resizingHandle: null,
    propertiesOpenNodeId: null,
    borderPreviewNodeId: null,
    borderPreviewColor: null,
    onStartEdit: vi.fn(),
    onConfirmEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onTogglePresentation: vi.fn(),
    onToggleProperties: vi.fn(),
    onCloseProperties: vi.fn(),
    onUpdateImage: vi.fn(),
    onNavigateTarget: vi.fn(),
    onRequestRemoveReference: vi.fn(),
    onDuplicateNode: vi.fn(),
    onDeleteNode: vi.fn(),
    onStartConnectFromNode: vi.fn(),
    onHandleConnectClick: vi.fn(),
    onStartResize: vi.fn(),
    onApplyNumericResize: vi.fn(),
    onNotify: vi.fn(),
    ...overrides,
  }
}

function makeShapeRecord(overrides: Partial<ShapeNodeRecord> = {}): ShapeNodeRecord {
  return {
    id: 'tri-1',
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 100, y: 200 },
    width: 200,
    height: 120,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      kind: 'triangle',
      title: 'Pico',
    },
    ...overrides,
  }
}

function makeTextRecord(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'nota-1',
    canvasId: 'canvas-1',
    type: 'text',
    position: { x: 100, y: 100 },
    width: 80,
    height: 40,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    style: {
      fillOpacity: 0,
    },
    data: {
      title: 'Nota transparente',
      content: richTextDocument('Conteúdo'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function makeShapeNodeProps(
  record: ShapeNodeRecord,
  selected: boolean,
  callbacks: NodeInteractionCallbacks,
): NodeProps<Node<ShapeNodeData, 'shape'>> {
  return {
    id: record.id,
    type: 'shape',
    data: { record, callbacks },
    selected,
    dragging: false,
    zIndex: 0,
    isConnectable: true,
    positionAbsoluteX: record.position.x,
    positionAbsoluteY: record.position.y,
    draggable: true,
    selectable: true,
    deletable: true,
  }
}

function FlowStoreSync({ nodes }: { nodes: Node[] }) {
  const store = useStoreApi()
  useEffect(() => {
    store.getState().setNodes(nodes)
  }, [nodes, store])
  return null
}

function makeFlowShapeNode(record: ShapeNodeRecord): Node {
  return {
    id: record.id,
    type: 'shape',
    position: record.position,
    width: record.width,
    height: record.height,
    measured: { width: record.width, height: record.height },
    data: { record },
  }
}

function makeEdgeProps(
  record: EdgeRecord,
  overrides: Partial<EdgeProps<BoardEdgeType>> = {},
): EdgeProps<BoardEdgeType> {
  return {
    id: record.id,
    source: record.source,
    target: record.target,
    sourceHandleId: record.sourceHandle ?? null,
    targetHandleId: record.targetHandle ?? null,
    sourceX: 0,
    sourceY: 0,
    targetX: 0,
    targetY: 0,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    selected: false,
    data: {
      record,
      onReconnect: vi.fn(),
      onRoute: vi.fn(),
    },
    ...overrides,
  }
}

describe('C3 · M12/M13 — Geometria do triângulo, elipse e âncoras no contorno', () => {
  it('calcula vértices e âncoras nos quatro lados do triângulo com largura e altura independentes', () => {
    const rects = [
      { x: 100, y: 200, width: 200, height: 120 },
      { x: 40, y: 60, width: 320, height: 64 },
      { x: -80, y: 20, width: 72, height: 240 },
    ]

    for (const rect of rects) {
      const [top, bottomLeft, bottomRight] = getTriangleVertices(rect)
      expect(top).toEqual({ x: rect.x + rect.width / 2, y: rect.y })
      expect(bottomLeft).toEqual({ x: rect.x, y: rect.y + rect.height })
      expect(bottomRight).toEqual({ x: rect.x + rect.width, y: rect.y + rect.height })

      expect(getShapeAnchorPoint('triangle', rect, 'top')).toEqual({
        x: rect.x + rect.width * 0.5,
        y: rect.y,
      })
      expect(getShapeAnchorPoint('triangle', rect, 'right')).toEqual({
        x: rect.x + rect.width * 0.75,
        y: rect.y + rect.height * 0.5,
      })
      expect(getShapeAnchorPoint('triangle', rect, 'bottom')).toEqual({
        x: rect.x + rect.width * 0.5,
        y: rect.y + rect.height,
      })
      expect(getShapeAnchorPoint('triangle', rect, 'left')).toEqual({
        x: rect.x + rect.width * 0.25,
        y: rect.y + rect.height * 0.5,
      })

      for (const side of SIDE_HANDLES) {
        const anchor = getShapeAnchorPoint('triangle', rect, side)
        expect(isPointOnShapeContour('triangle', rect, anchor, 0.01)).toBe(true)
      }
    }
  })

  it('mantém os quatro conectores sobre o contorno visível da elipse horizontal e vertical', () => {
    const horizontalEllipse = { x: 50, y: 80, width: 260, height: 96 }
    const verticalEllipse = { x: 120, y: 40, width: 88, height: 220 }

    for (const rect of [horizontalEllipse, verticalEllipse]) {
      for (const side of SIDE_HANDLES) {
        const anchor = getShapeAnchorPoint('circle', rect, side)
        expect(isPointOnShapeContour('circle', rect, anchor, 0.01)).toBe(true)
      }
    }
  })

  it('translada todas as âncoras exatamente pelo vetor de movimento em grupo', () => {
    const dx = 145
    const dy = -68
    const rect = { x: 100, y: 200, width: 240, height: 140 }
    const movedRect = { ...rect, x: rect.x + dx, y: rect.y + dy }

    for (const kind of ['circle', 'triangle'] as const) {
      for (const side of SIDE_HANDLES) {
        const before = getShapeAnchorPoint(kind, rect, side)
        const after = getShapeAnchorPoint(kind, movedRect, side)
        expect(after).toEqual({ x: before.x + dx, y: before.y + dy })
      }
    }
  })

  it('detecta pontos internos e externos ao triângulo para hit-test de contraste', () => {
    const rect = { x: 100, y: 100, width: 200, height: 200 }

    // Vértices, arestas e interior
    expect(isPointInTriangle(200, 100, rect)).toBe(true)
    expect(isPointInTriangle(100, 300, rect)).toBe(true)
    expect(isPointInTriangle(300, 300, rect)).toBe(true)
    expect(isPointInTriangle(200, 220, rect)).toBe(true)
    expect(isPointInTriangle(150, 200, rect)).toBe(true)
    expect(isPointInTriangle(250, 200, rect)).toBe(true)

    // Cantos vazios do retângulo delimitador fora das arestas inclinadas
    expect(isPointInTriangle(110, 110, rect)).toBe(false)
    expect(isPointInTriangle(290, 110, rect)).toBe(false)
    expect(isPointInTriangle(130, 200, rect)).toBe(false)
    expect(isPointInTriangle(270, 200, rect)).toBe(false)
  })

  it('calcula contraste automático respeitando o polígono real do triângulo em contrast.ts', () => {
    const whiteTriangle = makeShapeRecord({
      id: 'tri-branco',
      position: { x: 0, y: 0 },
      width: 400,
      height: 400,
      zIndex: -1,
      style: { backgroundColor: '#FFFFFF', fillOpacity: 1 },
      data: { kind: 'triangle', title: '' },
    })
    const triangleLayer = nodeRecordToBackdropLayer(whiteTriangle, 0, 'dark')
    expect(triangleLayer.shape).toBe('triangle')

    // Nota transparente no canto superior esquerdo (dentro do bounding box, mas fora do triângulo)
    const outsideCorner = computeTextNodeContrast({
      node: makeTextRecord({ position: { x: 10, y: 10 }, width: 60, height: 40 }),
      rect: { x: 10, y: 10, width: 60, height: 40 },
      zIndex: 5,
      orderIndex: 1,
      layers: [triangleLayer],
      theme: 'dark',
    })
    expect(outsideCorner.tone).toBe('light')
    expect(outsideCorner.titleColor).toBe(AUTO_LIGHT_TITLE)
    expect(outsideCorner.uncertain).toBe(false)

    // Nota transparente na região inferior central (totalmente dentro do triângulo branco)
    const insideBody = computeTextNodeContrast({
      node: makeTextRecord({ position: { x: 140, y: 280 }, width: 120, height: 80 }),
      rect: { x: 140, y: 280, width: 120, height: 80 },
      zIndex: 5,
      orderIndex: 1,
      layers: [triangleLayer],
      theme: 'dark',
    })
    expect(insideBody.tone).toBe('dark')
    expect(insideBody.titleColor).toBe(AUTO_DARK_TITLE)
    expect(insideBody.uncertain).toBe(false)

    // Nota transparente cruzando a aresta inclinada esquerda
    const straddlingEdge = computeTextNodeContrast({
      node: makeTextRecord({ position: { x: 50, y: 180 }, width: 120, height: 60 }),
      rect: { x: 50, y: 180, width: 120, height: 60 },
      zIndex: 5,
      orderIndex: 1,
      layers: [triangleLayer],
      theme: 'dark',
    })
    expect(straddlingEdge.uncertain).toBe(true)
    expect(straddlingEdge.uncertainReason).toBe('mixed-backdrop')
  })

  it('renderiza ShapeNode triângulo com SVG, borda real, prévia de contorno e handles no contorno', () => {
    const record = makeShapeRecord({
      id: 'tri-render',
      style: {
        backgroundColor: '#2B3A42',
        borderColor: '#6F8F72',
        fillOpacity: 0.75,
      },
      data: { kind: 'triangle', title: '' },
    })

    const { rerender } = render(
      <ReactFlowProvider>
        <ShapeNode {...makeShapeNodeProps(record, false, makeCallbacks())} />
      </ReactFlowProvider>,
    )

    const card = screen.getByTestId('node-tri-render')
    expect(card).toHaveAttribute('data-shape-kind', 'triangle')
    expect(card).toHaveAttribute('aria-label', 'Triângulo')
    expect(card).toHaveAttribute('data-fill-opacity', '75')
    expect(card.style.getPropertyValue('--nexora-shape-fill')).toBe('rgba(43, 58, 66, 0.75)')
    expect(card.style.getPropertyValue('--nexora-shape-stroke')).toBe('#6F8F72')

    const svg = screen.getByTestId('shape-triangle-svg-tri-render')
    const polygon = svg.querySelector('polygon')
    expect(polygon).not.toBeNull()
    expect(polygon).toHaveAttribute('points', TRIANGLE_SVG_POINTS)

    // Verifica os quatro conectores posicionados no contorno do triângulo
    const expectedSides: Array<{ side: SideHandle; label: string }> = [
      { side: 'top', label: 'Conector superior' },
      { side: 'right', label: 'Conector direito' },
      { side: 'bottom', label: 'Conector inferior' },
      { side: 'left', label: 'Conector esquerdo' },
    ]
    for (const { side, label } of expectedSides) {
      const handle = screen.getByLabelText(label)
      const offset = getShapeHandleOffset('triangle', side)
      expect(handle.style.left).toBe(`${offset.leftPercent}%`)
      expect(handle.style.top).toBe(`${offset.topPercent}%`)
    }

    // Verifica prévia real de contorno durante seleção
    rerender(
      <ReactFlowProvider>
        <ShapeNode
          {...makeShapeNodeProps(
            record,
            true,
            makeCallbacks({
              singleSelectedNodeId: record.id,
              borderPreviewNodeId: record.id,
              borderPreviewColor: '#38BDF8',
            }),
          )}
        />
      </ReactFlowProvider>,
    )

    expect(card).toHaveAttribute('data-selected', 'true')
    expect(card).toHaveAttribute('data-border-preview', 'true')
    expect(card.style.getPropertyValue('--nexora-border-preview-color')).toBe('#38BDF8')
    expect(card.style.getPropertyValue('--nexora-shape-stroke')).toBe('#38BDF8')
  })

  it('renderiza título e corpo internos sem expor o nome indexável e abre a edição no duplo clique', () => {
    const onStartEdit = vi.fn()
    const callbacks = makeCallbacks({ onStartEdit })
    const record = makeShapeRecord({
      id: 'shape-content',
      data: {
        kind: 'rectangle',
        title: 'nome-interno-para-busca',
        contentTitle: 'Título visível',
        content: richTextDocument('Corpo visível'),
      },
    })

    render(
      <ReactFlowProvider>
        <ShapeNode
          {...makeShapeNodeProps(record, true, { ...callbacks, singleSelectedNodeId: record.id })}
        />
      </ReactFlowProvider>,
    )

    const card = screen.getByTestId('node-shape-content')
    expect(screen.getByTestId('shape-content-title')).toHaveTextContent('Título visível')
    expect(screen.getByTestId('shape-content-body')).toHaveTextContent('Corpo visível')
    expect(card).not.toHaveTextContent('nome-interno-para-busca')

    fireEvent.click(screen.getByRole('button', { name: 'Editar texto da forma' }))
    expect(onStartEdit).toHaveBeenCalledWith(record.id)
    onStartEdit.mockClear()

    fireEvent.doubleClick(card)
    expect(onStartEdit).toHaveBeenCalledWith(record.id)
  })

  it('ancora BoardEdge no contorno do triângulo e da elipse após redimensionamento e movimento em grupo', () => {
    const triangle = makeShapeRecord({
      id: 'tri-edge',
      position: { x: 100, y: 100 },
      width: 200,
      height: 120,
      data: { kind: 'triangle', title: 'Origem' },
    })
    const ellipse = makeShapeRecord({
      id: 'elipse-edge',
      position: { x: 460, y: 120 },
      width: 180,
      height: 80,
      data: { kind: 'circle', title: 'Destino' },
    })
    const edgeRecord: EdgeRecord = {
      id: 'edge-tri-elipse',
      canvasId: 'canvas-1',
      source: triangle.id,
      target: ellipse.id,
      sourceHandle: 'right',
      targetHandle: 'left',
      label: 'liga',
      path: 'straight',
      direction: 'forward',
      color: '#878783',
      createdAt: 100,
      updatedAt: 100,
    }

    const { container, rerender } = render(
      <ReactFlowProvider>
        <FlowStoreSync nodes={[makeFlowShapeNode(triangle), makeFlowShapeNode(ellipse)]} />
        <svg>
          <BoardEdge
            {...makeEdgeProps(edgeRecord, {
              sourceX: 300,
              sourceY: 160,
              targetX: 460,
              targetY: 160,
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
            })}
          />
        </svg>
      </ReactFlowProvider>,
    )

    // Triângulo right = (100 + 0.75 * 200, 100 + 60) = (250, 160) — não no vazio x=300
    // Elipse left = (460, 120 + 40) = (460, 160)
    const getEdgePathD = () =>
      container.querySelector<SVGPathElement>('path.react-flow__edge-path')?.getAttribute('d') ?? ''

    expect(getEdgePathD()).toBe('M 250,160L 460,160')

    // Redimensiona triângulo (largura/altura independentes) e elipse (vertical)
    const resizedTriangle: ShapeNodeRecord = {
      ...triangle,
      width: 280,
      height: 160,
    }
    const resizedEllipse: ShapeNodeRecord = {
      ...ellipse,
      width: 90,
      height: 200,
    }

    rerender(
      <ReactFlowProvider>
        <FlowStoreSync
          nodes={[makeFlowShapeNode(resizedTriangle), makeFlowShapeNode(resizedEllipse)]}
        />
        <svg>
          <BoardEdge
            {...makeEdgeProps(edgeRecord, {
              sourceX: 380,
              sourceY: 180,
              targetX: 460,
              targetY: 220,
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
            })}
          />
        </svg>
      </ReactFlowProvider>,
    )

    // Triângulo right = (100 + 0.75 * 280, 100 + 80) = (310, 180)
    // Elipse left = (460, 120 + 100) = (460, 220)
    expect(getEdgePathD()).toBe('M 310,180L 460,220')

    // Movimento em grupo (+50, +30)
    const movedTriangle: ShapeNodeRecord = {
      ...resizedTriangle,
      position: { x: 150, y: 130 },
    }
    const movedEllipse: ShapeNodeRecord = {
      ...resizedEllipse,
      position: { x: 510, y: 150 },
    }

    rerender(
      <ReactFlowProvider>
        <FlowStoreSync nodes={[makeFlowShapeNode(movedTriangle), makeFlowShapeNode(movedEllipse)]} />
        <svg>
          <BoardEdge
            {...makeEdgeProps(edgeRecord, {
              sourceX: 430,
              sourceY: 210,
              targetX: 510,
              targetY: 250,
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
            })}
          />
        </svg>
      </ReactFlowProvider>,
    )

    // Triângulo right = (150 + 210, 130 + 80) = (360, 210)
    // Elipse left = (510, 150 + 100) = (510, 250)
    expect(getEdgePathD()).toBe('M 360,210L 510,250')
  })
})
