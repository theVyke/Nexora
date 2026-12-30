import './EdgeLabelOverlay.css'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { EdgeLabelRenderer, useReactFlow } from '@xyflow/react'
import { RotateCcw } from 'lucide-react'
import type { EdgeLabelTypography } from '../../../core/domain/canvas'
import { getEdgeLabelFontFamily, normalizeEdgeLabelTypography } from './edgeStyle'
import type { FlowPoint } from './orthogonalGeometry'
import {
  areEdgeLabelPositionsEqual,
  normalizeEdgeLabelPosition,
  projectPointToEdgeLabelPosition,
  resolveRenderedEdgeLabelPoint,
  type EdgeLabelPosition,
} from './labelGeometry'

export type EdgeLabelOverlayProps = {
  edgeId: string
  label: string
  labelTypography?: EdgeLabelTypography | undefined
  selected: boolean
  polyline: readonly FlowPoint[]
  defaultX: number
  defaultY: number
  labelPosition?: EdgeLabelPosition
  onLabelPositionChange?: (edgeId: string, position: EdgeLabelPosition | undefined) => void
}

type DragSession = {
  pointerId: number
  target: HTMLElement | null
  grabOffsetX: number
  grabOffsetY: number
  initialPosition: EdgeLabelPosition | undefined
  currentPosition: EdgeLabelPosition | undefined
  moved: boolean
  cleanup: () => void
}

const KEYBOARD_T_STEP = 0.05
const KEYBOARD_T_STEP_LARGE = 0.1
const KEYBOARD_OFFSET_STEP = 8
const KEYBOARD_OFFSET_STEP_LARGE = 20

