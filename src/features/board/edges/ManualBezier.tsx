import './ManualBezier.css'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { getBezierPath, useReactFlow, type Position } from '@xyflow/react'

export type BezierPoint = { x: number; y: number }
export type BezierControls = { source?: BezierPoint; target?: BezierPoint }
type End = 'source' | 'target'

export type ManualBezierProps = {
  id: string
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourcePosition: Position
  targetPosition: Position
  controls?: BezierControls
  selected: boolean
  onCommit: (controls: BezierControls | undefined) => void
  render: (path: string, labelX: number, labelY: number) => ReactNode
  renderGrips: (children: ReactNode) => ReactNode
}

type Session = {
  end: End
  pointerId: number
  element: SVGGElement
  startClientX: number
  startClientY: number
  start: BezierPoint
  current: BezierPoint
  base: BezierControls
  cleanup: () => void
}

const KEY_STEP = 1
const LARGE_KEY_STEP = 10

function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : 0.25 * 25 * Math.sqrt(-distance)
}

function automaticControl(x: number, y: number, otherX: number, otherY: number, side: Position): BezierPoint {
  if (side === 'left') return { x: x - controlOffset(x - otherX), y }
  if (side === 'right') return { x: x + controlOffset(otherX - x), y }
  if (side === 'top') return { x, y: y - controlOffset(y - otherY) }
  return { x, y: y + controlOffset(otherY - y) }
}

function round(value: number): number {
  return Math.round(value)
}

function midpoint(a: number, b: number, c: number, d: number): number {
  return (a + 3 * b + 3 * c + d) / 8
}

