import './ManualOrthogonal.css'

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useReactFlow, type Position } from '@xyflow/react'
import { routeAroundObstacles } from './obstacleRouting'
import {
  addBendToRoute,
  buildOrthogonalLayoutFromPoints,
  computeOrthogonalLayout,
  createManualRouteFromBends,
  DEFAULT_CORNER_RADIUS,
  normalizeManualBends,
  removeBendFromRoute,
  type ManualBend,
  type ManualOrthogonalRoute,
  type ObstacleRect,
  type OrthogonalGrip,
  type OrthogonalLayout,
  type OrthogonalLayoutParams,
} from './orthogonalGeometry'

export type { ManualBend, ManualOrthogonalRoute, ObstacleRect }

export type ManualOrthogonalProps = {
  id: string
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourcePosition: Position
  targetPosition: Position
  selected: boolean
  route?: ManualOrthogonalRoute
  rounded?: boolean
  hasLabel?: boolean
  obstacles?: ObstacleRect[]
  onCommit(route: ManualOrthogonalRoute | undefined): void
  render: (path: string, labelX: number, labelY: number) => ReactNode
  renderGrips?: (children: ReactNode) => ReactNode
}

type DragSession = {
  gripId: string
  axis: 'x' | 'y'
  bendIndex?: number
  segmentIndex: number
  primarySegmentIndex: number
  baseBends: ManualBend[]
  pointerId: number
  target: SVGGElement | null
  startClientX: number
  startClientY: number
  startPosition: number
  currentPosition: number
  moved: boolean
  cleanup: () => void
}

const KEYBOARD_STEP = 10
const KEYBOARD_STEP_LARGE = 24
const ACTION_BUTTON_OFFSET = 22
const ACTION_BUTTON_CLEARANCE = 9
const GRIP_CLEARANCE = 13

function getRoundedControls(layout: OrthogonalLayout, hasLabel: boolean) {
  const controls = layout.grips.map((grip) => {
    const segment = layout.segments[grip.segmentIndex]
    const trim = (neighborLength: number | undefined) =>
      neighborLength === undefined
        ? 0
        : Math.min(DEFAULT_CORNER_RADIUS, segment.length / 2, neighborLength / 2)
    const start = trim(layout.segments[grip.segmentIndex - 1]?.length)
    const end = trim(layout.segments[grip.segmentIndex + 1]?.length)
    const midpoint = (start + segment.length - end) / 2
    const hasDefaultLabel = hasLabel &&
      layout.labelX === (segment.x1 + segment.x2) / 2 &&
      layout.labelY === (segment.y1 + segment.y2) / 2
    const originalPosition = Math.hypot(grip.x - segment.x1, grip.y - segment.y1)
    const position = hasDefaultLabel
      ? Math.max(start, Math.min(segment.length - end, originalPosition))
      : midpoint
    const ratio = position / segment.length
    const forward = segment.x2 > segment.x1 || segment.y2 > segment.y1
    const before = position - start
    const after = segment.length - end - position
    return {
      grip: {
        ...grip,
        x: segment.x1 + (segment.x2 - segment.x1) * ratio,
        y: segment.y1 + (segment.y2 - segment.y1) * ratio,
      },
      negativeSpace: forward ? before : after,
      positiveSpace: forward ? after : before,
    }
  })
  const occupied = controls.map(({ grip }) => ({ x: grip.x, y: grip.y, clearance: GRIP_CLEARANCE }))

  return controls.map(({ grip, negativeSpace, positiveSpace }) => {
    const placeAction = (direction: number, space: number) => {
      if (space < ACTION_BUTTON_OFFSET + ACTION_BUTTON_CLEARANCE) return false
      const x = grip.x + (grip.axis === 'y' ? direction * ACTION_BUTTON_OFFSET : 0)
      const y = grip.y + (grip.axis === 'x' ? direction * ACTION_BUTTON_OFFSET : 0)
      if (occupied.some((point) => {
        const separation = point.clearance + ACTION_BUTTON_CLEARANCE
        return Math.abs(point.x - x) < separation && Math.abs(point.y - y) < separation
      })) return false
      occupied.push({ x, y, clearance: ACTION_BUTTON_CLEARANCE })
      return true
    }
    return {
      grip,
      showAdd: placeAction(1, positiveSpace),
      showRemove: grip.bendIndex !== undefined && placeAction(-1, negativeSpace),
    }
  })
}

function roundCoord(value: number): number {
  return Math.round(value)
}

