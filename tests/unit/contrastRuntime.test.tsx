import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ReactFlowProvider, useStoreApi, type Node, type NodeProps } from '@xyflow/react'
import { useEffect } from 'react'
import {
  richTextDocument,
  type ImageNodeRecord,
  type ShapeNodeRecord,
  type TextNodeRecord,
} from '../../src/core/domain/canvas'
import {
  AUTO_DARK_BODY,
  AUTO_DARK_TITLE,
  AUTO_LIGHT_BODY,
  AUTO_LIGHT_TITLE,
} from '../../src/features/board/contrast'
import { TextNode } from '../../src/features/board/nodes/TextNode'
import type { NodeInteractionCallbacks, TextNodeData } from '../../src/features/board/types'

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.theme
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

function makeTextRecord(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'nota-runtime-1',
    canvasId: 'canvas-1',
    type: 'text',
    position: { x: 100, y: 100 },
    width: 240,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    style: {
      fillOpacity: 0,
    },
    data: {
      title: 'Nota adaptativa',
      content: richTextDocument('Texto para validação de contraste.'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function FlowStoreSync({ nodes }: { nodes: Node[] }) {
  const store = useStoreApi()
  useEffect(() => {
    store.getState().setNodes(nodes)
  }, [nodes, store])
  return null
}

function makeTextNodeProps(
  record: TextNodeRecord,
  callbacks: NodeInteractionCallbacks,
): NodeProps<Node<TextNodeData, 'text'>> {
  return {
    id: record.id,
    type: 'text',
    data: { record, callbacks },
    selected: false,
    dragging: false,
    draggable: true,
    selectable: true,
    deletable: true,
    isConnectable: true,
    zIndex: record.zIndex + 5,
    positionAbsoluteX: record.position.x,
    positionAbsoluteY: record.position.y,
  }
}

describe('runtime de contraste automático no TextNode (M06)', () => {
  it('expõe --nx-auto-title e --nx-auto-body e recalcula ao trocar o tema do documento', async () => {
    document.documentElement.dataset.theme = 'dark'
    const record = makeTextRecord()
    const callbacks = makeCallbacks()

    const textFlowNode: Node = {
      id: record.id,
      type: 'text',
      position: record.position,
      width: record.width,
      height: record.height,
      zIndex: 6,
      data: { record, callbacks },
    }

    render(
      <ReactFlowProvider>
        <FlowStoreSync nodes={[textFlowNode]} />
        <TextNode {...makeTextNodeProps(record, callbacks)} />
      </ReactFlowProvider>,
    )

    const card = screen.getByTestId(`node-${record.id}`)
    expect(card).toHaveAttribute('data-contrast-tone', 'light')
    expect(card).toHaveAttribute('data-contrast-uncertain', 'false')
    expect(card.style.getPropertyValue('--nx-auto-title')).toBe(AUTO_LIGHT_TITLE)
    expect(card.style.getPropertyValue('--nx-auto-body')).toBe(AUTO_LIGHT_BODY)

    await act(async () => {
      document.documentElement.dataset.theme = 'light'
    })

    await waitFor(() => {
      expect(card).toHaveAttribute('data-contrast-tone', 'dark')
      expect(card.style.getPropertyValue('--nx-auto-title')).toBe(AUTO_DARK_TITLE)
      expect(card.style.getPropertyValue('--nx-auto-body')).toBe(AUTO_DARK_BODY)
    })
  })

  it('recalcula ao mover o cartão sobre fundo claro e exibe ação manual sobre imagem', async () => {
    document.documentElement.dataset.theme = 'dark'
    const record = makeTextRecord({ position: { x: 100, y: 100 } })
    const callbacks = makeCallbacks()

    const lightShape: ShapeNodeRecord = {
      id: 'forma-clara',
      canvasId: 'canvas-1',
      type: 'shape',
      position: { x: 500, y: 100 },
      width: 320,
      height: 220,
      zIndex: 0,
      style: { backgroundColor: '#FFFFFF', fillOpacity: 1 },
      schemaVersion: 1,
      createdAt: 100,
      updatedAt: 100,
      data: { kind: 'rectangle', title: 'Fundo branco' },
    }

    const imageRecord: ImageNodeRecord = {
      id: 'img-mapa',
      canvasId: 'canvas-1',
      type: 'image',
      position: { x: 900, y: 100 },
      width: 320,
      height: 220,
      zIndex: 0,
      schemaVersion: 1,
      createdAt: 100,
      updatedAt: 100,
      data: { title: 'Mapa', description: '', src: '/cais-velho.jpg' },
    }

    const buildNodes = (pos: { x: number; y: number }): Node[] => [
      {
        id: lightShape.id,
        type: 'shape',
        position: lightShape.position,
        width: lightShape.width,
        height: lightShape.height,
        zIndex: 5,
        data: { record: lightShape },
      },
      {
        id: imageRecord.id,
        type: 'image',
        position: imageRecord.position,
        width: imageRecord.width,
        height: imageRecord.height,
        zIndex: 5,
        data: { record: imageRecord },
      },
      {
        id: record.id,
        type: 'text',
        position: pos,
        width: record.width,
        height: record.height,
        zIndex: 6,
        data: { record: { ...record, position: pos }, callbacks },
      },
    ]

    const { rerender } = render(
      <ReactFlowProvider>
        <FlowStoreSync nodes={buildNodes({ x: 100, y: 100 })} />
        <TextNode {...makeTextNodeProps(record, callbacks)} />
      </ReactFlowProvider>,
    )

    const card = screen.getByTestId(`node-${record.id}`)
    expect(card).toHaveAttribute('data-contrast-tone', 'light')
    expect(screen.queryByTestId(`contrast-uncertain-${record.id}`)).not.toBeInTheDocument()

    // Move o cartão totalmente sobre a forma branca
    const movedOverLight = { ...record, position: { x: 520, y: 120 } }
    rerender(
      <ReactFlowProvider>
        <FlowStoreSync nodes={buildNodes(movedOverLight.position)} />
        <TextNode {...makeTextNodeProps(movedOverLight, callbacks)} />
      </ReactFlowProvider>,
    )

    await waitFor(() => {
      expect(card).toHaveAttribute('data-contrast-tone', 'dark')
      expect(card).toHaveAttribute('data-contrast-uncertain', 'false')
    })

    // Move o cartão sobre a imagem -> sinaliza contraste incerto e oferece ajuste manual
    const movedOverImage = { ...record, position: { x: 920, y: 120 } }
    rerender(
      <ReactFlowProvider>
        <FlowStoreSync nodes={buildNodes(movedOverImage.position)} />
        <TextNode {...makeTextNodeProps(movedOverImage, callbacks)} />
      </ReactFlowProvider>,
    )

    const indicator = await screen.findByTestId(`contrast-uncertain-${record.id}`)
    expect(card).toHaveAttribute('data-contrast-uncertain', 'true')
    expect(indicator).toHaveAccessibleName(/contraste incerto/i)

    fireEvent.click(indicator)
    expect(callbacks.onToggleProperties).toHaveBeenCalledWith(record.id)
  })
})
