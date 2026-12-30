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
      borderOpacityPercent: 100,
      borderRadius: 6,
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

describe('NX-13 — Prévia, confirmação e cancelamento em cores e opacidade do NodeInspector', () => {
  it('agrupa vários tons de Fundo em prévia, confirma uma vez no Enter e cancela com Esc sem fechar', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()
    const onClose = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { backgroundColor: '#20201F' } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={onClose}
      />,
      { wrapper: ReactFlowProvider },
    )

    const picker = screen.getByLabelText('Seletor visual de preenchimento')
    const hexInput = screen.getByLabelText('Fundo')

    // Gesto 1: múltiplos tons -> Esc cancela sem fechar painel nem comitar
    fireEvent.focus(picker)
    fireEvent.change(picker, { target: { value: '#112233' } })
    fireEvent.change(picker, { target: { value: '#445566' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ backgroundColor: '#445566' })
    expect(onUpdateStyle).not.toHaveBeenCalled()

    fireEvent.keyDown(picker, { key: 'Escape' })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(hexInput).toHaveValue('#20201F')

    // Gesto 2: confirmação única via Enter no campo HEX
    fireEvent.focus(hexInput)
    fireEvent.change(hexInput, { target: { value: '#212A2E' } })
    expect(onUpdateStyle).not.toHaveBeenCalled()
    fireEvent.keyDown(hexInput, { key: 'Enter' })
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ backgroundColor: '#212A2E' })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
  })

  it('mantém Cor do título e Cor do corpo em prévia e cancela prévia ao voltar para Automático', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { titleColor: '#F59E0B' } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const titleHex = screen.getByLabelText('Cor do título')
    fireEvent.focus(titleHex)
    fireEvent.change(titleHex, { target: { value: '#93C5FD' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ titleColor: '#93C5FD' })
    expect(onUpdateStyle).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar cor do título para automático' }))
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ titleColor: undefined })
  })

  it('confirma slider de opacidade uma vez por gesto, cancela em pointercancel/Esc e preserva dois gestos separados', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()
    const onClose = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { fillOpacity: 1 } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={onClose}
      />,
      { wrapper: ReactFlowProvider },
    )

    const slider = screen.getByRole('slider', { name: 'Opacidade do preenchimento' })

    // Arraste cancelado por pointercancel
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '30' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ fillOpacity: 0.3 })
    expect(onUpdateStyle).not.toHaveBeenCalled()
    fireEvent.pointerCancel(slider)
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()

    // Arraste cancelado por Escape sem fechar o painel
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '40' } })
    fireEvent.keyDown(slider, { key: 'Escape' })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Gesto 1: arraste com vários valores -> 1 commit no pointerup
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '80' } })
    fireEvent.change(slider, { target: { value: '60' } })
    fireEvent.change(slider, { target: { value: '50' } })
    expect(onUpdateStyle).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider)
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ fillOpacity: 0.5 })

    // Gesto 2: teclado repetido até keyup -> 1 commit adicional
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    fireEvent.change(slider, { target: { value: '49' } })
    fireEvent.keyDown(slider, { key: 'ArrowLeft', repeat: true })
    fireEvent.change(slider, { target: { value: '48' } })
    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    fireEvent.keyUp(slider, { key: 'ArrowLeft' })
    expect(onUpdateStyle).toHaveBeenCalledTimes(2)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ fillOpacity: 0.48 })

    // Atalho de opacidade (clique direto) -> 1 commit
    const fillPresets = screen.getByRole('group', { name: 'Atalhos de opacidade' })
    fireEvent.click(within(fillPresets).getByRole('button', { name: '0%' }))
    expect(onUpdateStyle).toHaveBeenCalledTimes(3)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ fillOpacity: 0 })
  })

  it('cancela prévia de opacidade ao clicar diretamente em Restaurar padrão', () => {
    const onUpdateStyle = vi.fn()
    const onResetStyle = vi.fn()
    const onStylePreviewChange = vi.fn()

    render(
      <NodeInspector
        record={makeNoteNode({ style: { fillOpacity: 0.5 } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={onResetStyle}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const slider = screen.getByRole('slider', { name: 'Opacidade do preenchimento' })
    const resetButton = screen.getByRole('button', { name: 'Restaurar padrão' })

    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '20' } })
    fireEvent.blur(slider, { relatedTarget: resetButton })
    fireEvent.click(resetButton)

    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
    expect(onUpdateStyle).not.toHaveBeenCalled()
    expect(onResetStyle).toHaveBeenCalledTimes(1)
  })

  it('cancela arraste de opacidade e remove listeners se o valor confirmado mudar externamente', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener')

    try {
      const { rerender } = render(
        <NodeInspector
          record={makeNoteNode({ style: { fillOpacity: 1 } })}
          onApplyProperties={noop}
          onUpdateTitle={noop}
          onUpdateStyle={onUpdateStyle}
          onResetStyle={noop}
          onStylePreviewChange={onStylePreviewChange}
          onClose={noop}
        />,
        { wrapper: ReactFlowProvider },
      )

      const slider = screen.getByRole('slider', { name: 'Opacidade do preenchimento' })

      fireEvent.pointerDown(slider)
      fireEvent.change(slider, { target: { value: '30' } })
      expect(onStylePreviewChange).toHaveBeenLastCalledWith({ fillOpacity: 0.3 })
      expect(onUpdateStyle).not.toHaveBeenCalled()

      // Mudança externa do valor confirmado durante o arraste (mesmo ID)
      rerender(
        <NodeInspector
          record={makeNoteNode({ style: { fillOpacity: 0.8 } })}
          onApplyProperties={noop}
          onUpdateTitle={noop}
          onUpdateStyle={onUpdateStyle}
          onResetStyle={noop}
          onStylePreviewChange={onStylePreviewChange}
          onClose={noop}
        />,
      )

      expect(slider).toHaveValue('80')
      expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)
      expect(removeEventListenerSpy).toHaveBeenCalledWith('pointerup', expect.any(Function))
      expect(removeEventListenerSpy).toHaveBeenCalledWith('pointercancel', expect.any(Function))

      const previewCallsAfterExternalChange = onStylePreviewChange.mock.calls.length

      // Eventos tardios do mesmo gesto não devem criar prévia nem gravação
      fireEvent.change(slider, { target: { value: '25' } })
      fireEvent.pointerUp(slider)
      fireEvent.pointerUp(window)

      expect(slider).toHaveValue('80')
      expect(onStylePreviewChange).toHaveBeenCalledTimes(previewCallsAfterExternalChange)
      expect(onUpdateStyle).not.toHaveBeenCalled()

      // Novo gesto explícito volta a operar normalmente sobre o estado atual (80%)
      fireEvent.pointerDown(slider)
      fireEvent.change(slider, { target: { value: '60' } })
      expect(onStylePreviewChange).toHaveBeenLastCalledWith({ fillOpacity: 0.6 })
      fireEvent.pointerUp(slider)

      expect(onUpdateStyle).toHaveBeenCalledTimes(1)
      expect(onUpdateStyle).toHaveBeenLastCalledWith({ fillOpacity: 0.6 })
    } finally {
      removeEventListenerSpy.mockRestore()
    }
  })

  it('cancela repetição de teclado no slider de opacidade se o valor confirmado mudar externamente', () => {
    const onUpdateStyle = vi.fn()
    const onStylePreviewChange = vi.fn()

    const { rerender } = render(
      <NodeInspector
        record={makeNoteNode({ style: { fillOpacity: 0.5 } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
      { wrapper: ReactFlowProvider },
    )

    const slider = screen.getByRole('slider', { name: 'Opacidade do preenchimento' })

    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    fireEvent.change(slider, { target: { value: '49' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ fillOpacity: 0.49 })
    expect(onUpdateStyle).not.toHaveBeenCalled()

    // Mudança externa do valor confirmado durante a repetição (mesmo ID)
    rerender(
      <NodeInspector
        record={makeNoteNode({ style: { fillOpacity: 0.8 } })}
        onApplyProperties={noop}
        onUpdateTitle={noop}
        onUpdateStyle={onUpdateStyle}
        onResetStyle={noop}
        onStylePreviewChange={onStylePreviewChange}
        onClose={noop}
      />,
    )

    expect(slider).toHaveValue('80')
    expect(onStylePreviewChange).toHaveBeenLastCalledWith(null)

    const previewCallsAfterExternalChange = onStylePreviewChange.mock.calls.length

    // Eventos tardios da mesma repetição não devem criar prévia nem gravação
    fireEvent.keyDown(slider, { key: 'ArrowLeft', repeat: true })
    fireEvent.change(slider, { target: { value: '48' } })
    fireEvent.keyUp(slider, { key: 'ArrowLeft' })

    expect(slider).toHaveValue('80')
    expect(onStylePreviewChange).toHaveBeenCalledTimes(previewCallsAfterExternalChange)
    expect(onUpdateStyle).not.toHaveBeenCalled()

    // Novo gesto explícito volta a operar normalmente sobre o estado atual (80%)
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    fireEvent.change(slider, { target: { value: '79' } })
    expect(onStylePreviewChange).toHaveBeenLastCalledWith({ fillOpacity: 0.79 })
    fireEvent.keyUp(slider, { key: 'ArrowLeft' })

    expect(onUpdateStyle).toHaveBeenCalledTimes(1)
    expect(onUpdateStyle).toHaveBeenLastCalledWith({ fillOpacity: 0.79 })
  })
})
