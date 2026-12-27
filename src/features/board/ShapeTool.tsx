import './ShapeTool.css'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Circle, Square, Triangle } from 'lucide-react'
import type { ShapeKind } from '../../core/domain/canvas'

export type { ShapeKind }

export type ShapePoint = {
  x: number
  y: number
}

export type ShapeRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ShapeAnchor = {
  screen: ShapePoint
  flow: ShapePoint
}

export type ShapeToolProps = {
  screenToFlowPosition: (point: ShapePoint) => ShapePoint
  onCreate: (kind: ShapeKind, rect: ShapeRect) => void
  onCancel: () => void
  initialKind?: ShapeKind
  anchor?: ShapeAnchor | null
}

type DragSession = {
  pointerId: number
  startClient: ShapePoint
  currentClient: ShapePoint
  isDragging: boolean
  shiftKey: boolean
}

type ScreenBox = {
  left: number
  top: number
  width: number
  height: number
}

const DRAG_THRESHOLD_PX = 6
const MIN_SHAPE_SIZE = 32
const ANCHORED_PICKER_ESTIMATED_WIDTH = 420
const ANCHORED_PICKER_ESTIMATED_HEIGHT = 48
const ANCHORED_PICKER_MARGIN = 12

export const DEFAULT_SHAPE_SIZE: Record<ShapeKind, { width: number; height: number }> = {
  rectangle: { width: 180, height: 120 },
  circle: { width: 140, height: 140 },
  triangle: { width: 160, height: 140 },
}

export const SHAPE_OPTIONS: ReadonlyArray<{ id: ShapeKind; label: string }> = [
  { id: 'rectangle', label: 'Retângulo' },
  { id: 'circle', label: 'Círculo/elipse' },
  { id: 'triangle', label: 'Triângulo' },
]

function getShapeLabel(kind: ShapeKind): string {
  return SHAPE_OPTIONS.find((option) => option.id === kind)?.label ?? 'Retângulo'
}

function getShapeIcon(kind: ShapeKind) {
  switch (kind) {
    case 'circle':
      return Circle
    case 'triangle':
      return Triangle
    case 'rectangle':
    default:
      return Square
  }
}

function constrainEndPoint(
  start: ShapePoint,
  end: ShapePoint,
  constrainSquare: boolean,
): ShapePoint {
  if (!constrainSquare) {
    return end
  }
  const dx = end.x - start.x
  const dy = end.y - start.y
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  return {
    x: start.x + (dx < 0 ? -side : side),
    y: start.y + (dy < 0 ? -side : side),
  }
}

function buildFlowRectFromDrag(
  startFlow: ShapePoint,
  endFlow: ShapePoint,
  constrainSquare: boolean,
): ShapeRect {
  const adjustedEnd = constrainEndPoint(startFlow, endFlow, constrainSquare)
  const dx = adjustedEnd.x - startFlow.x
  const dy = adjustedEnd.y - startFlow.y

  const width = Math.max(MIN_SHAPE_SIZE, Math.abs(dx))
  const height = Math.max(MIN_SHAPE_SIZE, Math.abs(dy))

  const x = dx < 0 ? startFlow.x - width : startFlow.x
  const y = dy < 0 ? startFlow.y - height : startFlow.y

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  }
}

export function buildDefaultFlowRect(centerFlow: ShapePoint, kind: ShapeKind): ShapeRect {
  const size = DEFAULT_SHAPE_SIZE[kind]
  return {
    x: Math.round(centerFlow.x - size.width / 2),
    y: Math.round(centerFlow.y - size.height / 2),
    width: size.width,
    height: size.height,
  }
}

function buildScreenBox(
  startClient: ShapePoint,
  currentClient: ShapePoint,
  overlayRect: DOMRect,
  constrainSquare: boolean,
): ScreenBox {
  const adjustedEnd = constrainEndPoint(startClient, currentClient, constrainSquare)
  const left = Math.min(startClient.x, adjustedEnd.x) - overlayRect.left
  const top = Math.min(startClient.y, adjustedEnd.y) - overlayRect.top
  const width = Math.abs(adjustedEnd.x - startClient.x)
  const height = Math.abs(adjustedEnd.y - startClient.y)
  return { left, top, width, height }
}

