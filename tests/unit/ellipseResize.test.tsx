import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ImageNodeRecord, ShapeKind, ShapeNodeRecord } from '../../src/core/domain/canvas'
import { ResizeHandles } from '../../src/features/board/nodes/ResizeHandles'
import { NodeInspector } from '../../src/features/board/overlays/NodeInspector'
import {
  RESIZE_HANDLES,
  computeNumericResize,
  computeResizedRect,
  getResizeLimits,
  supportsSquareAspectLock,
} from '../../src/features/board/resize'
import type { NodeInteractionCallbacks } from '../../src/features/board/types'

afterEach(() => {
  cleanup()
})

const noop = () => {}

function makeShape(
  kind: ShapeKind,
  overrides: Partial<ShapeNodeRecord> = {},
): ShapeNodeRecord {
  return {
    id: `forma-${kind}-1`,
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 100, y: 100 },
    width: 140,
    height: 140,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      kind,
      title: '',
    },
    ...overrides,
  }
}

function makeImage(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'img-1',
    canvasId: 'canvas-1',
    type: 'image',
    position: { x: 40, y: 40 },
    width: 320,
    height: 200,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title: 'Foto de teste',
      description: '',
    },
    ...overrides,
  }
}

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

describe('M11 · Elipse livre e trava transitória 1:1', () => {
  it('libera largura e altura para círculo, retângulo e triângulo, mantendo imagem proporcional', () => {
    const circle = makeShape('circle')
    const rectangle = makeShape('rectangle', { width: 180, height: 120 })
    const triangle = makeShape('triangle', { width: 160, height: 140 })
    const image = makeImage()

    expect(getResizeLimits(circle)).toEqual({
      minWidth: 32,
      minHeight: 32,
      proportional: false,
      autoContentHeight: false,
    })
    expect(getResizeLimits(rectangle).proportional).toBe(false)
    expect(getResizeLimits(triangle).proportional).toBe(false)
    expect(getResizeLimits(image).proportional).toBe(true)

    expect(supportsSquareAspectLock(circle)).toBe(true)
    expect(supportsSquareAspectLock(rectangle)).toBe(false)
    expect(supportsSquareAspectLock(triangle)).toBe(false)
    expect(supportsSquareAspectLock(image)).toBe(false)
  })

  it('produz elipses horizontais e verticais ao arrastar alças laterais e cantos livremente', () => {
    const circle = makeShape('circle', { width: 140, height: 140 })
    const limits = getResizeLimits(circle)
    const startRect = { x: 100, y: 100, width: 140, height: 140 }

    const horizontal = computeResizedRect({
      startRect,
      handle: 'e',
      dx: 80,
      dy: 0,
      limits,
    })
    expect(horizontal).toEqual({ x: 100, y: 100, width: 220, height: 140 })

    const horizontalLeft = computeResizedRect({
      startRect,
      handle: 'w',
      dx: -40,
      dy: 0,
      limits,
    })
    expect(horizontalLeft).toEqual({ x: 60, y: 100, width: 180, height: 140 })

    const vertical = computeResizedRect({
      startRect,
      handle: 's',
      dx: 0,
      dy: 70,
      limits,
    })
    expect(vertical).toEqual({ x: 100, y: 100, width: 140, height: 210 })

    const verticalTop = computeResizedRect({
      startRect,
      handle: 'n',
      dx: 0,
      dy: -50,
      limits,
    })
    expect(verticalTop).toEqual({ x: 100, y: 50, width: 140, height: 190 })

    const freeCorner = computeResizedRect({
      startRect,
      handle: 'se',
      dx: 90,
      dy: -20,
      limits,
    })
    expect(freeCorner).toEqual({ x: 100, y: 100, width: 230, height: 120 })

    const clampedMin = computeResizedRect({
      startRect,
      handle: 'e',
      dx: -200,
      dy: 0,
      limits,
    })
    expect(clampedMin).toEqual({ x: 100, y: 100, width: 32, height: 140 })
  })

  it('aplica trava explícita 1:1 durante o arraste sem alterar os limites padrão', () => {
    const circle = makeShape('circle', { width: 200, height: 120 })
    const limits = getResizeLimits(circle)

    const lockedEast = computeResizedRect({
      startRect: { x: 100, y: 100, width: 200, height: 120 },
      handle: 'e',
      dx: 20,
      dy: 0,
      limits,
      lockSquare: true,
    })
    expect(lockedEast).toEqual({ x: 100, y: 100, width: 220, height: 220 })

    const lockedWest = computeResizedRect({
      startRect: { x: 100, y: 100, width: 200, height: 120 },
      handle: 'w',
      dx: -20,
      dy: 0,
      limits,
      lockSquare: true,
    })
    expect(lockedWest).toEqual({ x: 80, y: 100, width: 220, height: 220 })

    const lockedSouthMin = computeResizedRect({
      startRect: { x: 100, y: 100, width: 140, height: 140 },
      handle: 's',
      dx: 0,
      dy: -200,
      limits,
      lockSquare: true,
    })
    expect(lockedSouthMin).toEqual({ x: 100, y: 100, width: 32, height: 32 })
  })

  it('calcula redimensionamento numérico livre por padrão e 1:1 quando lockSquare está ativo', () => {
    const circle = makeShape('circle', { width: 140, height: 140 })

    expect(
      computeNumericResize({
        node: circle,
        requestedWidth: 240,
        requestedHeight: 110,
        changedAxis: 'width',
      }),
    ).toEqual({ width: 240, height: 110 })

    expect(
      computeNumericResize({
        node: circle,
        requestedWidth: 96,
        requestedHeight: 200,
        changedAxis: 'height',
      }),
    ).toEqual({ width: 96, height: 200 })

    expect(
      computeNumericResize({
        node: circle,
        requestedWidth: 240,
        requestedHeight: 110,
        changedAxis: 'width',
        lockSquare: true,
      }),
    ).toEqual({ width: 240, height: 240 })

    expect(
      computeNumericResize({
        node: circle,
        requestedWidth: 240,
        requestedHeight: 20,
        changedAxis: 'height',
        lockSquare: true,
      }),
    ).toEqual({ width: 32, height: 32 })
  })

  it('exibe rótulos de Círculo, Elipse, Triângulo e Retângulo no NodeInspector', () => {
    const baseProps = {
      onApplyProperties: noop,
      onUpdateTitle: noop,
      onUpdateStyle: noop,
      onResetStyle: noop,
      onClose: noop,
    }

    const { rerender } = render(
      <NodeInspector record={makeShape('circle', { width: 140, height: 140 })} {...baseProps} />,
    )
    expect(screen.getByText('Círculo')).toBeInTheDocument()

    rerender(
      <NodeInspector record={makeShape('circle', { width: 220, height: 120 })} {...baseProps} />,
    )
    expect(screen.getByText('Elipse')).toBeInTheDocument()

    rerender(
      <NodeInspector record={makeShape('triangle', { width: 160, height: 140 })} {...baseProps} />,
    )
    expect(screen.getByText('Triângulo')).toBeInTheDocument()
    expect(screen.queryByTestId('inspector-lock-square')).not.toBeInTheDocument()

    rerender(
      <NodeInspector record={makeShape('rectangle', { width: 180, height: 120 })} {...baseProps} />,
    )
    expect(screen.getByText('Retângulo')).toBeInTheDocument()
    expect(screen.queryByTestId('inspector-lock-square')).not.toBeInTheDocument()
  })

  it('permite editar eixos livres no NodeInspector e usar trava transitória 1:1 para obter círculo', () => {
    const onApplyProperties = vi.fn()
    const circle = makeShape('circle', { id: 'circ-1', width: 140, height: 140 })

    const { rerender } = render(
      <NodeInspector
        record={circle}
        onApplyProperties={onApplyProperties}
        onUpdateTitle={noop}
        onUpdateStyle={noop}
        onResetStyle={noop}
        onClose={noop}
      />,
    )

    const widthInput = screen.getByLabelText('Largura')
    const heightInput = screen.getByLabelText('Altura')
    const lockBtn = screen.getByTestId('inspector-lock-square')

    expect(lockBtn).toHaveAttribute('aria-pressed', 'false')
    expect(widthInput).toHaveValue(140)
    expect(heightInput).toHaveValue(140)

    // Edição livre: altera apenas largura para formar elipse horizontal
    fireEvent.change(widthInput, { target: { value: '240' } })
    expect(widthInput).toHaveValue(240)
    expect(heightInput).toHaveValue(140)

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(onApplyProperties).toHaveBeenLastCalledWith({
      title: '',
      width: 240,
      height: 140,
      changedAxis: 'width',
    })

    // Ativa trava 1:1 transitória: iguala os eixos e espelha novas edições
    fireEvent.click(lockBtn)
    expect(lockBtn).toHaveAttribute('aria-pressed', 'true')
    expect(widthInput).toHaveValue(240)
    expect(heightInput).toHaveValue(240)

    fireEvent.change(heightInput, { target: { value: '160' } })
    expect(widthInput).toHaveValue(160)
    expect(heightInput).toHaveValue(160)

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(onApplyProperties).toHaveBeenLastCalledWith({
      title: '',
      width: 160,
      height: 160,
      changedAxis: 'height',
    })

    // Trocar de cartão reseta a trava transitória para desligada
    rerender(
      <NodeInspector
        record={makeShape('circle', { id: 'circ-2', width: 180, height: 100 })}
        onApplyProperties={onApplyProperties}
        onUpdateTitle={noop}
        onUpdateStyle={noop}
        onResetStyle={noop}
        onClose={noop}
      />,
    )
    expect(screen.getByTestId('inspector-lock-square')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('Largura')).toHaveValue(180)
    expect(screen.getByLabelText('Altura')).toHaveValue(100)
  })

  it('expõe todas as 8 alças em ResizeHandles e mostra dica de trava 1:1 quando habilitada', () => {
    const onStartResize = vi.fn()
    render(
      <ResizeHandles
        nodeId="forma-circle-1"
        callbacks={makeCallbacks({ onStartResize })}
        hintSquareLock
      />,
    )

    for (const handle of RESIZE_HANDLES) {
      const el = screen.getByTestId(`resize-${handle}`)
      expect(el).toBeInTheDocument()
      expect(el.getAttribute('title')).toContain('Shift')
    }

    fireEvent(screen.getByTestId('resize-e'), new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(onStartResize).toHaveBeenCalledTimes(1)
    expect(onStartResize.mock.calls[0]?.[0]).toBe('forma-circle-1')
    expect(onStartResize.mock.calls[0]?.[1]).toBe('e')
  })
})
