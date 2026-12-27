import '@testing-library/jest-dom/vitest'
import { useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  richTextDocument,
  type ImageNodeRecord,
  type NodeRecord,
  type NodeStyle,
  type ShapeNodeRecord,
  type TextNodeRecord,
} from '../../src/core/domain/canvas'
import type { DataRepository } from '../../src/core/repositories/data-repository'
import { ImageRepositoryContext } from '../../src/features/board/ImageRepository'
import {
  DEFAULT_NODE_BORDER,
  DEFAULT_REFERENCE_BORDER,
  getCardVisualStyle,
  normalizeNodeStyle,
} from '../../src/features/board/nodeStyle'
import { ReferenceNode, SubcanvasNode } from '../../src/features/board/nodes/CanvasLinkNode'
import { ImageNode } from '../../src/features/board/nodes/ImageNode'
import { ShapeNode } from '../../src/features/board/nodes/ShapeNode'
import { TextNode } from '../../src/features/board/nodes/TextNode'
import { NodeInspector } from '../../src/features/board/overlays/NodeInspector'
import type { NodeInteractionCallbacks } from '../../src/features/board/types'

afterEach(() => {
  cleanup()
})

const noop = () => {}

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
    width: 260,
    height: 152,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Nota de teste',
      content: richTextDocument('Corpo da nota'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function makeShapeNode(
  kind: 'rectangle' | 'circle',
  overrides: Partial<ShapeNodeRecord> = {},
): ShapeNodeRecord {
  return {
    id: `forma-${kind}`,
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 80, y: 80 },
    width: 160,
    height: 160,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      kind,
      title: kind === 'circle' ? 'Círculo' : 'Retângulo',
    },
    ...overrides,
  }
}

function makeImageNode(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'imagem-1',
    canvasId: 'canvas-1',
    type: 'image',
    position: { x: 120, y: 120 },
    width: 280,
    height: 220,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Mapa do porto',
      description: 'Registro visual de teste',
      src: '/cais-velho.png',
      detailsVisible: true,
    },
    ...overrides,
  }
}

type SubcanvasNodeRecord = Extract<NodeRecord, {type: 'subcanvas'}>
type ReferenceNodeRecord = Extract<NodeRecord, {type: 'reference'}>

function makeSubcanvasNode(overrides: Partial<SubcanvasNodeRecord> = {}): SubcanvasNodeRecord {
  return {
    id: 'subcanvas-1',
    canvasId: 'canvas-1',
    type: 'subcanvas',
    position: { x: 160, y: 160 },
    width: 260,
    height: 196,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Doca Interna',
      targetCanvasId: 'canvas-filho-1',
    },
    ...overrides,
  }
}

function makeReferenceNode(overrides: Partial<ReferenceNodeRecord> = {}): ReferenceNodeRecord {
  return {
    id: 'referencia-1',
    canvasId: 'canvas-1',
    type: 'reference',
    position: { x: 200, y: 200 },
    width: 240,
    height: 132,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Farol do Norte',
      targetCanvasId: 'canvas-ref-1',
      description: 'Vínculo de teste',
    },
    ...overrides,
  }
}

const stubRepository = {
  getCanvasSnapshot: async () => null,
  getImage: async () => null,
  close: () => {},
} as unknown as DataRepository

