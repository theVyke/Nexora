import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Position, ReactFlowProvider } from '@xyflow/react'
import {
  ManualOrthogonal,
  type ManualOrthogonalRoute,
  type ObstacleRect,
} from './ManualOrthogonal'

const routeAroundObstaclesMock = vi.fn()

vi.mock('./obstacleRouting', () => ({
  routeAroundObstacles: (...args: unknown[]) => routeAroundObstaclesMock(...args),
}))

beforeAll(() => {
  if (!window.PointerEvent) {
    vi.stubGlobal(
      'PointerEvent',
      class extends MouseEvent {
        pointerId: number
        constructor(type: string, init: PointerEventInit = {}) {
          super(type, init)
          this.pointerId = init.pointerId ?? 0
        }
      },
    )
  }
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  routeAroundObstaclesMock.mockReset()
})

function renderEdge(props: {
  selected?: boolean
  route?: ManualOrthogonalRoute
  rounded?: boolean
  obstacles?: ObstacleRect[]
  onCommit?: (route: ManualOrthogonalRoute | undefined) => void
}) {
  const onCommit = props.onCommit ?? vi.fn()
  const renderSpy = vi.fn((path: string, labelX: number, labelY: number) => (
    <path data-testid="rendered-edge" d={path} data-label-x={labelX} data-label-y={labelY} />
  ))

  const result = render(
    <ReactFlowProvider>
      <svg>
        <ManualOrthogonal
          id="rel-multi"
          sourceX={100}
          sourceY={200}
          targetX={700}
          targetY={200}
          sourcePosition={Position.Right}
          targetPosition={Position.Left}
          selected={props.selected ?? true}
          route={props.route}
          rounded={props.rounded}
          obstacles={props.obstacles}
          onCommit={onCommit}
          render={renderSpy}
        />
      </svg>
    </ReactFlowProvider>,
  )

  return { ...result, onCommit, renderSpy }
}

describe('ManualOrthogonal · M23 múltiplas dobras, arredondamento e obstáculos', () => {
  it('centraliza a alça no trecho arredondado curto e evita botões sobre as curvas', () => {
    const onCommit = vi.fn()
    renderEdge({
      rounded: true,
      onCommit,
      route: {
        axis: 'y',
        position: 100,
        bends: [
          { axis: 'x', position: 400 },
          { axis: 'y', position: 140 },
        ],
      },
    })

    const shortGrip = screen.getByTestId('route-handle-rel-multi-bend-1')
    expect(shortGrip).toHaveAttribute('transform', 'translate(400, 120)')
    expect(screen.queryByTestId('route-add-bend-rel-multi-bend-1')).not.toBeInTheDocument()
    expect(screen.queryByTestId('route-remove-bend-rel-multi-bend-1')).not.toBeInTheDocument()
    expect(screen.getByTestId('route-add-bend-rel-multi-primary')).toBeInTheDocument()
    fireEvent.keyDown(shortGrip, { key: 'Delete' })
    expect(onCommit).toHaveBeenCalledOnce()
  })

  it('chama routeAroundObstacles em modo automático, aplica rounded e desenha aviso quando bloqueado', () => {
    const obstacles: ObstacleRect[] = [{ x: 300, y: 140, width: 160, height: 120 }]
    routeAroundObstaclesMock.mockReturnValue({
      points: [
        { x: 100, y: 200 },
        { x: 240, y: 200 },
        { x: 240, y: 90 },
        { x: 520, y: 90 },
        { x: 520, y: 200 },
        { x: 700, y: 200 },
      ],
      blocked: true,
    })

    renderEdge({ selected: false, rounded: true, obstacles })

    expect(routeAroundObstaclesMock).toHaveBeenCalledTimes(1)
    expect(routeAroundObstaclesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceX: 100,
        sourceY: 200,
        targetX: 700,
        targetY: 200,
        rounded: true,
      }),
      obstacles,
    )
    expect(screen.getByTestId('rendered-edge').getAttribute('d')).toContain(' Q ')
    expect(screen.getByTestId('route-blocked-warning-rel-multi')).toBeInTheDocument()
  })

  it('ignora routeAroundObstacles e aviso de bloqueio quando existe rota manual (bypass manual)', () => {
    const obstacles: ObstacleRect[] = [{ x: 300, y: 140, width: 160, height: 120 }]
    const route: ManualOrthogonalRoute = {
      axis: 'y',
      position: 100,
      bends: [
        { axis: 'x', position: 400 },
        { axis: 'y', position: 280 },
      ],
    }

    renderEdge({ selected: true, route, obstacles })

    expect(routeAroundObstaclesMock).not.toHaveBeenCalled()
    expect(screen.queryByTestId('route-blocked-warning-rel-multi')).not.toBeInTheDocument()
  })

  it('permite arrastar uma dobra específica sem alterar as outras dobras', () => {
    const onCommit = vi.fn()
    const route: ManualOrthogonalRoute = {
      axis: 'y',
      position: 100,
      bends: [
        { axis: 'x', position: 400 },
        { axis: 'y', position: 280 },
      ],
    }

    renderEdge({ selected: true, route, onCommit })

    const secondBendHandle = screen.getByTestId('route-handle-rel-multi-bend-1')
    expect(secondBendHandle).toHaveAttribute('data-axis', 'x')

    fireEvent.pointerDown(secondBendHandle, { button: 0, pointerId: 7, clientX: 400, clientY: 180 })
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 455, clientY: 180 })
    expect(onCommit).not.toHaveBeenCalled()

    fireEvent.pointerUp(window, { pointerId: 7, clientX: 455, clientY: 180 })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith({
      axis: 'y',
      position: 100,
      bends: [
        { axis: 'x', position: 455 },
        { axis: 'y', position: 280 },
      ],
    })
  })

  it('permite adicionar e remover dobras pelos controles da alça e pelo teclado', () => {
    const onCommit = vi.fn()
    const route: ManualOrthogonalRoute = {
      axis: 'y',
      position: 100,
      bends: [
        { axis: 'x', position: 400 },
      ],
    }

    renderEdge({ selected: true, route, onCommit })

    fireEvent.click(screen.getByTestId('route-add-bend-rel-multi-primary'))
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0][0].bends).toHaveLength(3)

    fireEvent.click(screen.getByTestId('route-remove-bend-rel-multi-bend-1'))
    expect(onCommit).toHaveBeenCalledTimes(2)
    expect(onCommit).toHaveBeenLastCalledWith({ axis: 'y', position: 100 })

    const primaryHandle = screen.getByTestId('route-handle-rel-multi')
    fireEvent.keyDown(primaryHandle, { key: 'Delete' })
    expect(onCommit).toHaveBeenCalledTimes(3)
    expect(onCommit).toHaveBeenLastCalledWith({ axis: 'x', position: 400 })
  })
})
