import { useCallback, useMemo } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position as FlowPosition,
  getBezierPath,
  getStraightPath,
  useStore,
  type EdgeProps,
  type ReactFlowState,
} from '@xyflow/react'
import type {
  EdgeAnchor,
  EdgeLabelTypography,
  EdgeLayer,
  EdgeRecord,
  EdgeStrokeFinish,
  ShapeKind,
} from '../../../core/domain/canvas'
import type { BoardEdge as BoardEdgeType, BoardEdgeData } from '../types'

import {
  normalizeEdgeAvoidObstacles,
  normalizeEdgeLayer,
  resolveAnchorGeometry,
  serializeAnchorKey,
} from './anchorGeometry'
import { EdgeLabelOverlay } from './EdgeLabelOverlay'
import {
  DEFAULT_EDGE_COLOR,
  getEdgeInteractionWidth,
  getEdgeMarkerSize,
  getEdgeStrokeDasharray,
  getEdgeStrokeLinecap,
  hasEndArrow,
  hasStartArrow,
  normalizeEdgeDirection,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
  normalizeEdgeStrokePattern,
  normalizeEdgeStrokeWidth,
  resolveEdgeRenderPath,
  type EdgeDirection,
  type EdgeStrokePattern,
} from './edgeStyle'
import { sampleSvgPath, type EdgeLabelPosition } from './labelGeometry'
import { ReconnectHandles } from './ReconnectHandles'
import { ManualOrthogonal } from './ManualOrthogonal'
import { ManualBezier, type BezierControls } from './ManualBezier'
import { resolveSideHandle, type ShapeRect } from './shapeGeometry'

const ACCENT_COLOR = '#EF4E03'

type ExtendedEdgeRecord = Omit<EdgeRecord, 'direction'> & {
  direction: EdgeDirection
  strokeWidth?: number
  strokePattern?: EdgeStrokePattern
  strokeOpacity?: number
  strokeFinish?: EdgeStrokeFinish
  sourceAnchor?: EdgeAnchor
  targetAnchor?: EdgeAnchor
  avoidObstacles?: boolean
  layer?: EdgeLayer
  labelTypography?: EdgeLabelTypography
  labelPosition?: EdgeLabelPosition
  bezierControls?: BezierControls
}

type ExtendedBoardEdgeData = BoardEdgeData & {
  onLabelPositionChange?: (id: string, position: EdgeLabelPosition | undefined) => void
  onBezierChange?: (id: string, controls: BezierControls | undefined) => void
}

type NodeGeometryInfo = {
  kind: ShapeKind
  rect: ShapeRect
}

function readNodeGeometry(state: ReactFlowState, nodeId: string): NodeGeometryInfo | null {
  const internalNode = state.nodeLookup.get(nodeId)
  if (!internalNode) {
    return null
  }
  const data = internalNode.data as { record?: { width?: unknown; height?: unknown; data?: { kind?: unknown } } } | undefined
  const record = data?.record
  const rawKind = internalNode.type === 'shape' ? record?.data?.kind : 'rectangle'
  const kind: ShapeKind = rawKind === 'circle' || rawKind === 'triangle' ? rawKind : 'rectangle'
  const position = internalNode.internals?.positionAbsolute ?? internalNode.position
  const width =
    (typeof internalNode.width === 'number' && internalNode.width > 0
      ? internalNode.width
      : undefined) ??
    (typeof internalNode.measured?.width === 'number' && internalNode.measured.width > 0
      ? internalNode.measured.width
      : undefined) ??
    (typeof record?.width === 'number' && record.width > 0 ? record.width : undefined)
  const height =
    (typeof internalNode.height === 'number' && internalNode.height > 0
      ? internalNode.height
      : undefined) ??
    (typeof internalNode.measured?.height === 'number' && internalNode.measured.height > 0
      ? internalNode.measured.height
      : undefined) ??
    (typeof record?.height === 'number' && record.height > 0 ? record.height : undefined)
  if (!width || !height) {
    return null
  }
  return { kind, rect: { x: position.x, y: position.y, width, height } }
}

