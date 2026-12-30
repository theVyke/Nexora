import './ReconnectHandles.css'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useReactFlow, useStore } from '@xyflow/react'
import type { EdgeAnchor, EdgeRecord, Position, ShapeKind } from '../../../core/domain/canvas'
import { fromGroupFlowId } from '../types'
import {
  createInternalAnchorFromPointer,
  createPerimeterAnchorFromPointer,
  PERIMETER_SNAP_THRESHOLD_PX,
  projectPointOntoContour,
} from './anchorGeometry'
import type { ShapeRect } from './shapeGeometry'

export type ReconnectEnd = 'source' | 'target'

export type ReconnectHandlesProps = {
  record: EdgeRecord
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  onReconnect: (
    edgeId: string,
    end: ReconnectEnd,
    nodeId: string,
    handle: string,
    anchor?: EdgeAnchor,
  ) => void
}

type HoveredHandle = {
  nodeId: string
  handle: string
  anchor: Position
  customAnchor?: EdgeAnchor
  element: HTMLElement | null
}

type DragPreview = {
  end: ReconnectEnd
  pointerFlow: Position
  snappedAnchor: Position | null
}

type DragSession = {
  end: ReconnectEnd
  pointerId: number | undefined
  targetElement: Element | null
  flowRoot: HTMLElement | null
  validNodeIds: Set<string>
  markedHandles: HTMLElement[]
  activeHandle: HTMLElement | null
  cleanup: () => void
}

const SNAP_RADIUS_PX = 22
const HIT_BOX_SCREEN_PX = 22
const GRIP_BOX_SCREEN_PX = 10

function isValidNodeForEnd(
  candidateNodeId: string,
  _candidateNodeType: string | undefined,
  fixedNodeId: string,
  edgeId: string,
  edges: Array<{ id: string; source: string; target: string }>,
): boolean {
  if (!candidateNodeId) {
    return false
  }
  const normalizedCandidate = fromGroupFlowId(candidateNodeId) ?? candidateNodeId
  const normalizedFixed = fromGroupFlowId(fixedNodeId) ?? fixedNodeId
  if (normalizedCandidate === normalizedFixed) {
    return false
  }
  for (const edge of edges) {
    if (edge.id === edgeId) {
      continue
    }
    const edgeSource = fromGroupFlowId(edge.source) ?? edge.source
    const edgeTarget = fromGroupFlowId(edge.target) ?? edge.target
    const matchesPair =
      (edgeSource === normalizedFixed && edgeTarget === normalizedCandidate) ||
      (edgeSource === normalizedCandidate && edgeTarget === normalizedFixed)
    if (matchesPair) {
      return false
    }
  }
  return true
}

function readHandleInfo(
  handleEl: HTMLElement,
): { nodeId: string; handle: string } | null {
  const nodeWrapper = handleEl.closest<HTMLElement>('.react-flow__node')
  const rawNodeId =
    handleEl.getAttribute('data-nodeid') ?? nodeWrapper?.getAttribute('data-id') ?? ''
  const handle = handleEl.getAttribute('data-handleid') ?? ''
  if (!rawNodeId || !handle) {
    return null
  }
  return { nodeId: rawNodeId, handle }
}