function renderNodeCard(
  record: NodeRecord,
  selected: boolean,
  callbacks: NodeInteractionCallbacks,
) {
  const baseProps = {
    id: record.id,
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

  switch (record.type) {
    case 'text':
      return <TextNode {...baseProps} type="text" data={{ record, callbacks }} />
    case 'shape':
      return <ShapeNode {...baseProps} type="shape" data={{ record, callbacks }} />
    case 'image':
      return <ImageNode {...baseProps} type="image" data={{ record, callbacks }} />
    case 'subcanvas':
      return <SubcanvasNode {...baseProps} type="subcanvas" data={{ record, callbacks }} />
    case 'reference':
      return <ReferenceNode {...baseProps} type="reference" data={{ record, callbacks }} />
  }
}

describe('M04 — Prévia real do contorno', () => {
  it('calcula estilo visual de prévia, seleção normal e repouso para todos os tipos de nó', () => {
    const nodes: NodeRecord[] = [
      makeNoteNode(),
      makeShapeNode('rectangle'),
      makeShapeNode('circle'),
      makeImageNode(),
      makeSubcanvasNode(),
      makeReferenceNode(),
    ]

    for (const node of nodes) {
      const preview = getCardVisualStyle(node, true, '#38bdf8')
      expect(preview.isBorderPreview).toBe(true)
      expect(preview.cardStyle?.borderColor).toBe('#38BDF8')
      expect(
        (preview.cardStyle as Record<string, string> | undefined)?.[
          '--nexora-border-preview-color'
        ],
      ).toBe('#38BDF8')

      const selectedNormal = getCardVisualStyle(
        { ...node, style: { borderColor: '#38BDF8' } },
        true,
        null,
      )
      expect(selectedNormal.isBorderPreview).toBe(false)
      expect(selectedNormal.cardStyle?.borderColor).toBeUndefined()

      const resting = getCardVisualStyle(
        { ...node, style: { borderColor: '#38BDF8' } },
        false,
        '#EF4E03',
      )
      expect(resting.isBorderPreview).toBe(false)
      expect(resting.cardStyle?.borderColor).toBe('#38BDF8')

      const invalidPreview = getCardVisualStyle(node, true, '#38B')
      expect(invalidPreview.isBorderPreview).toBe(false)
    }

    const freeText = makeNoteNode({
      data: {
        title: 'Texto livre',
        content: richTextDocument(''),
        presentation: 'free',
      },
    })
    expect(getCardVisualStyle(freeText, true, '#38BDF8')).toEqual({
      cardStyle: { borderColor: '#38BDF8', '--nexora-border-preview-color': '#38BDF8' },
      titleStyle: undefined,
      bodyStyle: undefined,
      fillOpacityPercent: 100,
      isBorderPreview: true,
    })
  })

  it('inicia prévia ao focar Contorno, atualiza com HEX válido e faz rollback com Esc sem fechar o painel', () => {
    const onUpdateStyle = vi.fn()
    const onBorderPreviewChange = vi.fn()
    const onClose = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { borderColor: '#6F8F72' } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onBorderPreviewChange={onBorderPreviewChange}
        onClose={onClose}
      />,
      { wrapper: ReactFlowProvider },
    )

    const hexInput = screen.getByLabelText('Contorno')
    fireEvent.focus(hexInput)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith('#6F8F72')

    fireEvent.change(hexInput, { target: { value: '#38bdf8' } })
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith('#38BDF8')
    expect(onUpdateStyle).not.toHaveBeenCalled()

    fireEvent.keyDown(hexInput, { key: 'Escape' })
    expect(hexInput).toHaveValue('#6F8F72')
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(hexInput, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('faz rollback de HEX inválido ao confirmar com Enter ou sair do campo sem persistir', () => {
    const onUpdateStyle = vi.fn()
    const onBorderPreviewChange = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode()}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onBorderPreviewChange={onBorderPreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const hexInput = screen.getByLabelText('Contorno')
    fireEvent.focus(hexInput)
    fireEvent.change(hexInput, { target: { value: '#38bdf8' } })
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith('#38BDF8')

    fireEvent.change(hexInput, { target: { value: '#38B' } })
    fireEvent.keyDown(hexInput, { key: 'Enter' })

    expect(hexInput).toHaveValue(DEFAULT_NODE_BORDER)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()

    fireEvent.change(hexInput, { target: { value: '#ZZZZZZ' } })
    fireEvent.blur(hexInput)

    expect(hexInput).toHaveValue(DEFAULT_NODE_BORDER)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
  })

  it('permite testar várias amostras da paleta de borda e restaurar a cor original com Esc', () => {
    const onUpdateStyle = vi.fn()
    const onBorderPreviewChange = vi.fn()

    render(
      <NodeInspector
        record={makeReferenceNode()}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onBorderPreviewChange={onBorderPreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const hexInput = screen.getByLabelText('Contorno')
    const borderPalette = screen.getByRole('group', { name: 'Paleta de borda' })
    const orangeSwatch = within(borderPalette).getByRole('button', {
      name: 'Laranja Nexora (#EF4E03)',
    })
    const blueSwatch = within(borderPalette).getByRole('button', {
      name: 'Azul marinho (#5B7C99)',
    })

    fireEvent.click(orangeSwatch)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith('#EF4E03')
    expect(orangeSwatch).toHaveAttribute('aria-pressed', 'true')
    expect(hexInput).toHaveValue('#EF4E03')

    fireEvent.click(blueSwatch)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith('#5B7C99')
    expect(blueSwatch).toHaveAttribute('aria-pressed', 'true')
    expect(hexInput).toHaveValue('#5B7C99')

    fireEvent.keyDown(blueSwatch, { key: 'Escape' })
    expect(hexInput).toHaveValue(DEFAULT_REFERENCE_BORDER)
    expect(onBorderPreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
  })

  it('não persiste prévia pendente ao clicar diretamente em Restaurar padrão', () => {
    const onUpdateStyle = vi.fn()
    const onResetStyle = vi.fn()
    const onBorderPreviewChange = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { borderColor: '#6F8F72' } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={onResetStyle}
        onBorderPreviewChange={onBorderPreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const hexInput = screen.getByLabelText('Contorno')
    const resetButton = screen.getByRole('button', { name: 'Restaurar padrão' })

    fireEvent.focus(hexInput)
    fireEvent.change(hexInput, { target: { value: '#38bdf8' } })
    fireEvent.blur(hexInput, { relatedTarget: resetButton })
    fireEvent.click(resetButton)

    expect(onBorderPreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onResetStyle).toHaveBeenCalledTimes(1)
  })

  it.each<{ label: string; create: () => NodeRecord; expectedClass?: string }>([
    { label: 'nota', create: () => makeNoteNode() },
    { label: 'forma retângulo', create: () => makeShapeNode('rectangle') },
    { label: 'forma círculo', create: () => makeShapeNode('circle') },
    { label: 'imagem', create: () => makeImageNode() },
    { label: 'subcanvas', create: () => makeSubcanvasNode() },
    {
      label: 'vínculo (referência tracejada)',
      create: () => makeReferenceNode(),
      expectedClass: 'nexora-reference-card',
    },
  ])(
    'executa prévia, confirmação, repouso e reseleção com reset para $label',
    ({ create, expectedClass }) => {
      function Harness() {
        const [record, setRecord] = useState<NodeRecord>(create)
        const [selected, setSelected] = useState(true)
        const [previewColor, setPreviewColor] = useState<string | null>(null)

        const callbacks = makeCallbacks({
          singleSelectedNodeId: selected ? record.id : null,
          propertiesOpenNodeId: selected ? record.id : null,
          borderPreviewNodeId: selected && previewColor ? record.id : null,
          borderPreviewColor: selected ? previewColor : null,
        })

        const handleUpdateStyle = (patch: Partial<NodeStyle>) => {
          setRecord((prev) => {
            const nextStyle = normalizeNodeStyle({ ...(prev.style ?? {}), ...patch }, prev)
            if (!nextStyle) {
              const { style: _removed, ...rest } = prev
              return rest as NodeRecord
            }
            return { ...prev, style: nextStyle }
          })
        }

        return (
          <ImageRepositoryContext.Provider value={stubRepository}>
            <ReactFlowProvider>
              {renderNodeCard(record, selected, callbacks)}
              {selected && (
                <NodeInspector
                  record={record}
                  onApplyProperties={noop}
                  onUpdateTitle={noop}
                  onUpdateStyle={handleUpdateStyle}
                  onResetStyle={noop}
                  onBorderPreviewChange={setPreviewColor}
                  onClose={() => setPreviewColor(null)}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  setSelected(false)
                  setPreviewColor(null)
                }}
              >
                Clicar fora
              </button>
              <button type="button" onClick={() => setSelected(true)}>
                Selecionar novamente
              </button>
            </ReactFlowProvider>
          </ImageRepositoryContext.Provider>
        )
      }

      render(<Harness />)

      const initialNode = create()
      const card = screen.getByTestId(`node-${initialNode.id}`)
      const hexInput = screen.getByLabelText('Contorno')

      expect(card).toHaveAttribute('data-selected', 'true')
      expect(card).toHaveAttribute('data-border-preview', 'false')
      if (expectedClass) {
        expect(card).toHaveClass(expectedClass)
      }

      // 1. Ao focar o contorno, entra em prévia com a cor corrente e mantém alças visíveis
      fireEvent.focus(hexInput)
      expect(card).toHaveAttribute('data-border-preview', 'true')
      expect(screen.getByTestId('resize-se')).toBeInTheDocument()

      // 2. Ao digitar HEX válido, a prévia no cartão atualiza imediatamente
      fireEvent.change(hexInput, { target: { value: '#38bdf8' } })
      expect(card).toHaveAttribute('data-border-preview', 'true')
      expect(card.style.borderColor).toBe('rgb(56, 189, 248)')
      if (expectedClass) {
        expect(card).toHaveClass(expectedClass)
      }

      // 3. Ao confirmar (Enter), encerra prévia e volta ao laranja de seleção
      fireEvent.keyDown(hexInput, { key: 'Enter' })
      expect(card).toHaveAttribute('data-selected', 'true')
      expect(card).toHaveAttribute('data-border-preview', 'false')
      expect(card.style.borderColor).toBe('')

      // 4. Ao clicar fora, preserva a nova cor em repouso
      fireEvent.click(screen.getByRole('button', { name: 'Clicar fora' }))
      expect(card).toHaveAttribute('data-selected', 'false')
      expect(card).toHaveAttribute('data-border-preview', 'false')
      expect(card.style.borderColor).toBe('rgb(56, 189, 248)')

      // 5. Ao selecionar novamente, traz o laranja de seleção (reset de prévia)
      fireEvent.click(screen.getByRole('button', { name: 'Selecionar novamente' }))
      expect(card).toHaveAttribute('data-selected', 'true')
      expect(card).toHaveAttribute('data-border-preview', 'false')
      expect(card.style.borderColor).toBe('')
      if (expectedClass) {
        expect(card).toHaveClass(expectedClass)
      }
    },
  )
})