function parseAnchorKey(key: string): {
  sourceX: number
  sourceY: number
  sourceSide: 'top' | 'right' | 'bottom' | 'left'
  sourceInternal: boolean
  targetX: number
  targetY: number
  targetSide: 'top' | 'right' | 'bottom' | 'left'
  targetInternal: boolean
} | null {
  if (!key) return null
  const parts = key.split(',')
  if (parts.length !== 8) return null
  const sx = Number(parts[0])
  const sy = Number(parts[1])
  const tx = Number(parts[4])
  const ty = Number(parts[5])
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
    return null
  }
  return {
    sourceX: sx,
    sourceY: sy,
    sourceSide: resolveSideHandle(parts[2], FlowPosition.Right),
    sourceInternal: parts[3] === '1',
    targetX: tx,
    targetY: ty,
    targetSide: resolveSideHandle(parts[6], FlowPosition.Left),
    targetInternal: parts[7] === '1',
  }
}

function sideToPosition(side: 'top' | 'right' | 'bottom' | 'left', fallback: EdgeProps<BoardEdgeType>['sourcePosition']) {
  switch (side) {
    case 'top': return 'top' as typeof fallback
    case 'right': return 'right' as typeof fallback
    case 'bottom': return 'bottom' as typeof fallback
    case 'left': return 'left' as typeof fallback
    default: return fallback
  }
}