export function ReconnectHandles({
  record,
  sourceX,
  sourceY,
  targetX,
  targetY,
  onReconnect,
}: ReconnectHandlesProps) {
  const reactFlow = useReactFlow()
  const zoom = useStore((state) => state.transform[2]) || 1
  const rootRef = useRef<SVGGElement>(null)
  const sessionRef = useRef<DragSession | null>(null)
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null)

  const recordRef = useRef(record)
  recordRef.current = record
  const onReconnectRef = useRef(onReconnect)
  onReconnectRef.current = onReconnect

  const clearSessionDom = useCallback((session: DragSession) => {
    for (const handleEl of session.markedHandles) {
      handleEl.removeAttribute('data-reconnect-target')
    }
    session.activeHandle?.removeAttribute('data-reconnect-target')
    session.flowRoot?.removeAttribute('data-nexora-reconnecting')
    if (
      typeof session.pointerId === 'number' &&
      session.targetElement &&
      'releasePointerCapture' in session.targetElement
    ) {
      try {
        if (session.targetElement.hasPointerCapture(session.pointerId)) {
          session.targetElement.releasePointerCapture(session.pointerId)
        }
      } catch {
        // Ignora caso o ponteiro já tenha sido liberado ou o ambiente não suporte pointer capture
      }
    }
  }, [])

  const cancelDrag = useCallback(() => {
    const session = sessionRef.current
    if (!session) {
      return
    }
    sessionRef.current = null
    session.cleanup()
    clearSessionDom(session)
    setDragPreview(null)
  }, [clearSessionDom])

  useEffect(() => {
    return () => {
      cancelDrag()
    }
  }, [cancelDrag, record.id])

  const findValidHandleAt = useCallback(
    (clientX: number, clientY: number, session: DragSession, altKey = false): HoveredHandle | null => {
      // 1. Prioriza handle real diretamente sob o ponteiro (exceto quando Alt força âncora interna)
      if (!altKey && typeof document.elementsFromPoint === 'function') {
        try {
          const stack = document.elementsFromPoint(clientX, clientY)
          for (const el of stack) {
            if (!(el instanceof HTMLElement)) {
              continue
            }
            const handleEl = el.classList.contains('react-flow__handle')
              ? el
              : el.closest<HTMLElement>('.react-flow__handle')
            if (!handleEl) {
              continue
            }
            const info = readHandleInfo(handleEl)
            if (!info) {
              continue
            }
            if (!session.validNodeIds.has(info.nodeId)) {
              // Se o ponteiro mira diretamente a alça de um cartão inválido, não atravessa para um grupo atrás.
              if (fromGroupFlowId(info.nodeId) === null) {
                return null
              }
              continue
            }
            const rect = handleEl.getBoundingClientRect()
            const centerX = rect.width > 0 ? rect.left + rect.width / 2 : clientX
            const centerY = rect.height > 0 ? rect.top + rect.height / 2 : clientY
            return {
              nodeId: info.nodeId,
              handle: info.handle,
              anchor: reactFlow.screenToFlowPosition({ x: centerX, y: centerY }),
              element: handleEl,
            }
          }
        } catch {
          // Segue para busca por proximidade
        }
      }

      // 2. Busca handle válido mais próximo dentro do raio ergonômico na tela (se não for Alt)
      if (!altKey) {
        let best: HoveredHandle | null = null
        let bestDistance = Infinity

        for (const handleEl of session.markedHandles) {
          const info = readHandleInfo(handleEl)
          if (!info || !session.validNodeIds.has(info.nodeId)) {
            continue
          }
          const rect = handleEl.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) {
            continue
          }
          const centerX = rect.left + rect.width / 2
          const centerY = rect.top + rect.height / 2
          const distance = Math.hypot(clientX - centerX, clientY - centerY)
          const withinBox =
            clientX >= rect.left - 4 &&
            clientX <= rect.right + 4 &&
            clientY >= rect.top - 4 &&
            clientY <= rect.bottom + 4

          if ((withinBox || distance <= SNAP_RADIUS_PX) && distance < bestDistance) {
            bestDistance = distance
            best = {
              nodeId: info.nodeId,
              handle: info.handle,
              anchor: reactFlow.screenToFlowPosition({ x: centerX, y: centerY }),
              element: handleEl,
            }
          }
        }

        if (best) {
          return best
        }
      }

      // 3. Âncora livre no perímetro ou interna sobre qualquer cartão válido (cartões têm prioridade sobre grupos atrás)
      const pointerFlow = reactFlow.screenToFlowPosition({ x: clientX, y: clientY })
      const allNodes = reactFlow.getNodes()
      const currentZoom = zoom > 0 ? zoom : 1
      const snapPx = PERIMETER_SNAP_THRESHOLD_PX / currentZoom
      const internalThresholdPx = (PERIMETER_SNAP_THRESHOLD_PX + 10) / currentZoom
      const orderedNodes = [
        ...allNodes.filter((n) => n.type !== 'group').reverse(),
        ...allNodes.filter((n) => n.type === 'group').reverse(),
      ]

      for (const node of orderedNodes) {
        if (!node) {
          continue
        }
        const width = node.measured?.width ?? node.width ?? (node.data as { record?: { width?: number } })?.record?.width ?? 0
        const height = node.measured?.height ?? node.height ?? (node.data as { record?: { height?: number } })?.record?.height ?? 0
        if (width <= 0 || height <= 0) {
          continue
        }
        const rect: ShapeRect = {
          x: node.position.x,
          y: node.position.y,
          width,
          height,
        }
        const strictlyInside =
          pointerFlow.x >= rect.x &&
          pointerFlow.x <= rect.x + rect.width &&
          pointerFlow.y >= rect.y &&
          pointerFlow.y <= rect.y + rect.height
        if (!session.validNodeIds.has(node.id)) {
          // Não atravessa um cartão inválido para acertar um grupo válido atrás dele.
          if (node.type !== 'group' && strictlyInside) {
            return null
          }
          continue
        }
        const pad = 10 / currentZoom
        const insideExpanded =
          pointerFlow.x >= rect.x - pad &&
          pointerFlow.x <= rect.x + rect.width + pad &&
          pointerFlow.y >= rect.y - pad &&
          pointerFlow.y <= rect.y + rect.height + pad
        if (!insideExpanded) {
          continue
        }

        const rawKind =
          node.type === 'shape'
            ? (node.data as { record?: { data?: { kind?: unknown } } })?.record?.data?.kind
            : 'rectangle'
        const kind: ShapeKind = rawKind === 'circle' || rawKind === 'triangle' ? rawKind : 'rectangle'

        const projected = projectPointOntoContour(kind, rect, pointerFlow)
        if (altKey || (strictlyInside && projected.distance > internalThresholdPx)) {
          const internal = createInternalAnchorFromPointer(rect, pointerFlow)
          return {
            nodeId: node.id,
            handle: internal.side,
            anchor: internal.point,
            customAnchor: internal.anchor,
            element: null,
          }
        }

        const perimeter = createPerimeterAnchorFromPointer(kind, rect, pointerFlow, snapPx)
        return {
          nodeId: node.id,
          handle: perimeter.side,
          anchor: perimeter.point,
          customAnchor: perimeter.anchor,
          element: null,
        }
      }

      return null
    },
    [reactFlow, zoom],
  )

  const updateActiveHandleHighlight = useCallback(
    (session: DragSession, nextHandleEl: HTMLElement | null) => {
      if (session.activeHandle === nextHandleEl) {
        return
      }
      if (session.activeHandle) {
        if (session.markedHandles.includes(session.activeHandle)) {
          session.activeHandle.setAttribute('data-reconnect-target', 'available')
        } else {
          session.activeHandle.removeAttribute('data-reconnect-target')
        }
      }
      session.activeHandle = nextHandleEl
      if (nextHandleEl) {
        nextHandleEl.setAttribute('data-reconnect-target', 'active')
      }
    },
    [],
  )

  const handleGripPointerDown = useCallback(
    (end: ReconnectEnd, event: React.PointerEvent<SVGGElement>) => {
      if (event.button !== 0) {
        return
      }
      event.preventDefault()
      event.stopPropagation()

      cancelDrag()

      const currentRecord = recordRef.current
      const fixedNodeId = end === 'source' ? currentRecord.target : currentRecord.source
      const allNodes = reactFlow.getNodes()
      const allEdges = reactFlow.getEdges()

      const validNodeIds = new Set<string>()
      for (const node of allNodes) {
        if (
          isValidNodeForEnd(node.id, node.type, fixedNodeId, currentRecord.id, allEdges)
        ) {
          validNodeIds.add(node.id)
        }
      }

      const flowRoot = rootRef.current?.closest<HTMLElement>('.react-flow') ?? null
      const searchRoot: ParentNode = flowRoot ?? document
      const handleElements = Array.from(
        searchRoot.querySelectorAll<HTMLElement>('.react-flow__handle'),
      )

      const markedHandles: HTMLElement[] = []
      for (const handleEl of handleElements) {
        const info = readHandleInfo(handleEl)
        if (!info || !validNodeIds.has(info.nodeId)) {
          continue
        }
        handleEl.setAttribute('data-reconnect-target', 'available')
        markedHandles.push(handleEl)
      }

      flowRoot?.setAttribute('data-nexora-reconnecting', 'true')

      const targetElement = event.currentTarget
      const pointerId = typeof event.pointerId === 'number' ? event.pointerId : undefined
      if (pointerId !== undefined) {
        try {
          targetElement.setPointerCapture(pointerId)
        } catch {
          // Ignora em ambientes sem suporte a pointer capture
        }
      }

      const matchesPointer = (session: DragSession, pointerEvent: PointerEvent): boolean =>
        session.pointerId === undefined ||
        typeof pointerEvent.pointerId !== 'number' ||
        pointerEvent.pointerId === session.pointerId

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || !matchesPointer(session, moveEvent)) {
          return
        }
        const pointerFlow = reactFlow.screenToFlowPosition({
          x: moveEvent.clientX,
          y: moveEvent.clientY,
        })
        const hovered = findValidHandleAt(
          moveEvent.clientX,
          moveEvent.clientY,
          session,
          moveEvent.altKey,
        )
        updateActiveHandleHighlight(session, hovered?.element ?? null)
        setDragPreview({
          end: session.end,
          pointerFlow,
          snappedAnchor: hovered?.anchor ?? null,
        })
      }

      const handlePointerUp = (upEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || !matchesPointer(session, upEvent)) {
          return
        }
        const droppedTarget = findValidHandleAt(
          upEvent.clientX,
          upEvent.clientY,
          session,
          upEvent.altKey,
        )
        const activeRecord = recordRef.current
        const currentNodeId =
          session.end === 'source' ? activeRecord.source : activeRecord.target
        const currentHandle =
          session.end === 'source' ? activeRecord.sourceHandle : activeRecord.targetHandle
        const currentAnchor =
          session.end === 'source' ? activeRecord.sourceAnchor : activeRecord.targetAnchor

        sessionRef.current = null
        session.cleanup()
        clearSessionDom(session)
        setDragPreview(null)

        if (!droppedTarget) {
          return
        }
        const sameCustomAnchor =
          JSON.stringify(currentAnchor ?? null) === JSON.stringify(droppedTarget.customAnchor ?? null)
        if (
          droppedTarget.nodeId === currentNodeId &&
          currentHandle !== undefined &&
          droppedTarget.handle === currentHandle &&
          sameCustomAnchor
        ) {
          return
        }
        onReconnectRef.current(
          activeRecord.id,
          session.end,
          fromGroupFlowId(droppedTarget.nodeId) ?? droppedTarget.nodeId,
          droppedTarget.handle,
          droppedTarget.customAnchor,
        )
      }

      const handlePointerCancel = (cancelEvent: PointerEvent) => {
        const session = sessionRef.current
        if (!session || !matchesPointer(session, cancelEvent)) {
          return
        }
        cancelDrag()
      }

      const handleKeyDownCapture = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== 'Escape') {
          return
        }
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        keyEvent.stopImmediatePropagation()
        cancelDrag()
      }

      const handleWindowBlur = () => {
        cancelDrag()
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', handlePointerMove)
        window.removeEventListener('pointerup', handlePointerUp)
        window.removeEventListener('pointercancel', handlePointerCancel)
        window.removeEventListener('keydown', handleKeyDownCapture, true)
        window.removeEventListener('blur', handleWindowBlur)
      }

      window.addEventListener('pointermove', handlePointerMove)
      window.addEventListener('pointerup', handlePointerUp)
      window.addEventListener('pointercancel', handlePointerCancel)
      window.addEventListener('keydown', handleKeyDownCapture, true)
      window.addEventListener('blur', handleWindowBlur)

      sessionRef.current = {
        end,
        pointerId,
        targetElement,
        flowRoot,
        validNodeIds,
        markedHandles,
        activeHandle: null,
        cleanup,
      }

      const initialFlow =
        end === 'source' ? { x: sourceX, y: sourceY } : { x: targetX, y: targetY }
      setDragPreview({
        end,
        pointerFlow: initialFlow,
        snappedAnchor: null,
      })
    },
    [
      cancelDrag,
      clearSessionDom,
      findValidHandleAt,
      reactFlow,
      sourceX,
      sourceY,
      targetX,
      targetY,
      updateActiveHandleHighlight,
    ],
  )

  const stopBubble = useCallback((event: React.MouseEvent<SVGGElement>) => {
    event.stopPropagation()
  }, [])

  // Mantém alças e traço ergonomicamente proporcionais em qualquer nível de zoom
  const invZoom = 1 / zoom
  const hitSize = HIT_BOX_SCREEN_PX * invZoom
  const boxSize = GRIP_BOX_SCREEN_PX * invZoom
  const boxRadius = 2 * invZoom
  const boxStroke = 1.75 * invZoom
  const haloStroke = 4.25 * invZoom
  const previewStroke = 1.75 * invZoom
  const previewDash = `${6 * invZoom} ${4 * invZoom}`

  const fixedPoint =
    dragPreview?.end === 'source'
      ? { x: targetX, y: targetY }
      : { x: sourceX, y: sourceY }
  const previewEndPoint = dragPreview
    ? (dragPreview.snappedAnchor ?? dragPreview.pointerFlow)
    : null

  const grips: Array<{
    end: ReconnectEnd
    x: number
    y: number
    label: string
    testId: string
  }> = [
    {
      end: 'source',
      x: sourceX,
      y: sourceY,
      label: 'Reconectar origem da conexão',
      testId: `reconnect-source-${record.id}`,
    },
    {
      end: 'target',
      x: targetX,
      y: targetY,
      label: 'Reconectar destino da conexão',
      testId: `reconnect-target-${record.id}`,
    },
  ]

  return (
    <g ref={rootRef} className="nexora-reconnect-layer nodrag nopan">
      {dragPreview && previewEndPoint && (
        <g className="nexora-reconnect-preview" aria-hidden="true">
          <line
            data-testid={`reconnect-preview-${record.id}`}
            data-valid={dragPreview.snappedAnchor ? 'true' : 'false'}
            className="nexora-reconnect-preview-line"
            x1={fixedPoint.x}
            y1={fixedPoint.y}
            x2={previewEndPoint.x}
            y2={previewEndPoint.y}
            strokeWidth={previewStroke}
            strokeDasharray={previewDash}
          />
          <rect
            className="nexora-reconnect-preview-tip"
            data-snapped={dragPreview.snappedAnchor ? 'true' : 'false'}
            x={previewEndPoint.x - boxSize / 2}
            y={previewEndPoint.y - boxSize / 2}
            width={boxSize}
            height={boxSize}
            rx={boxRadius}
            ry={boxRadius}
            strokeWidth={boxStroke}
          />
        </g>
      )}

      {grips.map((grip) => {
        const isDragging = dragPreview?.end === grip.end
        return (
          <g
            key={grip.end}
            className="nexora-reconnect-grip nodrag nopan"
            data-testid={grip.testId}
            data-end={grip.end}
            data-dragging={isDragging ? 'true' : 'false'}
            role="button"
            aria-label={grip.label}
            onPointerDown={(event) => handleGripPointerDown(grip.end, event)}
            onMouseDown={stopBubble}
            onClick={stopBubble}
          >
            <rect
              className="nexora-reconnect-grip-hit nodrag nopan"
              x={grip.x - hitSize / 2}
              y={grip.y - hitSize / 2}
              width={hitSize}
              height={hitSize}
            />
            <rect
              className="nexora-reconnect-grip-halo"
              x={grip.x - boxSize / 2}
              y={grip.y - boxSize / 2}
              width={boxSize}
              height={boxSize}
              rx={boxRadius}
              ry={boxRadius}
              strokeWidth={haloStroke}
            />
            <rect
              className="nexora-reconnect-grip-box"
              x={grip.x - boxSize / 2}
              y={grip.y - boxSize / 2}
              width={boxSize}
              height={boxSize}
              rx={boxRadius}
              ry={boxRadius}
              strokeWidth={boxStroke}
            />
          </g>
        )
      })}
    </g>
  )
}
