import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Position, ReactFlowProvider } from '@xyflow/react'
import { ManualOrthogonal, type ManualOrthogonalRoute } from './ManualOrthogonal'

beforeAll(() => {
  if (!window.PointerEvent) {
    vi.stubGlobal('PointerEvent', class extends MouseEvent {
      pointerId: number
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
      }
    })
  }
})
afterAll(() => vi.unstubAllGlobals())

function renderManualOrthogonal(props: {
  selected: boolean
  route?: ManualOrthogonalRoute
  onCommit?: (route: ManualOrthogonalRoute) => void
  sourceY?: number
  targetY?: number
}) {
  const onCommit = props.onCommit ?? vi.fn()
  const renderSpy = vi.fn((path: string, labelX: number, labelY: number) => (
    <path data-testid="rendered-edge" d={path} data-label-x={labelX} data-label-y={labelY} />
  ))

  const result = render(
    <ReactFlowProvider>
      <svg>
        <ManualOrthogonal
          id="rel-1"
          sourceX={100}
          sourceY={props.sourceY ?? 100}
          targetX={400}
          targetY={props.targetY ?? 260}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          selected={props.selected}
          route={props.route}
          onCommit={onCommit}
          render={renderSpy}
        />
      </svg>
    </ReactFlowProvider>,
  )

  return { ...result, onCommit, renderSpy }
}

describe('ManualOrthogonal', () => {
  it('chama render e oculta alças quando a conexão não está selecionada', () => {
    renderManualOrthogonal({ selected: false })

    expect(screen.getByTestId('rendered-edge')).toHaveAttribute(
      'd',
      'M 100 100 L 250 100 L 250 260 L 400 260',
    )
    expect(screen.queryByTestId('route-handle-rel-1')).not.toBeInTheDocument()
  })

  it('exibe alça arrastável ao selecionar, atualiza prévia durante pointermove e confirma uma única vez no pointerup', () => {
    const onCommit = vi.fn()
    renderManualOrthogonal({ selected: true, onCommit })

    const handle = screen.getByTestId('route-handle-rel-1')
    expect(handle).toHaveAttribute('data-axis', 'x')

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 250, clientY: 140 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 310, clientY: 140 })

    // Prévia ao vivo antes de soltar
    expect(screen.getByTestId('rendered-edge')).toHaveAttribute(
      'd',
      'M 100 100 L 310 100 L 310 260 L 400 260',
    )
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.pointerUp(window, { pointerId: 1, clientX: 310, clientY: 140 })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({ axis: 'x', position: 310 })
  })

  it('cancela o arraste com Esc sem chamar onCommit e restaura o trajeto anterior', () => {
    const onCommit = vi.fn()
    renderManualOrthogonal({ selected: true, onCommit })

    const handle = screen.getByTestId('route-handle-rel-1')
    fireEvent.pointerDown(handle, { button: 0, pointerId: 2, clientX: 250, clientY: 140 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 330, clientY: 140 })

    expect(screen.getByTestId('rendered-edge')).toHaveAttribute(
      'd',
      'M 100 100 L 330 100 L 330 260 L 400 260',
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 330, clientY: 140 })

    expect(onCommit).not.toHaveBeenCalled()
    expect(screen.getByTestId('rendered-edge')).toHaveAttribute(
      'd',
      'M 100 100 L 250 100 L 250 260 L 400 260',
    )
  })

  it('permite ajustar a coordenada pelas setas do teclado com acessibilidade', () => {
    const onCommit = vi.fn()
    renderManualOrthogonal({ selected: true, onCommit })

    const handle = screen.getByTestId('route-handle-rel-1')
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(onCommit).toHaveBeenCalledWith({ axis: 'x', position: 260 })

    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    expect(onCommit).toHaveBeenLastCalledWith({ axis: 'x', position: 226 })
  })

  it('permite desviar pontas alinhadas em linha reta arrastando perpendicularmente', () => {
    const onCommit = vi.fn()
    renderManualOrthogonal({ selected: true, onCommit, sourceY: 200, targetY: 200 })

    const handle = screen.getByTestId('route-handle-rel-1')
    expect(handle).toHaveAttribute('data-axis', 'y')

    fireEvent.pointerDown(handle, { button: 0, pointerId: 3, clientX: 200, clientY: 200 })
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 200, clientY: 120 })
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 200, clientY: 120 })

    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({ axis: 'y', position: 120 })
  })
})