export function ManualBezier({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, controls, selected, onCommit, render, renderGrips }: ManualBezierProps) {
  const reactFlow = useReactFlow()
  const [preview, setPreview] = useState<BezierControls | null>(null)
  const [dragging, setDragging] = useState<End | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit

  const stop = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    sessionRef.current = null
    session.cleanup()
    try { session.element.releasePointerCapture?.(session.pointerId) } catch { /* capture already released */ }
    setPreview(null)
    setDragging(null)
  }, [])

  useEffect(() => () => stop(), [stop])
  useEffect(() => { if (!selected) stop() }, [selected, stop])

  const autoSource = automaticControl(sourceX, sourceY, targetX, targetY, sourcePosition)
  const autoTarget = automaticControl(targetX, targetY, sourceX, sourceY, targetPosition)
  // Collinear automatic tangents meet at the midpoint. Spread the two
  // controls along the same line so both remain draggable beside the label.
  if (autoSource.x === autoTarget.x && autoSource.y === autoTarget.y) {
    autoSource.x = sourceX + (targetX - sourceX) / 3
    autoSource.y = sourceY + (targetY - sourceY) / 3
    autoTarget.x = targetX + (sourceX - targetX) / 3
    autoTarget.y = targetY + (sourceY - targetY) / 3
  }
  const active = preview ?? controls
  const sourceControl = active?.source
    ? { x: sourceX + active.source.x, y: sourceY + active.source.y }
    : autoSource
  const targetControl = active?.target
    ? { x: targetX + active.target.x, y: targetY + active.target.y }
    : autoTarget
  const hasCustom = Boolean(active?.source || active?.target)
  const [automaticPath, autoLabelX, autoLabelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  const path = hasCustom
    ? `M${sourceX},${sourceY} C${sourceControl.x},${sourceControl.y} ${targetControl.x},${targetControl.y} ${targetX},${targetY}`
    : automaticPath
  const labelX = hasCustom ? midpoint(sourceX, sourceControl.x, targetControl.x, targetX) : autoLabelX
  const labelY = hasCustom ? midpoint(sourceY, sourceControl.y, targetControl.y, targetY) : autoLabelY

  const relativeFor = (end: End, point: BezierPoint): BezierPoint => ({
    x: round(point.x - (end === 'source' ? sourceX : targetX)),
    y: round(point.y - (end === 'source' ? sourceY : targetY)),
  })

  const onPointerDown = (end: End, point: BezierPoint, event: ReactPointerEvent<SVGGElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    stop()
    const element = event.currentTarget
    try { element.setPointerCapture?.(event.pointerId) } catch { /* browser may not support capture */ }
    const base = { ...controls }
    const start = relativeFor(end, point)
    const getZoom = () => {
      const zoom = reactFlow.getZoom()
      return Number.isFinite(zoom) && zoom > 0 ? zoom : 1
    }
    const onMove = (move: PointerEvent) => {
      const session = sessionRef.current
      if (!session || move.pointerId !== session.pointerId) return
      const zoom = getZoom()
      session.current = {
        x: round(session.start.x + (move.clientX - session.startClientX) / zoom),
        y: round(session.start.y + (move.clientY - session.startClientY) / zoom),
      }
      setPreview({ ...session.base, [end]: session.current })
    }
    const onUp = (up: PointerEvent) => {
      const session = sessionRef.current
      if (!session || up.pointerId !== session.pointerId) return
      const changed = session.current.x !== session.start.x || session.current.y !== session.start.y
      const next = { ...session.base, [end]: session.current }
      stop()
      if (changed) commitRef.current(next)
    }
    const onCancel = (cancel: PointerEvent) => { if (sessionRef.current?.pointerId === cancel.pointerId) stop() }
    const onEscape = (key: KeyboardEvent) => {
      if (key.key !== 'Escape' || !sessionRef.current) return
      key.preventDefault()
      key.stopPropagation()
      key.stopImmediatePropagation()
      stop()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('blur', stop)
    sessionRef.current = {
      end, pointerId: event.pointerId, element,
      startClientX: event.clientX, startClientY: event.clientY,
      start, current: start, base,
      cleanup: () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('keydown', onEscape, true)
        window.removeEventListener('blur', stop)
      },
    }
    setDragging(end)
  }

  const onKeyDown = (end: End, point: BezierPoint, event: ReactKeyboardEvent<SVGGElement>) => {
    if (event.key === 'Escape' && sessionRef.current) {
      event.preventDefault()
      event.stopPropagation()
      stop()
      return
    }
    const step = event.shiftKey ? LARGE_KEY_STEP : KEY_STEP
    const delta = event.key === 'ArrowLeft' ? { x: -step, y: 0 }
      : event.key === 'ArrowRight' ? { x: step, y: 0 }
      : event.key === 'ArrowUp' ? { x: 0, y: -step }
      : event.key === 'ArrowDown' ? { x: 0, y: step } : null
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    const current = relativeFor(end, point)
    commitRef.current({ ...controls, [end]: { x: current.x + delta.x, y: current.y + delta.y } })
  }

  return <>
    {render(path, labelX, labelY)}
    {selected && renderGrips(([
      { end: 'source' as End, anchor: { x: sourceX, y: sourceY }, point: sourceControl, label: 'Ajustar controle Bézier da origem' },
      { end: 'target' as End, anchor: { x: targetX, y: targetY }, point: targetControl, label: 'Ajustar controle Bézier do destino' },
    ]).map(({ end, anchor, point, label }) => <g key={end} className="nexora-bezier-control nodrag nopan" data-testid={`bezier-handle-${id}-${end}`} data-end={end} data-dragging={dragging === end ? 'true' : 'false'} role="button" tabIndex={0} aria-label={label} onPointerDown={event => onPointerDown(end, point, event)} onKeyDown={event => onKeyDown(end, point, event)} onClick={event => event.stopPropagation()}>
      <line className="nexora-bezier-tether" x1={anchor.x} y1={anchor.y} x2={point.x} y2={point.y} />
      <circle className="nexora-bezier-hit" cx={point.x} cy={point.y} r={13} />
      <circle className="nexora-bezier-focus" cx={point.x} cy={point.y} r={9} />
      <circle className="nexora-bezier-knob" cx={point.x} cy={point.y} r={5} />
    </g>))}
  </>
}