export function EdgeLabelOverlay({
  edgeId,
  label,
  labelTypography,
  selected,
  polyline,
  defaultX,
  defaultY,
  labelPosition,
  onLabelPositionChange,
}: EdgeLabelOverlayProps) {
  const reactFlow = useReactFlow()
  const [previewPosition, setPreviewPosition] = useState<EdgeLabelPosition | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const sessionRef = useRef<DragSession | null>(null)
  const polylineRef = useRef(polyline)
  polylineRef.current = polyline
  const onChangeRef = useRef(onLabelPositionChange)
  onChangeRef.current = onLabelPositionChange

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
    setIsDragging(false)
    setPreviewPosition(null)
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

  const normalizedStored = normalizeEdgeLabelPosition(labelPosition)
  const activePosition = previewPosition ?? normalizedStored
  const rendered = resolveRenderedEdgeLabelPoint({
    points: polyline,
    defaultX,
    defaultY,
    position: activePosition,
  })

  const canReposition = selected && Boolean(onLabelPositionChange)

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!canReposition || event.button !== 0) {
        return
      }
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.focus({ preventScroll: true })

      if (sessionRef.current) {
        endSession()
      }

      const target = event.currentTarget
      try {
        target.setPointerCapture?.(event.pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const pointerFlow = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })
      const grabOffsetX = pointerFlow.x - rendered.x
      const grabOffsetY = pointerFlow.y - rendered.y

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || moveEvent.pointerId !== session.pointerId) {
          return
        }
        const flowPos = reactFlow.screenToFlowPosition({
          x: moveEvent.clientX,
          y: moveEvent.clientY,
        })
        const nextPos = projectPointToEdgeLabelPosition(polylineRef.current, {
          x: flowPos.x - session.grabOffsetX,
          y: flowPos.y - session.grabOffsetY,
        })
        if (!areEdgeLabelPositionsEqual(nextPos, session.initialPosition)) {
          session.moved = true
        }
        session.currentPosition = nextPos
        setPreviewPosition(nextPos)
      }

      const handlePointerUp = (upEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || upEvent.pointerId !== session.pointerId) {
          return
        }
        const committed = session.currentPosition
        const shouldCommit =
          session.moved &&
          committed !== undefined &&
          !areEdgeLabelPositionsEqual(committed, session.initialPosition)
        endSession()
        if (shouldCommit) {
          onChangeRef.current?.(edgeId, committed)
        }
      }

      const handlePointerCancel = (cancelEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || cancelEvent.pointerId !== session.pointerId) {
          return
        }
        endSession()
      }

      const handleKeyDownCapture = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== 'Escape' || !sessionRef.current) {
          return
        }
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        keyEvent.stopImmediatePropagation()
        endSession()
      }

      const handleWindowBlur = () => {
        endSession()
      }

      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
      window.addEventListener('keydown', handleKeyDownCapture, true)
      window.addEventListener('blur', handleWindowBlur)

      sessionRef.current = {
        pointerId: event.pointerId,
        target,
        grabOffsetX,
        grabOffsetY,
        initialPosition: normalizedStored,
        currentPosition: normalizedStored,
        moved: false,
        cleanup: () => {
          window.removeEventListener('pointermove', handlePointerMove)
          window.removeEventListener('pointerup', handlePointerUp)
          window.removeEventListener('pointercancel', handlePointerCancel)
          window.removeEventListener('keydown', handleKeyDownCapture, true)
          window.removeEventListener('blur', handleWindowBlur)
        },
      }

      setIsDragging(true)
    },
    [canReposition, edgeId, endSession, normalizedStored, reactFlow, rendered.x, rendered.y],
  )

  const handleReset = useCallback(
    (event?: ReactMouseEvent<HTMLElement>) => {
      event?.stopPropagation()
      event?.preventDefault()
      endSession()
      if (normalizedStored !== undefined) {
        onChangeRef.current?.(edgeId, undefined)
      }
    },
    [edgeId, endSession, normalizedStored],
  )

  const handleDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!canReposition || !normalizedStored) {
        return
      }
      handleReset(event)
    },
    [canReposition, handleReset, normalizedStored],
  )

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!canReposition) {
        return
      }

      if (event.key === 'Escape' && sessionRef.current) {
        event.preventDefault()
        event.stopPropagation()
        endSession()
        return
      }

      if (event.key === 'Home' || event.key === '0') {
        if (normalizedStored !== undefined) {
          event.preventDefault()
          event.stopPropagation()
          onChangeRef.current?.(edgeId, undefined)
        }
        return
      }

      const stepT = event.shiftKey ? KEYBOARD_T_STEP_LARGE : KEYBOARD_T_STEP
      const stepOffset = event.shiftKey ? KEYBOARD_OFFSET_STEP_LARGE : KEYBOARD_OFFSET_STEP
      let deltaT = 0
      let deltaOffset = 0

      switch (event.key) {
        case 'ArrowRight':
          deltaT = stepT
          break
        case 'ArrowLeft':
          deltaT = -stepT
          break
        case 'ArrowUp':
          deltaOffset = stepOffset
          break
        case 'ArrowDown':
          deltaOffset = -stepOffset
          break
        default:
          return
      }

      event.preventDefault()
      event.stopPropagation()

      const basePosition =
        normalizedStored ??
        projectPointToEdgeLabelPosition(polylineRef.current, { x: defaultX, y: defaultY })
      const nextPosition = normalizeEdgeLabelPosition({
        t: basePosition.t + deltaT,
        offset: basePosition.offset + deltaOffset,
      })

      if (nextPosition && !areEdgeLabelPositionsEqual(nextPosition, normalizedStored)) {
        onChangeRef.current?.(edgeId, nextPosition)
      }
    },
    [canReposition, defaultX, defaultY, edgeId, endSession, normalizedStored],
  )

  const resolvedTypography = normalizeEdgeLabelTypography(labelTypography)
  const labelStyle = {
    fontFamily: getEdgeLabelFontFamily(labelTypography),
    fontSize: `${resolvedTypography.fontSize}px`,
    fontWeight: resolvedTypography.marks.includes('bold') ? 700 : 500,
    fontStyle: resolvedTypography.marks.includes('italic') ? 'italic' : 'normal',
    textDecoration: resolvedTypography.marks.includes('strike') ? 'line-through' : 'none',
  } as const

  const percentAlong = Math.round((activePosition?.t ?? 0.5) * 100)
  const offsetUnits = Math.round(activePosition?.offset ?? 0)
  const ariaLabel = canReposition
    ? `Rótulo da conexão ${label}. Posição ${percentAlong}% do trajeto, afastamento ${offsetUnits}. Arraste ou use as setas para mover. Home centraliza.`
    : `Rótulo da conexão ${label}`

  return (
    <EdgeLabelRenderer>
      <div
        className="nexora-edge-label-wrap nodrag nopan"
        data-selected={selected ? 'true' : 'false'}
        data-dragging={isDragging ? 'true' : 'false'}
        data-custom-position={rendered.isCustom ? 'true' : 'false'}
        style={{
          transform: `translate(-50%, -50%) translate(${rendered.x}px, ${rendered.y}px)`,
        }}
      >
        <div
          className="nexora-edge-label nodrag nopan"
          data-selected={selected ? 'true' : 'false'}
          data-dragging={isDragging ? 'true' : 'false'}
          data-custom-position={rendered.isCustom ? 'true' : 'false'}
          data-testid={`edge-label-${edgeId}`}
          role={canReposition ? 'button' : undefined}
          tabIndex={canReposition ? 0 : undefined}
          aria-label={canReposition ? ariaLabel : undefined}
          title={
            canReposition
              ? 'Arraste para mover o rótulo ou use as setas. Duplo clique centraliza.'
              : undefined
          }
          onPointerDown={handlePointerDown}
          onDoubleClick={handleDoubleClick}
          onKeyDown={handleKeyDown}
          onClick={canReposition ? (event) => event.stopPropagation() : undefined}
          style={labelStyle}
        >
          <span>{label}</span>
        </div>
        {canReposition && rendered.isCustom && !isDragging && (
          <button
            type="button"
            className="nexora-edge-label-reset nodrag nopan"
            data-testid={`edge-label-reset-${edgeId}`}
            aria-label="Centralizar rótulo"
            title="Centralizar rótulo"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={handleReset}
          >
            <RotateCcw size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
    </EdgeLabelRenderer>
  )
}