export function ShapeTool({
  screenToFlowPosition,
  onCreate,
  onCancel,
  initialKind = 'rectangle',
  anchor = null,
}: ShapeToolProps) {
  const [kind, setKind] = useState<ShapeKind>(initialKind)
  const [dragSession, setDragSession] = useState<DragSession | null>(null)
  const [anchoredPickerPos, setAnchoredPickerPos] = useState<{ left: number; top: number } | null>(
    null,
  )
  const [anchorDotPos, setAnchorDotPos] = useState<{ left: number; top: number } | null>(null)

  const overlayRef = useRef<HTMLDivElement>(null)
  const pickerDockRef = useRef<HTMLDivElement>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const buttonRefs = useRef<Record<ShapeKind, HTMLButtonElement | null>>({
    rectangle: null,
    circle: null,
    triangle: null,
  })

  const isAnchored = anchor !== null

  const releaseCaptureIfNeeded = useCallback((pointerId: number) => {
    const overlay = overlayRef.current
    if (!overlay) {
      return
    }
    try {
      if (overlay.hasPointerCapture(pointerId)) {
        overlay.releasePointerCapture(pointerId)
      }
    } catch {
      // Ignora em ambientes sem suporte a pointer capture ou quando já foi liberado
    }
  }, [])

  const clearDragSession = useCallback(() => {
    const active = dragSessionRef.current
    dragSessionRef.current = null
    setDragSession(null)
    if (active) {
      releaseCaptureIfNeeded(active.pointerId)
    }
  }, [releaseCaptureIfNeeded])

  useLayoutEffect(() => {
    if (!anchor) {
      setAnchoredPickerPos(null)
      setAnchorDotPos(null)
      return
    }
    const overlayRect = overlayRef.current?.getBoundingClientRect()
    if (!overlayRect) {
      return
    }
    const pickerRect = pickerDockRef.current?.getBoundingClientRect()
    const pickerWidth = pickerRect?.width || ANCHORED_PICKER_ESTIMATED_WIDTH
    const pickerHeight = pickerRect?.height || ANCHORED_PICKER_ESTIMATED_HEIGHT
    const bottomReserve = overlayRect.width <= 700 ? 144 : 92

    const dotLeft = anchor.screen.x - overlayRect.left
    const dotTop = anchor.screen.y - overlayRect.top
    setAnchorDotPos({ left: dotLeft, top: dotTop })

    const maxLeft = Math.max(
      ANCHORED_PICKER_MARGIN,
      overlayRect.width - pickerWidth - ANCHORED_PICKER_MARGIN,
    )
    const maxTop = Math.max(
      ANCHORED_PICKER_MARGIN,
      overlayRect.height - pickerHeight - bottomReserve,
    )
    const left = Math.max(ANCHORED_PICKER_MARGIN, Math.min(dotLeft + 8, maxLeft))
    const top = Math.max(ANCHORED_PICKER_MARGIN, Math.min(dotTop + 8, maxTop))
    setAnchoredPickerPos({ left, top })
  }, [anchor])

  useEffect(() => {
    if (!isAnchored) {
      return
    }
    buttonRefs.current[kind]?.focus({ preventScroll: true })
    // Foca a opção ativa somente ao entrar no modo ancorado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAnchored])

  useEffect(() => {
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      clearDragSession()
      onCancel()
    }

    window.addEventListener('keydown', handleWindowKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true)
    }
  }, [clearDragSession, onCancel])

  useEffect(() => {
    return () => {
      const active = dragSessionRef.current
      if (active) {
        dragSessionRef.current = null
        releaseCaptureIfNeeded(active.pointerId)
      }
    }
  }, [releaseCaptureIfNeeded])

  const handleOverlayPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return
      }

      event.preventDefault()
      event.stopPropagation()

      const overlay = event.currentTarget
      try {
        overlay.setPointerCapture(event.pointerId)
      } catch {
        // Ignora em ambientes sem suporte a pointer capture
      }

      const startClient: ShapePoint = { x: event.clientX, y: event.clientY }
      const nextSession: DragSession = {
        pointerId: event.pointerId,
        startClient,
        currentClient: startClient,
        isDragging: false,
        shiftKey: event.shiftKey,
      }
      dragSessionRef.current = nextSession
      setDragSession(nextSession)
    },
    [],
  )

  const handleOverlayPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const active = dragSessionRef.current
      if (!active || active.pointerId !== event.pointerId) {
        return
      }

      const currentClient: ShapePoint = { x: event.clientX, y: event.clientY }
      const distance = Math.hypot(
        currentClient.x - active.startClient.x,
        currentClient.y - active.startClient.y,
      )
      const isDragging = active.isDragging || distance >= DRAG_THRESHOLD_PX

      const nextSession: DragSession = {
        ...active,
        currentClient,
        isDragging,
        shiftKey: event.shiftKey,
      }
      dragSessionRef.current = nextSession
      setDragSession(nextSession)
    },
    [],
  )

  const handleOverlayPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const active = dragSessionRef.current
      if (!active || active.pointerId !== event.pointerId) {
        return
      }

      event.preventDefault()
      event.stopPropagation()

      dragSessionRef.current = null
      setDragSession(null)
      releaseCaptureIfNeeded(event.pointerId)

      const endClient: ShapePoint = { x: event.clientX, y: event.clientY }
      const distance = Math.hypot(
        endClient.x - active.startClient.x,
        endClient.y - active.startClient.y,
      )
      const wasDrag = active.isDragging || distance >= DRAG_THRESHOLD_PX

      if (wasDrag) {
        const startFlow = screenToFlowPosition(active.startClient)
        const endFlow = screenToFlowPosition(endClient)
        const rect = buildFlowRectFromDrag(startFlow, endFlow, event.shiftKey)
        onCreate(kind, rect)
        return
      }

      if (isAnchored) {
        onCancel()
        return
      }

      const centerFlow = screenToFlowPosition(endClient)
      const rect = buildDefaultFlowRect(centerFlow, kind)
      onCreate(kind, rect)
    },
    [isAnchored, kind, onCancel, onCreate, releaseCaptureIfNeeded, screenToFlowPosition],
  )

  const handleOverlayPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const active = dragSessionRef.current
      if (!active || active.pointerId !== event.pointerId) {
        return
      }
      clearDragSession()
    },
    [clearDragSession],
  )

  const handleOverlayKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) {
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        if (anchor) {
          onCreate(kind, buildDefaultFlowRect(anchor.flow, kind))
          return
        }
        const overlayRect = overlayRef.current?.getBoundingClientRect()
        const centerClient: ShapePoint = overlayRect
          ? {
              x: overlayRect.left + overlayRect.width / 2,
              y: overlayRect.top + overlayRect.height / 2,
            }
          : { x: 0, y: 0 }
        const centerFlow = screenToFlowPosition(centerClient)
        onCreate(kind, buildDefaultFlowRect(centerFlow, kind))
      }
    },
    [anchor, kind, onCreate, screenToFlowPosition],
  )

  const handleOptionClick = useCallback(
    (selectedKind: ShapeKind) => {
      setKind(selectedKind)
      if (anchor) {
        onCreate(selectedKind, buildDefaultFlowRect(anchor.flow, selectedKind))
      }
    },
    [anchor, onCreate],
  )

  const handlePickerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const currentIndex = SHAPE_OPTIONS.findIndex((option) => option.id === kind)
      let nextIndex: number | null = null

      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (currentIndex + 1) % SHAPE_OPTIONS.length
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (currentIndex - 1 + SHAPE_OPTIONS.length) % SHAPE_OPTIONS.length
      } else if (event.key === 'Home') {
        nextIndex = 0
      } else if (event.key === 'End') {
        nextIndex = SHAPE_OPTIONS.length - 1
      }

      if (nextIndex === null) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      const nextKind = SHAPE_OPTIONS[nextIndex].id
      setKind(nextKind)
      buttonRefs.current[nextKind]?.focus()
    },
    [kind],
  )

  const overlayRect = overlayRef.current?.getBoundingClientRect() ?? null
  const previewBox =
    dragSession && dragSession.isDragging && overlayRect
      ? buildScreenBox(
          dragSession.startClient,
          dragSession.currentClient,
          overlayRect,
          dragSession.shiftKey,
        )
      : null

  const previewFlowRect =
    dragSession && dragSession.isDragging
      ? buildFlowRectFromDrag(
          screenToFlowPosition(dragSession.startClient),
          screenToFlowPosition(dragSession.currentClient),
          dragSession.shiftKey,
        )
      : null

  const activeLabel = getShapeLabel(kind)

  return (
    <div
      ref={overlayRef}
      className="nexora-shape-tool"
      data-testid="shape-tool-overlay"
      data-shape-kind={kind}
      data-shape-mode={isAnchored ? 'anchored' : 'free'}
      tabIndex={0}
      aria-label={
        isAnchored
          ? `Inserir forma no ponto escolhido: ${activeLabel}. Escolha Retângulo, Círculo/elipse ou Triângulo, arraste no quadro ou pressione Esc para cancelar.`
          : `Inserir forma: ${activeLabel}. Clique ou arraste no quadro, pressione Enter para inserir no centro ou Esc para cancelar.`
      }
      onPointerDown={handleOverlayPointerDown}
      onPointerMove={handleOverlayPointerMove}
      onPointerUp={handleOverlayPointerUp}
      onPointerCancel={handleOverlayPointerCancel}
      onKeyDown={handleOverlayKeyDown}
    >
      {anchorDotPos ? (
        <span
          aria-hidden="true"
          className="nexora-shape-anchor-dot"
          data-testid="shape-tool-anchor"
          style={{ left: `${anchorDotPos.left}px`, top: `${anchorDotPos.top}px` }}
        />
      ) : null}

      {previewBox && previewFlowRect ? (
        <div
          className="nexora-shape-preview"
          data-testid="shape-tool-preview"
          data-shape-kind={kind}
          aria-hidden="true"
          style={{
            left: `${previewBox.left}px`,
            top: `${previewBox.top}px`,
            width: `${previewBox.width}px`,
            height: `${previewBox.height}px`,
          }}
        >
          {kind === 'triangle' ? (
            <svg
              className="nexora-shape-preview-svg"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polygon
                points="50,2 98,98 2,98"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          ) : null}
          <span className="nexora-shape-preview-size">
            {previewFlowRect.width} × {previewFlowRect.height}
          </span>
        </div>
      ) : null}

      <div
        ref={pickerDockRef}
        className="nexora-shape-picker-dock"
        data-testid="shape-tool-picker"
        data-anchored={isAnchored ? 'true' : undefined}
        style={
          anchoredPickerPos
            ? { left: `${anchoredPickerPos.left}px`, top: `${anchoredPickerPos.top}px` }
            : undefined
        }
        onPointerDown={(event) => event.stopPropagation()}
        onPointerUp={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="nexora-shape-picker-group"
          role="radiogroup"
          aria-label="Tipo de forma"
          onKeyDown={handlePickerKeyDown}
        >
          {SHAPE_OPTIONS.map((option) => {
            const selected = kind === option.id
            const Icon = getShapeIcon(option.id)
            return (
              <button
                key={option.id}
                ref={(el) => {
                  buttonRefs.current[option.id] = el
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                data-testid={`shape-picker-${option.id}`}
                className="nexora-shape-picker-btn"
                onClick={() => handleOptionClick(option.id)}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>{option.label}</span>
              </button>
            )
          })}
        </div>

        <span className="nexora-shape-picker-divider" aria-hidden="true" />
        <span className="nexora-shape-picker-hint">
          {isAnchored ? 'Escolha a forma · Esc cancela' : 'Clique ou arraste · Esc cancela'}
        </span>
      </div>
    </div>
  )
}
