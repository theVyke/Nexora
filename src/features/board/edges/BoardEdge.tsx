import { useCallback, useMemo } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getStraightPath,
  useStore,
  type EdgeProps,
  type ReactFlowState,
} from '@xyflow/react'
import type { EdgeRecord } from '../../../core/domain/canvas'
import type { BoardEdge as BoardEdgeType, BoardEdgeData } from '../types'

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
  normalizeEdgeStrokePattern,
  normalizeEdgeStrokeWidth,
  type EdgeDirection,
  type EdgeStrokePattern,
} from './edgeStyle'
import { sampleSvgPath, type EdgeLabelPosition } from './labelGeometry'
import { ReconnectHandles } from './ReconnectHandles'
import { ManualOrthogonal } from './ManualOrthogonal'
import { ManualBezier, type BezierControls } from './ManualBezier'
import {
  parseEndpointOverrides,
  resolveShapeContourEndpoint,
  resolveSideHandle,
  serializeEndpointOverrides,
} from './shapeGeometry'

const ACCENT_COLOR = '#EF4E03'

type ExtendedEdgeRecord = Omit<EdgeRecord, 'direction'> & {
  direction: EdgeDirection
  strokeWidth?: number
  strokePattern?: EdgeStrokePattern
  labelPosition?: EdgeLabelPosition
  bezierControls?: BezierControls
}

type ExtendedBoardEdgeData = BoardEdgeData & {
  onLabelPositionChange?: (id: string, position: EdgeLabelPosition | undefined) => void
  onBezierChange?: (id: string, controls: BezierControls | undefined) => void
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
  const strokeDasharray = getEdgeStrokeDasharray(strokePattern, strokeWidth)
  const strokeLinecap = getEdgeStrokeLinecap(strokePattern)
  const markerSize = getEdgeMarkerSize(strokeWidth)
  const interactionWidth = getEdgeInteractionWidth(strokeWidth, isSelected)
  const baseColor = record?.color ?? DEFAULT_EDGE_COLOR
  const label = record?.label ?? ''
  const strokeColor = isSelected ? ACCENT_COLOR : baseColor

  const isOrthogonal = pathKind === 'orthogonal' || pathKind === 'rounded'
  const obstacles = useMemo(() => {
    if (!isOrthogonal || record?.manualRoute) return []
    return edgeData?.obstacles?.filter(node => node.id !== source && node.id !== target) ?? []
  }, [isOrthogonal, record?.manualRoute, edgeData?.obstacles, source, target])

  const sourceSide = resolveSideHandle(sourceHandleId ?? record?.sourceHandle, sourcePosition)
  const targetSide = resolveSideHandle(targetHandleId ?? record?.targetHandle, targetPosition)

  const endpointOverrideKey = useStore(
    useCallback(
      (state: ReactFlowState): string => {
        const src = resolveShapeContourEndpoint(state, source, sourceSide)
        const tgt = resolveShapeContourEndpoint(state, target, targetSide)
        return serializeEndpointOverrides(src, tgt)
      },
      [source, target, sourceSide, targetSide],
    ),
  )

  const endpointOverrides = parseEndpointOverrides(endpointOverrideKey)
  const resolvedSourceX = endpointOverrides.source ? endpointOverrides.source.x : sourceX
  const resolvedSourceY = endpointOverrides.source ? endpointOverrides.source.y : sourceY
  const resolvedTargetX = endpointOverrides.target ? endpointOverrides.target.x : targetX
  const resolvedTargetY = endpointOverrides.target ? endpointOverrides.target.y : targetY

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
        sourcePosition,
        targetX: resolvedTargetX,
        targetY: resolvedTargetY,
        targetPosition,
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
  const showStartArrow = hasStartArrow(direction)
  const showEndArrow = hasEndArrow(direction)

  const render = (renderedPath: string, defaultLabelX: number, defaultLabelY: number) => {
    const polyline = label.trim().length > 0 ? sampleSvgPath(renderedPath) : []

    return (
      <>
        {direction !== 'none' && (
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
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={strokeColor} />
            </marker>
          </defs>
        )}
        {isSelected && (
          <path
            d={renderedPath}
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
          path={renderedPath}
          interactionWidth={interactionWidth}
          {...(showStartArrow ? { markerStart: `url(#${markerId})` } : {})}
          {...(showEndArrow ? { markerEnd: `url(#${markerId})` } : {})}
          style={{
            stroke: strokeColor,
            strokeWidth,
            ...(strokeDasharray ? { strokeDasharray } : {}),
            strokeLinecap,
            transition: 'stroke 140ms ease-out, stroke-width 140ms ease-out',
          }}
        />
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
        sourcePosition={sourcePosition}
        targetPosition={targetPosition}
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
        sourcePosition={sourcePosition}
        targetPosition={targetPosition}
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