export function BoardEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  sourceHandleId,
  targetHandleId,
  selected,
  data,
}: EdgeProps<BoardEdgeType>) {
  const edgeData = data as ExtendedBoardEdgeData | undefined
  const record = edgeData?.record as ExtendedEdgeRecord | undefined
  const isSelected = Boolean(selected)
  const pathKind = record?.path ?? 'rounded'
  const direction = normalizeEdgeDirection(record?.direction)
  const strokeWidth = normalizeEdgeStrokeWidth(record?.strokeWidth)
  const strokePattern = normalizeEdgeStrokePattern(record?.strokePattern)
  const strokeOpacity = normalizeEdgeStrokeOpacity(record?.strokeOpacity)
  const strokeFinish = normalizeEdgeStrokeFinish(record?.strokeFinish)
  const avoidObstacles = normalizeEdgeAvoidObstacles(record?.avoidObstacles)
  const edgeLayer = normalizeEdgeLayer(record?.layer)
  const strokeDasharray = getEdgeStrokeDasharray(strokePattern, strokeWidth)
  const strokeLinecap = getEdgeStrokeLinecap(strokePattern)
  const markerSize = getEdgeMarkerSize(strokeWidth)
  const interactionWidth = getEdgeInteractionWidth(strokeWidth, isSelected)
  const baseColor = record?.color ?? DEFAULT_EDGE_COLOR
  const label = record?.label ?? ''
  const strokeColor = isSelected ? ACCENT_COLOR : baseColor

  const isOrthogonal = pathKind === 'orthogonal' || pathKind === 'rounded'
  const obstacles = useMemo(() => {
    if (!isOrthogonal || !avoidObstacles || record?.manualRoute) return []
    return edgeData?.obstacles?.filter(node => node.id !== source && node.id !== target) ?? []
  }, [isOrthogonal, avoidObstacles, record?.manualRoute, edgeData?.obstacles, source, target])

  const sourceSideFallback = resolveSideHandle(sourceHandleId ?? record?.sourceHandle, sourcePosition)
  const targetSideFallback = resolveSideHandle(targetHandleId ?? record?.targetHandle, targetPosition)
  const sourceAnchor = record?.sourceAnchor
  const targetAnchor = record?.targetAnchor

  const resolvedAnchorKey = useStore(
    useCallback(
      (state: ReactFlowState): string => {
        const srcGeo = readNodeGeometry(state, source)
        const tgtGeo = readNodeGeometry(state, target)
        if (!srcGeo || !tgtGeo) {
          return ''
        }
        const resolvedSource = resolveAnchorGeometry({
          kind: srcGeo.kind,
          rect: srcGeo.rect,
          handleId: sourceHandleId ?? record?.sourceHandle,
          anchor: sourceAnchor,
          fallbackSide: sourceSideFallback,
          otherRect: tgtGeo.rect,
          isSource: true,
        })
        const resolvedTarget = resolveAnchorGeometry({
          kind: tgtGeo.kind,
          rect: tgtGeo.rect,
          handleId: targetHandleId ?? record?.targetHandle,
          anchor: targetAnchor,
          fallbackSide: targetSideFallback,
          otherRect: srcGeo.rect,
          isSource: false,
        })
        return serializeAnchorKey(resolvedSource, resolvedTarget)
      },
      [
        source,
        target,
        sourceHandleId,
        targetHandleId,
        record?.sourceHandle,
        record?.targetHandle,
        sourceAnchor,
        targetAnchor,
        sourceSideFallback,
        targetSideFallback,
      ],
    ),
  )

  const parsedAnchors = parseAnchorKey(resolvedAnchorKey)
  const resolvedSourceX = parsedAnchors ? parsedAnchors.sourceX : sourceX
  const resolvedSourceY = parsedAnchors ? parsedAnchors.sourceY : sourceY
  const resolvedTargetX = parsedAnchors ? parsedAnchors.targetX : targetX
  const resolvedTargetY = parsedAnchors ? parsedAnchors.targetY : targetY
  const resolvedSourcePosition = parsedAnchors ? sideToPosition(parsedAnchors.sourceSide, sourcePosition) : sourcePosition
  const resolvedTargetPosition = parsedAnchors ? sideToPosition(parsedAnchors.targetSide, targetPosition) : targetPosition

  let edgePath = ''
  let labelX = (resolvedSourceX + resolvedTargetX) / 2
  let labelY = (resolvedSourceY + resolvedTargetY) / 2

  switch (pathKind) {
    case 'orthogonal':
      break
    case 'straight': {
      const [path, lx, ly] = getStraightPath({
        sourceX: resolvedSourceX,
        sourceY: resolvedSourceY,
        targetX: resolvedTargetX,
        targetY: resolvedTargetY,
      })
      edgePath = path
      labelX = lx
      labelY = ly
      break
    }
    case 'bezier': {
      const [path, lx, ly] = getBezierPath({
        sourceX: resolvedSourceX,
        sourceY: resolvedSourceY,
        sourcePosition: resolvedSourcePosition,
        targetX: resolvedTargetX,
        targetY: resolvedTargetY,
        targetPosition: resolvedTargetPosition,
      })
      edgePath = path
      labelX = lx
      labelY = ly
      break
    }
    case 'rounded':
      break
  }

  const markerId = `nexora-arrow-${id}`
  const overlayMarkerId = `nexora-arrow-overlay-${id}`
  const showStartArrow = hasStartArrow(direction)
  const showEndArrow = hasEndArrow(direction)
  const renderAbove = edgeLayer === 'above'

  const render = (renderedPath: string, defaultLabelX: number, defaultLabelY: number) => {
    const needSamples = label.trim().length > 0 || strokeFinish === 'hand-drawn'
    const polyline = needSamples ? sampleSvgPath(renderedPath) : []
    const displayPath = resolveEdgeRenderPath(id, renderedPath, polyline, strokeFinish, strokeWidth)

    const strokeStyle = {
      stroke: strokeColor,
      strokeOpacity,
      strokeWidth,
      ...(strokeDasharray ? { strokeDasharray } : {}),
      strokeLinecap,
      transition: 'stroke 140ms ease-out, stroke-width 140ms ease-out, stroke-opacity 140ms ease-out',
    }

    return (
      <>
        {!renderAbove && direction !== 'none' && (
          <defs>
            <marker
              id={markerId}
              markerUnits="userSpaceOnUse"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth={markerSize}
              markerHeight={markerSize}
              orient="auto-start-reverse"
            >
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={strokeColor} fillOpacity={strokeOpacity} />
            </marker>
          </defs>
        )}
        {!renderAbove && isSelected && (
          <path
            d={displayPath}
            className="nexora-edge-selection-halo"
            fill="none"
            stroke="rgb(239 78 3 / 22%)"
            strokeWidth={strokeWidth + 4}
            strokeDasharray={strokeDasharray}
            strokeLinecap={strokeLinecap}
            pointerEvents="none"
            aria-hidden="true"
          />
        )}
        <BaseEdge
          id={id}
          path={displayPath}
          interactionWidth={interactionWidth}
          {...(!renderAbove && showStartArrow ? { markerStart: `url(#${markerId})` } : {})}
          {...(!renderAbove && showEndArrow ? { markerEnd: `url(#${markerId})` } : {})}
          style={renderAbove ? { stroke: 'transparent', strokeWidth, fill: 'none' } : strokeStyle}
        />
        {renderAbove && (
          <EdgeLabelRenderer>
            <svg
              width="1"
              height="1"
              className="nexora-edge-overlay nexora-edge-overlay-above"
              data-edge-layer="above"
              data-edge-id={id}
              aria-hidden="true"
              style={{ pointerEvents: 'none', overflow: 'visible' }}
            >
              {direction !== 'none' && (
                <defs>
                  <marker
                    id={overlayMarkerId}
                    markerUnits="userSpaceOnUse"
                    viewBox="0 0 10 10"
                    refX="8.5"
                    refY="5"
                    markerWidth={markerSize}
                    markerHeight={markerSize}
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={strokeColor} fillOpacity={strokeOpacity} />
                  </marker>
                </defs>
              )}
              {isSelected && (
                <path
                  d={displayPath}
                  className="nexora-edge-selection-halo"
                  fill="none"
                  stroke="rgb(239 78 3 / 22%)"
                  strokeWidth={strokeWidth + 4}
                  strokeDasharray={strokeDasharray}
                  strokeLinecap={strokeLinecap}
                />
              )}
              <path
                d={displayPath}
                className="nexora-edge-above-path"
                fill="none"
                {...(showStartArrow ? { markerStart: `url(#${overlayMarkerId})` } : {})}
                {...(showEndArrow ? { markerEnd: `url(#${overlayMarkerId})` } : {})}
                style={strokeStyle}
              />
            </svg>
          </EdgeLabelRenderer>
        )}
        {isSelected && edgeData && data?.record && (
          <EdgeLabelRenderer>
            <svg width="1" height="1" className="nexora-edge-overlay">
              <ReconnectHandles
                record={data.record}
                sourceX={resolvedSourceX}
                sourceY={resolvedSourceY}
                targetX={resolvedTargetX}
                targetY={resolvedTargetY}
                onReconnect={edgeData.onReconnect}
              />
            </svg>
          </EdgeLabelRenderer>
        )}
        {label.trim().length > 0 && (
          <EdgeLabelOverlay
            edgeId={id}
            label={label}
            labelTypography={record?.labelTypography}
            selected={isSelected}
            polyline={polyline}
            defaultX={defaultLabelX}
            defaultY={defaultLabelY}
            labelPosition={record?.labelPosition}
            onLabelPositionChange={edgeData?.onLabelPositionChange}
          />
        )}
      </>
    )
  }

  if (isOrthogonal && edgeData && record) {
    return (
      <ManualOrthogonal
        rounded={pathKind === 'rounded'}
        hasLabel={label.trim().length > 0}
        obstacles={obstacles}
        id={id}
        sourceX={resolvedSourceX}
        sourceY={resolvedSourceY}
        targetX={resolvedTargetX}
        targetY={resolvedTargetY}
        sourcePosition={resolvedSourcePosition}
        targetPosition={resolvedTargetPosition}
        selected={isSelected}
        {...(record.manualRoute ? { route: record.manualRoute } : {})}
        renderGrips={(grips) => (
          <EdgeLabelRenderer>
            <svg width="1" height="1" className="nexora-edge-overlay">
              {grips}
            </svg>
          </EdgeLabelRenderer>
        )}
        onCommit={(route) => edgeData.onRoute(id, route)}
        render={render}
      />
    )
  }
  if (pathKind === 'bezier') {
    return (
      <ManualBezier
        id={id}
        sourceX={resolvedSourceX}
        sourceY={resolvedSourceY}
        targetX={resolvedTargetX}
        targetY={resolvedTargetY}
        sourcePosition={resolvedSourcePosition}
        targetPosition={resolvedTargetPosition}
        controls={record?.bezierControls}
        selected={isSelected}
        onCommit={(controls) => edgeData?.onBezierChange?.(id, controls)}
        render={render}
        renderGrips={(grips) => (
          <EdgeLabelRenderer>
            <svg width="1" height="1" className="nexora-edge-overlay">
              {grips}
            </svg>
          </EdgeLabelRenderer>
        )}
      />
    )
  }
  return render(edgePath, labelX, labelY)
}
