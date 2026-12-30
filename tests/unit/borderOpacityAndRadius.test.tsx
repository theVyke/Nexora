import '@testing-library/jest-dom/vitest'
import { ReactFlowProvider } from '@xyflow/react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  nodeStyleSchema,
  richTextDocument,
  type CanvasSnapshot,
  type ImageNodeRecord,
  type NodeRecord,
  type ShapeNodeRecord,
  type TextNodeRecord,
} from '../../src/core/domain/canvas'
import { parseWorkspaceBackup, serializeWorkspaceBackup } from '../../src/core/domain/backup'
import { ImageRepositoryContext } from '../../src/features/board/ImageRepository'
import type { DataRepository } from '../../src/core/repositories/data-repository'
import {
  areNodeStylesEqual,
  DEFAULT_NODE_BORDER_RADIUS,
  getCardVisualStyle,
  normalizeNodeStyle,
  resolveEffectiveBorderRadius,
  resolveNodeStyle,
  supportsBorderRadius,
} from '../../src/features/board/nodeStyle'
import { NodeInspector } from '../../src/features/board/overlays/NodeInspector'
import { TextNode } from '../../src/features/board/nodes/TextNode'
import { ImageNode } from '../../src/features/board/nodes/ImageNode'
import { ShapeNode } from '../../src/features/board/nodes/ShapeNode'
import { CanvasPreview } from '../../src/features/dashboard/CanvasPreview'
import type { NodeInteractionCallbacks } from '../../src/features/board/types'

afterEach(() => {
  cleanup()
})

const noop = () => {}

const stubRepository = {
  getCanvasSnapshot: async () => null,
  getCanvas: async () => null,
  getImage: async () => null,
  close: () => {},
} as unknown as DataRepository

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
    onStartEdit: noop,
    onConfirmEdit: noop,
    onCancelEdit: noop,
    onTogglePresentation: noop,
    onToggleProperties: noop,
    onCloseProperties: noop,
    onUpdateImage: noop,
    onNavigateTarget: noop,
    onRequestRemoveReference: noop,
    onDuplicateNode: noop,
    onDeleteNode: noop,
    onStartConnectFromNode: noop,
    onHandleConnectClick: noop,
    onStartResize: noop,
    onApplyNumericResize: noop,
    onNotify: noop,
    ...overrides,
  }
}

function makeNoteNode(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'nota-1',
    canvasId: 'canvas-1',
    type: 'text',
    position: { x: 40, y: 40 },
    width: 200,
    height: 120,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Nota de teste',
      content: richTextDocument('Corpo'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function makeImageNode(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'img-1',
    canvasId: 'canvas-1',
    type: 'image',
    position: { x: 300, y: 40 },
    width: 240,
    height: 180,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Imagem de teste',
      description: '',
      src: '/cais-velho.png',
      detailsVisible: true,
    },
    ...overrides,
  }
}

function makeShapeNode(
  kind: 'rectangle' | 'circle' | 'triangle',
  overrides: Partial<ShapeNodeRecord> = {},
): ShapeNodeRecord {
  return {
    id: `shape-${kind}`,
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 80, y: 260 },
    width: 160,
    height: 100,
    zIndex: 2,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: { kind, title: kind },
    ...overrides,
  }
}