function buildRouteForDrag(
  axis: 'x' | 'y',
  nextPosition: number,
  bendIndex: number | undefined,
  segmentIndex: number,
  primarySegmentIndex: number,
  baseBends: ManualBend[],
): ManualOrthogonalRoute {
  if (bendIndex !== undefined && baseBends.length > 0 && bendIndex >= 0 && bendIndex < baseBends.length) {
    const nextBends = baseBends.map((bend, idx) =>
      idx === bendIndex ? { ...bend, position: nextPosition } : bend,
    )
    return createManualRouteFromBends(nextBends)!
  }

  if (baseBends.length > 0) {
    const inserted: ManualBend = { axis, position: nextPosition }
    const nextBends =
      segmentIndex < primarySegmentIndex
        ? [inserted, ...baseBends]
        : [...baseBends, inserted]
    return createManualRouteFromBends(nextBends)!
  }

  return { axis, position: nextPosition }
}

export function ManualOrthogonal({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  route,
  rounded,
  hasLabel = false,
  obstacles,
  onCommit,
  render,
  renderGrips = (children) => children,
}: ManualOrthogonalProps) {
  const reactFlow = useReactFlow()
  const [previewRoute, setPreviewRoute] = useState<ManualOrthogonalRoute | null>(null)
  const [draggingGripId, setDraggingGripId] = useState<string | null>(null)
  const sessionRef = useRef<DragSession | null>(null)
  const onCommitRef = useRef(onCommit)
  onCommitRef.current = onCommit

  const endSession = useCallback(() => {
    const session = sessionRef.current
    if (!session) {
      return
    }
    sessionRef.current = null
    session.cleanup()
    try {
      if (session.target && typeof session.target.releasePointerCapture === 'function') {
        session.target.releasePointerCapture(session.pointerId)
      }
    } catch {
      // Ignora caso o ponteiro já tenha sido liberado pelo navegador
    }
    setDraggingGripId(null)
    setPreviewRoute(null)
  }, [])

  useEffect(() => {
    return () => {
      endSession()
    }
  }, [endSession])

  useEffect(() => {
    if (!selected && sessionRef.current) {
      endSession()
    }
  }, [selected, endSession])

  const activeRoute = previewRoute ?? route

  const { layout, blocked } = useMemo(() => {
    const layoutParams: OrthogonalLayoutParams = {
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      route: activeRoute,
      rounded,
    }
    if (!activeRoute && obstacles && obstacles.length > 0) {
      const routed = routeAroundObstacles(layoutParams, obstacles)
      return {
        layout: buildOrthogonalLayoutFromPoints(routed.points, layoutParams),
        blocked: routed.blocked,
      }
    }
    return {
      layout: computeOrthogonalLayout(layoutParams),
      blocked: false,
    }
  }, [
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    activeRoute,
    rounded,
    obstacles,
  ])

  const primarySegmentIndex = useMemo(() => {
    const primaryGrip = layout.grips.find((grip) => grip.primary)
    return primaryGrip ? primaryGrip.segmentIndex : 0
  }, [layout.grips])

  const controls = useMemo(() => rounded
    ? getRoundedControls(layout, hasLabel)
    : layout.grips.map((grip) => ({
      grip,
      showAdd: true,
      showRemove: grip.bendIndex !== undefined,
    })), [hasLabel, layout, rounded])

  const getSafeZoom = useCallback((): number => {
    try {
      const zoom = reactFlow.getZoom()
      return Number.isFinite(zoom) && zoom > 0 ? zoom : 1
    } catch {
      return 1
    }
  }, [reactFlow])

  const handleAddBend = useCallback(
    (grip: OrthogonalGrip) => {
      const nextRoute = addBendToRoute(
        {
          sourceX,
          sourceY,
          targetX,
          targetY,
          sourcePosition,
          targetPosition,
          route,
          rounded,
        },
        grip.segmentIndex,
      )
      onCommitRef.current(nextRoute)
    },
    [sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, route, rounded],
  )

  const handleRemoveBend = useCallback(
    (grip: OrthogonalGrip) => {
      if (grip.bendIndex === undefined) {
        return
      }
      const nextRoute = removeBendFromRoute(route, grip.bendIndex)
      onCommitRef.current(nextRoute)
    },
    [route],
  )

  const handlePointerDown = useCallback(
    (grip: OrthogonalGrip, event: ReactPointerEvent<SVGGElement>) => {
      if (event.button !== 0) {
        return
      }
      event.stopPropagation()
      event.preventDefault()

      if (sessionRef.current) {
        endSession()
      }

      const target = event.currentTarget
      try {
        target.setPointerCapture?.(event.pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const startPosition = grip.position
      const startClientX = event.clientX
      const startClientY = event.clientY
      const baseBends = normalizeManualBends(route)

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || moveEvent.pointerId !== session.pointerId) {
          return
        }
        const zoom = getSafeZoom()
        const deltaClient =
          session.axis === 'x'
            ? moveEvent.clientX - session.startClientX
            : moveEvent.clientY - session.startClientY
        const nextPosition = roundCoord(session.startPosition + deltaClient / zoom)
        if (nextPosition !== session.startPosition) {
          session.moved = true
        }
        session.currentPosition = nextPosition
        setPreviewRoute(
          buildRouteForDrag(
            session.axis,
            nextPosition,
            session.bendIndex,
            session.segmentIndex,
            session.primarySegmentIndex,
            session.baseBends,
          ),
        )
      }

      const handlePointerUp = (upEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || upEvent.pointerId !== session.pointerId) {
          return
        }
        const shouldCommit = session.moved && session.currentPosition !== session.startPosition
        const committedRoute = buildRouteForDrag(
          session.axis,
          session.currentPosition,
          session.bendIndex,
          session.segmentIndex,
          session.primarySegmentIndex,
          session.baseBends,
        )
        endSession()
        if (shouldCommit) {
          onCommitRef.current(committedRoute)
        }
      }

      const handlePointerCancel = (cancelEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || cancelEvent.pointerId !== session.pointerId) {
          return
        }
        endSession()
      }

      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape' && sessionRef.current) {
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          endSession()
        }
      }

      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
      window.addEventListener('keydown', handleKeyDown, true)

      sessionRef.current = {
        gripId: grip.id,
        axis: grip.axis,
        bendIndex: grip.bendIndex,
        segmentIndex: grip.segmentIndex,
        primarySegmentIndex,
        baseBends,
        pointerId: event.pointerId,
        target,
        startClientX,
        startClientY,
        startPosition,
        currentPosition: startPosition,
        moved: false,
        cleanup: () => {
          window.removeEventListener('pointermove', handlePointerMove)
          window.removeEventListener('pointerup', handlePointerUp)
          window.removeEventListener('pointercancel', handlePointerCancel)
          window.removeEventListener('keydown', handleKeyDown, true)
        },
      }

      setDraggingGripId(grip.id)
    },
    [endSession, getSafeZoom, primarySegmentIndex, route],
  )

  const handleGripKeyDown = useCallback(
    (grip: OrthogonalGrip, event: ReactKeyboardEvent<SVGGElement>) => {
      if (event.key === 'Escape' && sessionRef.current) {
        event.preventDefault()
        event.stopPropagation()
        endSession()
        return
      }

      if (event.key === '+' || event.key === '=' || event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        handleAddBend(grip)
        return
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && grip.bendIndex !== undefined) {
        event.preventDefault()
        event.stopPropagation()
        handleRemoveBend(grip)
        return
      }

      const step = event.shiftKey ? KEYBOARD_STEP_LARGE : KEYBOARD_STEP
      let delta = 0

      if (grip.axis === 'x') {
        if (event.key === 'ArrowLeft') {
          delta = -step
        } else if (event.key === 'ArrowRight') {
          delta = step
        }
      } else {
        if (event.key === 'ArrowUp') {
          delta = -step
        } else if (event.key === 'ArrowDown') {
          delta = step
        }
      }

      if (delta === 0) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      const baseBends = normalizeManualBends(route)
      onCommitRef.current(
        buildRouteForDrag(
          grip.axis,
          roundCoord(grip.position + delta),
          grip.bendIndex,
          grip.segmentIndex,
          primarySegmentIndex,
          baseBends,
        ),
      )
    },
    [endSession, handleAddBend, handleRemoveBend, primarySegmentIndex, route],
  )

  return (
    <>
      {render(layout.path, layout.labelX, layout.labelY)}
      {blocked && (
        <g
          className="nexora-route-blocked-warning"
          data-testid={`route-blocked-warning-${id}`}
          transform={`translate(${layout.labelX}, ${layout.labelY - 18})`}
          role="status"
          aria-label="Sem passagem livre entre os obstáculos"
          pointerEvents="none"
        >
          <title>Sem passagem livre entre os obstáculos</title>
          <circle r={9} fill="#1C1C1B" stroke="#FF9590" strokeWidth={1.5} />
          <line x1={0} y1={-4} x2={0} y2={1} stroke="#FF9590" strokeWidth={1.6} strokeLinecap="round" />
          <circle cx={0} cy={4} r={1} fill="#FF9590" />
        </g>
      )}
      {selected &&
        renderGrips(
          controls.map(({ grip, showAdd, showRemove }) => {
            const isVerticalSegment = grip.axis === 'x'
            const width = isVerticalSegment ? 10 : 18
            const height = isVerticalSegment ? 18 : 10
            const isDragging = draggingGripId === grip.id
            const roundedPos = roundCoord(grip.position)
            const ariaLabel = isVerticalSegment
              ? 'Ajustar trecho vertical da conexão'
              : 'Ajustar trecho horizontal da conexão'
            const addX = isVerticalSegment ? grip.x : grip.x + ACTION_BUTTON_OFFSET
            const addY = isVerticalSegment ? grip.y + ACTION_BUTTON_OFFSET : grip.y
            const removeX = isVerticalSegment ? grip.x : grip.x - ACTION_BUTTON_OFFSET
            const removeY = isVerticalSegment ? grip.y - ACTION_BUTTON_OFFSET : grip.y

            return (
              <Fragment key={grip.id}>
                <g
                  className="nexora-route-grip nodrag nopan"
                  data-testid={grip.primary ? `route-handle-${id}` : `route-handle-${id}-${grip.id}`}
                  data-axis={grip.axis}
                  data-dragging={isDragging ? 'true' : 'false'}
                  {...(grip.bendIndex !== undefined ? { 'data-bend-index': grip.bendIndex } : {})}
                  transform={`translate(${grip.x}, ${grip.y})`}
                  role="slider"
                  tabIndex={0}
                  aria-label={ariaLabel}
                  aria-keyshortcuts={grip.bendIndex === undefined ? 'Enter' : 'Enter Delete'}
                  aria-orientation={isVerticalSegment ? 'horizontal' : 'vertical'}
                  aria-valuenow={roundedPos}
                  aria-valuetext={`${roundedPos} px`}
                  onPointerDown={(event) => handlePointerDown(grip, event)}
                  onDoubleClick={(event) => {
                    event.stopPropagation()
                    handleAddBend(grip)
                  }}
                  onKeyDown={(event) => handleGripKeyDown(grip, event)}
                  onClick={(event) => event.stopPropagation()}
                >
                  <title>{grip.bendIndex === undefined
                    ? 'Arraste para ajustar. Enter ou duplo clique para adicionar uma dobra.'
                    : 'Arraste para ajustar. Enter adiciona uma dobra e Delete remove a atual.'}</title>
                  <rect
                    className="nexora-route-grip-hit"
                    x={-13}
                    y={-13}
                    width={26}
                    height={26}
                  />
                  <rect
                    className="nexora-route-grip-focus"
                    x={-width / 2 - 4}
                    y={-height / 2 - 4}
                    width={width + 8}
                    height={height + 8}
                    rx={4}
                  />
                  <rect
                    className="nexora-route-grip-body"
                    x={-width / 2}
                    y={-height / 2}
                    width={width}
                    height={height}
                    rx={2}
                  />
                  {isVerticalSegment ? (
                    <>
                      <line className="nexora-route-grip-line" x1={-1.5} y1={-4} x2={-1.5} y2={4} />
                      <line className="nexora-route-grip-line" x1={1.5} y1={-4} x2={1.5} y2={4} />
                    </>
                  ) : (
                    <>
                      <line className="nexora-route-grip-line" x1={-4} y1={-1.5} x2={4} y2={-1.5} />
                      <line className="nexora-route-grip-line" x1={-4} y1={1.5} x2={4} y2={1.5} />
                    </>
                  )}
                </g>
                {!draggingGripId && showAdd && (
                  <g
                    className="nexora-route-grip nodrag nopan"
                    data-testid={`route-add-bend-${id}-${grip.id}`}
                    transform={`translate(${addX}, ${addY})`}
                    role="button"
                    tabIndex={0}
                    aria-label="Adicionar dobra neste trecho"
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      event.preventDefault()
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      handleAddBend(grip)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        event.stopPropagation()
                        handleAddBend(grip)
                      }
                    }}
                  >
                    <circle r={7} fill="#1C1C1B" stroke="#EF4E03" strokeWidth={1.25} />
                    <line x1={-3} y1={0} x2={3} y2={0} stroke="#EF4E03" strokeWidth={1.25} strokeLinecap="round" />
                    <line x1={0} y1={-3} x2={0} y2={3} stroke="#EF4E03" strokeWidth={1.25} strokeLinecap="round" />
                  </g>
                )}
                {!draggingGripId && showRemove && (
                  <g
                    className="nexora-route-grip nodrag nopan"
                    data-testid={`route-remove-bend-${id}-${grip.id}`}
                    transform={`translate(${removeX}, ${removeY})`}
                    role="button"
                    tabIndex={0}
                    aria-label="Remover dobra"
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      event.preventDefault()
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      handleRemoveBend(grip)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        event.stopPropagation()
                        handleRemoveBend(grip)
                      }
                    }}
                  >
                    <circle r={7} fill="#1C1C1B" stroke="#FF9590" strokeWidth={1.25} />
                    <line x1={-2.5} y1={-2.5} x2={2.5} y2={2.5} stroke="#FF9590" strokeWidth={1.25} strokeLinecap="round" />
                    <line x1={2.5} y1={-2.5} x2={-2.5} y2={2.5} stroke="#FF9590" strokeWidth={1.25} strokeLinecap="round" />
                  </g>
                )}
              </Fragment>
            )
          }),
        )}
    </>
  )
}