describe('NX-24 e NX-28 — Schema, backup e compatibilidade legada', () => {
  it('valida borderOpacity e borderRadius no nodeStyleSchema e aceita legado sem os campos', () => {
    expect(nodeStyleSchema.parse({})).toEqual({})
    expect(nodeStyleSchema.parse({ borderOpacity: 0, borderRadius: 0 })).toEqual({
      borderOpacity: 0,
      borderRadius: 0,
    })
    expect(nodeStyleSchema.parse({ borderOpacity: 0.5, borderRadius: 24 })).toEqual({
      borderOpacity: 0.5,
      borderRadius: 24,
    })

    expect(() => nodeStyleSchema.parse({ borderOpacity: -0.1 })).toThrow()
    expect(() => nodeStyleSchema.parse({ borderOpacity: 1.1 })).toThrow()
    expect(() => nodeStyleSchema.parse({ borderRadius: -1 })).toThrow()
  })

  it('preserva borderOpacity e borderRadius em round-trip do backup estrito', () => {
    const note = makeNoteNode({
      style: {
        backgroundColor: '#212A2E',
        borderColor: '#EF4E03',
        borderOpacity: 0.35,
        borderRadius: 18,
      },
    })
    const legacy = makeNoteNode({ id: 'nota-legado' })

    const json = serializeWorkspaceBackup(
      {
        id: 'ws-1',
        name: 'Projeto',
        description: '',
        createdAt: 100,
        updatedAt: 100,
      },
      [
        {
          canvas: {
            id: 'canvas-1',
            workspaceId: 'ws-1',
            parentCanvasId: null,
            name: 'Principal',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: 100,
            updatedAt: 100,
          },
          nodes: [note, legacy],
          edges: [],
          groups: [],
        },
      ],
      123456,
    )

    const parsed = parseWorkspaceBackup(json)
    expect(parsed.canvases[0]?.nodes[0]?.style?.borderOpacity).toBe(0.35)
    expect(parsed.canvases[0]?.nodes[0]?.style?.borderRadius).toBe(18)
    expect(parsed.canvases[0]?.nodes[1]?.style).toBeUndefined()
  })
})

describe('NX-24 e NX-28 — Helpers de estilo e geometria', () => {
  it('resolve opacidade do contorno independente do preenchimento e limita raio à metade do lado menor', () => {
    const note = makeNoteNode({
      width: 200,
      height: 100,
      style: {
        backgroundColor: '#212A2E',
        fillOpacity: 0.2,
        borderColor: '#EF4E03',
        borderOpacity: 0.5,
        borderRadius: 999,
      },
    })

    const resolved = resolveNodeStyle(note)
    expect(resolved.fillOpacity).toBe(0.2)
    expect(resolved.borderOpacity).toBe(0.5)
    expect(resolved.isBorderRadiusCustom).toBe(true)
    expect(resolved.borderRadius).toBe(50)

    const visual = getCardVisualStyle(note, false)
    expect(visual.borderOpacityPercent).toBe(50)
    expect(visual.fillOpacityPercent).toBe(20)
    expect(visual.cardStyle?.backgroundColor).toBe('rgba(33, 42, 46, 0.2)')
    expect(visual.cardStyle?.borderColor).toBe('rgba(239, 78, 3, 0.5)')
    expect(visual.cardStyle?.borderRadius).toBe('50px')
  })

  it('mantém fallback legado e desabilita borderRadius para círculo e triângulo', () => {
    const legacy = makeNoteNode()
    expect(resolveNodeStyle(legacy).borderOpacity).toBe(1)
    expect(resolveNodeStyle(legacy).isBorderRadiusCustom).toBe(false)
    expect(resolveEffectiveBorderRadius(legacy, 6)).toBe(6)
    expect(resolveEffectiveBorderRadius(legacy, 8)).toBe(8)
    expect(resolveEffectiveBorderRadius(legacy, 10)).toBe(10)

    const square = makeNoteNode({ style: { borderRadius: 0 } })
    expect(resolveEffectiveBorderRadius(square, 10)).toBe(0)

    const rect = makeShapeNode('rectangle', { style: { borderRadius: 20 } })
    const circle = makeShapeNode('circle', { style: { borderRadius: 20 } })
    const triangle = makeShapeNode('triangle', { style: { borderRadius: 20 } })

    expect(supportsBorderRadius(rect)).toBe(true)
    expect(supportsBorderRadius(circle)).toBe(false)
    expect(supportsBorderRadius(triangle)).toBe(false)

    expect(normalizeNodeStyle({ borderRadius: 20 }, circle)).toBeUndefined()
    expect(normalizeNodeStyle({ borderRadius: 20 }, triangle)).toBeUndefined()
    expect(normalizeNodeStyle({ borderRadius: 20 }, rect)).toEqual({ borderRadius: 20 })
    expect(normalizeNodeStyle({ borderRadius: DEFAULT_NODE_BORDER_RADIUS }, rect)).toEqual({
      borderRadius: DEFAULT_NODE_BORDER_RADIUS,
    })

    expect(areNodeStylesEqual({ borderOpacity: 0.5 }, { borderOpacity: 0.5 })).toBe(true)
    expect(areNodeStylesEqual({ borderOpacity: 0.5 }, { borderOpacity: 0.6 })).toBe(false)
    expect(areNodeStylesEqual({ borderRadius: 0 }, { borderRadius: 12 })).toBe(false)
    expect(areNodeStylesEqual({ borderRadius: undefined }, { borderRadius: 0 })).toBe(false)
  })
})

describe('NX-24 e NX-28 — Renderizadores e miniaturas SVG', () => {
  it('mantém data-border-opacity=0 e seleção visível em nota e imagem com contorno transparente', () => {
    const note = makeNoteNode({
      style: { fillOpacity: 0, borderOpacity: 0, borderRadius: 0 },
    })
    const image = makeImageNode({
      style: { borderOpacity: 0.4, borderRadius: 24 },
    })
    const callbacks = makeCallbacks({ singleSelectedNodeId: note.id })

    render(
      <ImageRepositoryContext.Provider value={stubRepository}>
        <ReactFlowProvider>
          <TextNode
            id={note.id}
            type="text"
            selected
            dragging={false}
            zIndex={0}
            isConnectable
            positionAbsoluteX={0}
            positionAbsoluteY={0}
            draggable
            selectable
            deletable
            data={{ record: note, callbacks }}
          />
          <ImageNode
            id={image.id}
            type="image"
            selected={false}
            dragging={false}
            zIndex={1}
            isConnectable
            positionAbsoluteX={0}
            positionAbsoluteY={0}
            draggable
            selectable
            deletable
            data={{ record: image, callbacks }}
          />
        </ReactFlowProvider>
      </ImageRepositoryContext.Provider>,
    )

    const noteEl = screen.getByTestId(`node-${note.id}`)
    expect(noteEl).toHaveAttribute('data-selected', 'true')
    expect(noteEl).toHaveAttribute('data-fill-opacity', '0')
    expect(noteEl).toHaveAttribute('data-border-opacity', '0')
    expect(noteEl.style.borderRadius).toBe('0px')

    const imageEl = screen.getByTestId(`node-${image.id}`)
    expect(imageEl).toHaveAttribute('data-border-opacity', '40')
    expect(imageEl.style.borderRadius).toBe('24px')
    expect(imageEl.style.getPropertyValue('--nexora-card-radius')).toBe('24px')
  })

  it('não aplica borderRadius a círculo ou triângulo, mantendo sua geometria própria', () => {
    const circle = makeShapeNode('circle', { style: { borderRadius: 0, borderOpacity: 0.5 } })
    const triangle = makeShapeNode('triangle', { style: { borderRadius: 0, borderOpacity: 0.5 } })
    const callbacks = makeCallbacks()

    render(
      <ReactFlowProvider>
        <ShapeNode
          id={circle.id}
          type="shape"
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          draggable
          selectable
          deletable
          data={{ record: circle, callbacks }}
        />
        <ShapeNode
          id={triangle.id}
          type="shape"
          selected={false}
          dragging={false}
          zIndex={0}
          isConnectable
          positionAbsoluteX={0}
          positionAbsoluteY={0}
          draggable
          selectable
          deletable
          data={{ record: triangle, callbacks }}
        />
      </ReactFlowProvider>,
    )

    expect(screen.getByTestId(`node-${circle.id}`).style.borderRadius).toBe('')
    expect(screen.getByTestId(`node-${triangle.id}`).style.borderRadius).toBe('')
    expect(screen.getByTestId(`node-${circle.id}`)).toHaveAttribute('data-border-opacity', '50')
    expect(screen.getByTestId(`node-${triangle.id}`)).toHaveAttribute('data-border-opacity', '50')
  })

  it('reflete strokeOpacity e rx (com clipPath na imagem) na miniatura CanvasPreview', () => {
    const nodes: NodeRecord[] = [
      makeNoteNode({ style: { borderOpacity: 0.25, borderRadius: 0 } }),
      makeImageNode({ style: { borderOpacity: 0.6, borderRadius: 16 } }),
      makeShapeNode('circle', { style: { borderOpacity: 0.3, borderRadius: 0 } }),
    ]
    const snapshot: CanvasSnapshot = {
      canvas: {
        id: 'canvas-1',
        workspaceId: 'ws-1',
        parentCanvasId: null,
        name: 'Teste',
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        createdAt: 100,
        updatedAt: 100,
      },
      nodes,
      edges: [],
      groups: [],
    }

    const { container } = render(
      <ImageRepositoryContext.Provider value={stubRepository}>
        <CanvasPreview snapshot={snapshot} />
      </ImageRepositoryContext.Provider>,
    )

    const rects = Array.from(container.querySelectorAll('rect'))
    expect(rects.some((r) => r.getAttribute('rx') === '0' && r.getAttribute('stroke-opacity') === '0.25')).toBe(true)
    expect(rects.some((r) => r.getAttribute('rx') === '16' && r.getAttribute('stroke-opacity') === '0.6')).toBe(true)
    expect(container.querySelector('clipPath rect[rx="16"]')).not.toBeNull()
    expect(container.querySelector('ellipse[stroke-opacity="0.3"]')).not.toBeNull()
  })
})

describe('NX-24 e NX-28 — Interação e histórico B1 no NodeInspector', () => {
  it('agrupa gesto de opacidade do contorno em prévia, confirma no pointerup e cancela com Esc', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()
    const onClose = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode()}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={onClose}
      />,
      { wrapper: ReactFlowProvider },
    )

    const slider = screen.getByRole('slider', { name: 'Opacidade do contorno' })

    // Cancelar com Escape não fecha o painel nem grava
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '25' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ borderOpacity: 0.25 })
    fireEvent.keyDown(slider, { key: 'Escape' })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Gesto completo: vários valores -> 1 único commit
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '70' } })
    fireEvent.change(slider, { target: { value: '40' } })
    expect(onUpdateStyle).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider)
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ borderOpacity: 0.4 })

    // Atalho rápido
    const presets = screen.getByRole('group', { name: 'Atalhos de opacidade do contorno' })
    fireEvent.click(within(presets).getByRole('button', { name: '0%' }))
    expect(onUpdateStyle).toHaveBeenCalledTimes(2)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ borderOpacity: 0 })
  })

  it('controla raio dos cantos por slider e campo numérico, limita ao lado menor e oculta em círculo/triângulo', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()

    const { rerender } = render(
      <NodeInspector
        record={makeNoteNode({ width: 200, height: 100 })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const slider = screen.getByRole('slider', { name: 'Raio dos cantos' })
    const numInput = screen.getByRole('spinbutton', { name: 'Valor numérico do raio dos cantos' })
    expect(slider).toHaveAttribute('max', '50')

    // Digitar acima do máximo clampa para metade do lado menor (50) e confirma no Enter
    fireEvent.change(numInput, { target: { value: '99' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ borderRadius: 50 })
    fireEvent.keyDown(numInput, { key: 'Enter' })
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ borderRadius: 50 })

    // Restaurar raio padrão quando customizado
    rerender(
      <NodeInspector
        record={makeNoteNode({ width: 200, height: 100, style: { borderRadius: 20 } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar raio padrão' }))
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ borderRadius: undefined })

    // Oculto em círculo e triângulo
    rerender(
      <NodeInspector
        record={makeShapeNode('circle')}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
    )
    expect(screen.queryByRole('slider', { name: 'Raio dos cantos' })).not.toBeInTheDocument()

    rerender(
      <NodeInspector
        record={makeShapeNode('triangle')}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
    )
    expect(screen.queryByRole('slider', { name: 'Raio dos cantos' })).not.toBeInTheDocument()
  })
})
