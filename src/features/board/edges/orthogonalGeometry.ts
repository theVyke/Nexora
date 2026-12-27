import { Position } from '@xyflow/react'

export type ManualBend = {
  axis: 'x' | 'y'
  position: number
}

export type ManualOrthogonalRoute = {
  axis: 'x' | 'y'
  position: number
  bends?: ManualBend[]
}

export type ObstacleRect = {
  x: number
  y: number
  width: number
  height: number
}

export type FlowPoint = {
  x: number
  y: number
}

export type OrthogonalSegment = {
  x1: number
  y1: number
  x2: number
  y2: number
  orientation: 'horizontal' | 'vertical'
  length: number
  dragAxis: 'x' | 'y'
  fixedCoordinate: number
}

export type OrthogonalGrip = {
  id: string
  axis: 'x' | 'y'
  position: number
  x: number
  y: number
  primary: boolean
  segmentIndex: number
  bendIndex?: number
}

export type OrthogonalLayoutParams = {
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  sourcePosition: Position
  targetPosition: Position
  route?: ManualOrthogonalRoute
  rounded?: boolean
  borderRadius?: number
}

export type OrthogonalLayout = {
  points: FlowPoint[]
  path: string
  labelX: number
  labelY: number
  segments: OrthogonalSegment[]
  grips: OrthogonalGrip[]
}

export const ORTHOGONAL_STUB = 20
export const MIN_DETOUR_OFFSET = 40
export const DEFAULT_CORNER_RADIUS = 8
export const DEFAULT_BEND_STEP = 36

const EPS = 0.5
const SECONDARY_MIN_LENGTH = 56

function getDirection(pos: Position): FlowPoint {
  switch (pos) {
    case Position.Left:
      return { x: -1, y: 0 }
    case Position.Right:
      return { x: 1, y: 0 }
    case Position.Top:
      return { x: 0, y: -1 }
    case Position.Bottom:
      return { x: 0, y: 1 }
  }
}

export function normalizeManualBends(route?: ManualOrthogonalRoute): ManualBend[] {
  if (!route) {
    return []
  }
  return [{ axis: route.axis, position: route.position }, ...(route.bends ?? [])]
    .filter(bend => (bend.axis === 'x' || bend.axis === 'y') && Number.isFinite(bend.position))
}

export function createManualRouteFromBends(bends: ManualBend[]): ManualOrthogonalRoute | undefined {
  const valid = bends.filter(
    (bend) => (bend.axis === 'x' || bend.axis === 'y') && Number.isFinite(bend.position),
  )
  if (valid.length === 0) {
    return undefined
  }
  const first = valid[0]
  if (valid.length === 1) {
    return { axis: first.axis, position: first.position }
  }
  return {
    axis: first.axis,
    position: first.position,
    bends: valid.slice(1).map((bend) => ({ axis: bend.axis, position: bend.position })),
  }
}

export function simplifyOrthogonalPoints(rawPoints: FlowPoint[]): FlowPoint[] {
  const deduped: FlowPoint[] = []
  for (const pt of rawPoints) {
    const prev = deduped[deduped.length - 1]
    if (!prev || Math.abs(prev.x - pt.x) > EPS || Math.abs(prev.y - pt.y) > EPS) {
      deduped.push({ x: pt.x, y: pt.y })
    }
  }

  if (deduped.length <= 2) {
    return deduped
  }

  const simplified: FlowPoint[] = [deduped[0]]
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = simplified[simplified.length - 1]
    const curr = deduped[i]
    const next = deduped[i + 1]

    const sameX = Math.abs(prev.x - curr.x) <= EPS && Math.abs(curr.x - next.x) <= EPS
    const sameY = Math.abs(prev.y - curr.y) <= EPS && Math.abs(curr.y - next.y) <= EPS

    if (sameX && (curr.y - prev.y) * (next.y - curr.y) >= 0) {
      continue
    }
    if (sameY && (curr.x - prev.x) * (next.x - curr.x) >= 0) {
      continue
    }
    simplified.push(curr)
  }
  simplified.push(deduped[deduped.length - 1])
  return simplified
}

export function buildSvgPath(points: FlowPoint[], cornerRadius = 0): string {
  if (points.length === 0) {
    return ''
  }
  const format = (n: number) => (Number.isInteger(n) ? `${n}` : `${Math.round(n * 100) / 100}`)
  if (cornerRadius <= 0 || points.length < 3) {
    const [first, ...rest] = points
    let d = `M ${format(first.x)} ${format(first.y)}`
    for (const pt of rest) {
      d += ` L ${format(pt.x)} ${format(pt.y)}`
    }
    return d
  }

  let d = `M ${format(points[0].x)} ${format(points[0].y)}`
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    const next = points[i + 1]

    const dx1 = curr.x - prev.x
    const dy1 = curr.y - prev.y
    const len1 = Math.hypot(dx1, dy1)

    const dx2 = next.x - curr.x
    const dy2 = next.y - curr.y
    const len2 = Math.hypot(dx2, dy2)

    const radius = Math.min(cornerRadius, len1 / 2, len2 / 2)
    if (radius <= EPS || len1 <= EPS || len2 <= EPS) {
      d += ` L ${format(curr.x)} ${format(curr.y)}`
      continue
    }

    const startX = curr.x - (dx1 / len1) * radius
    const startY = curr.y - (dy1 / len1) * radius
    const endX = curr.x + (dx2 / len2) * radius
    const endY = curr.y + (dy2 / len2) * radius
    d += ` L ${format(startX)} ${format(startY)} Q ${format(curr.x)} ${format(curr.y)} ${format(endX)} ${format(endY)}`
  }
  const last = points[points.length - 1]
  d += ` L ${format(last.x)} ${format(last.y)}`
  return d
}

export function extractSegments(points: FlowPoint[]): OrthogonalSegment[] {
  const segments: OrthogonalSegment[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const dx = Math.abs(b.x - a.x)
    const dy = Math.abs(b.y - a.y)
    const length = Math.hypot(dx, dy)
    if (length <= EPS) {
      continue
    }
    if (dx >= dy) {
      segments.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        orientation: 'horizontal',
        length,
        dragAxis: 'y',
        fixedCoordinate: (a.y + b.y) / 2,
      })
    } else {
      segments.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        orientation: 'vertical',
        length,
        dragAxis: 'x',
        fixedCoordinate: (a.x + b.x) / 2,
      })
    }
  }
  return segments
}

function buildManualXPoints(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position,
  pos: number,
): FlowPoint[] {
  const sDir = getDirection(sourcePosition)
  const tDir = getDirection(targetPosition)
  const sStub: FlowPoint = { x: sourceX + sDir.x * ORTHOGONAL_STUB, y: sourceY + sDir.y * ORTHOGONAL_STUB }
  const tStub: FlowPoint = { x: targetX + tDir.x * ORTHOGONAL_STUB, y: targetY + tDir.y * ORTHOGONAL_STUB }

  const sHoriz = sDir.x !== 0
  const tHoriz = tDir.x !== 0
  const sNeedsDetour = sHoriz && (pos - sStub.x) * sDir.x < 0
  const tNeedsDetour = tHoriz && (pos - tStub.x) * tDir.x < 0

  let sTurnY = sourceY
  let tTurnY = targetY

  if (sNeedsDetour && tNeedsDetour) {
    const spanY = Math.abs(targetY - sourceY)
    if (spanY >= ORTHOGONAL_STUB * 2) {
      const sign = targetY >= sourceY ? 1 : -1
      const step = Math.max(ORTHOGONAL_STUB, spanY * 0.25)
      sTurnY = sourceY + sign * step
      tTurnY = targetY - sign * step
    } else {
      sTurnY = sourceY - MIN_DETOUR_OFFSET
      tTurnY = targetY + MIN_DETOUR_OFFSET
    }
  } else if (sNeedsDetour) {
    sTurnY =
      Math.abs(targetY - sourceY) >= ORTHOGONAL_STUB * 2
        ? (sourceY + targetY) / 2
        : sourceY - MIN_DETOUR_OFFSET
  } else if (tNeedsDetour) {
    tTurnY =
      Math.abs(targetY - sourceY) >= ORTHOGONAL_STUB * 2
        ? (sourceY + targetY) / 2
        : targetY - MIN_DETOUR_OFFSET
  }

  const startPts: FlowPoint[] = !sHoriz
    ? [{ x: sourceX, y: sourceY }, sStub, { x: pos, y: sStub.y }]
    : !sNeedsDetour
      ? [{ x: sourceX, y: sourceY }, { x: pos, y: sourceY }]
      : [{ x: sourceX, y: sourceY }, sStub, { x: sStub.x, y: sTurnY }, { x: pos, y: sTurnY }]

  const endPts: FlowPoint[] = !tHoriz
    ? [{ x: pos, y: tStub.y }, tStub, { x: targetX, y: targetY }]
    : !tNeedsDetour
      ? [{ x: pos, y: targetY }, { x: targetX, y: targetY }]
      : [{ x: pos, y: tTurnY }, { x: tStub.x, y: tTurnY }, tStub, { x: targetX, y: targetY }]

  return simplifyOrthogonalPoints([...startPts, ...endPts])
}

function buildManualYPoints(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position,
  pos: number,
): FlowPoint[] {
  const sDir = getDirection(sourcePosition)
  const tDir = getDirection(targetPosition)
  const sStub: FlowPoint = { x: sourceX + sDir.x * ORTHOGONAL_STUB, y: sourceY + sDir.y * ORTHOGONAL_STUB }
  const tStub: FlowPoint = { x: targetX + tDir.x * ORTHOGONAL_STUB, y: targetY + tDir.y * ORTHOGONAL_STUB }

  const sVert = sDir.y !== 0
  const tVert = tDir.y !== 0
  const sNeedsDetour = sVert && (pos - sStub.y) * sDir.y < 0
  const tNeedsDetour = tVert && (pos - tStub.y) * tDir.y < 0

  let sTurnX = sourceX
  let tTurnX = targetX

  if (sNeedsDetour && tNeedsDetour) {
    const spanX = Math.abs(targetX - sourceX)
    if (spanX >= ORTHOGONAL_STUB * 2) {
      const sign = targetX >= sourceX ? 1 : -1
      const step = Math.max(ORTHOGONAL_STUB, spanX * 0.25)
      sTurnX = sourceX + sign * step
      tTurnX = targetX - sign * step
    } else {
      sTurnX = sourceX - MIN_DETOUR_OFFSET
      tTurnX = targetX + MIN_DETOUR_OFFSET
    }
  } else if (sNeedsDetour) {
    sTurnX =
      Math.abs(targetX - sourceX) >= ORTHOGONAL_STUB * 2
        ? (sourceX + targetX) / 2
        : sourceX - MIN_DETOUR_OFFSET
  } else if (tNeedsDetour) {
    tTurnX =
      Math.abs(targetX - sourceX) >= ORTHOGONAL_STUB * 2
        ? (sourceX + targetX) / 2
        : targetX - MIN_DETOUR_OFFSET
  }

  const startPts: FlowPoint[] = !sVert
    ? [{ x: sourceX, y: sourceY }, sStub, { x: sStub.x, y: pos }]
    : !sNeedsDetour
      ? [{ x: sourceX, y: sourceY }, { x: sourceX, y: pos }]
      : [{ x: sourceX, y: sourceY }, sStub, { x: sTurnX, y: sStub.y }, { x: sTurnX, y: pos }]

  const endPts: FlowPoint[] = !tVert
    ? [{ x: tStub.x, y: pos }, tStub, { x: targetX, y: targetY }]
    : !tNeedsDetour
      ? [{ x: targetX, y: pos }, { x: targetX, y: targetY }]
      : [{ x: tTurnX, y: pos }, { x: tTurnX, y: tStub.y }, tStub, { x: targetX, y: targetY }]

  return simplifyOrthogonalPoints([...startPts, ...endPts])
}

function buildMultiBendPoints(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position,
  bends: ManualBend[],
): FlowPoint[] {
  if (bends.length === 1) {
    return bends[0].axis === 'x'
      ? buildManualXPoints(sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, bends[0].position)
      : buildManualYPoints(sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, bends[0].position)
  }

  const sDir = getDirection(sourcePosition)
  const tDir = getDirection(targetPosition)
  const sStub: FlowPoint = { x: sourceX + sDir.x * ORTHOGONAL_STUB, y: sourceY + sDir.y * ORTHOGONAL_STUB }
  const tStub: FlowPoint = { x: targetX + tDir.x * ORTHOGONAL_STUB, y: targetY + tDir.y * ORTHOGONAL_STUB }

  const firstBend = bends[0]
  const secondBend = bends[1]
  const lastBend = bends[bends.length - 1]
  const prevLastBend = bends[bends.length - 2]

  // 1. Conexão da origem até o primeiro desvio
  let startPts: FlowPoint[]
  if (firstBend.axis === 'x') {
    const sHoriz = sDir.x !== 0
    const sNeedsDetour = sHoriz && (firstBend.position - sStub.x) * sDir.x < 0
    if (!sHoriz) {
      startPts = [{ x: sourceX, y: sourceY }, sStub, { x: firstBend.position, y: sStub.y }]
    } else if (!sNeedsDetour) {
      startPts = [{ x: sourceX, y: sourceY }, { x: firstBend.position, y: sourceY }]
    } else {
      const refY = secondBend?.axis === 'y' ? secondBend.position : targetY
      const turnY =
        Math.abs(refY - sourceY) >= ORTHOGONAL_STUB * 2
          ? sourceY + Math.sign(refY - sourceY) * ORTHOGONAL_STUB
          : sourceY - MIN_DETOUR_OFFSET
      startPts = [
        { x: sourceX, y: sourceY },
        sStub,
        { x: sStub.x, y: turnY },
        { x: firstBend.position, y: turnY },
      ]
    }
  } else {
    const sVert = sDir.y !== 0
    const sNeedsDetour = sVert && (firstBend.position - sStub.y) * sDir.y < 0
    if (!sVert) {
      startPts = [{ x: sourceX, y: sourceY }, sStub, { x: sStub.x, y: firstBend.position }]
    } else if (!sNeedsDetour) {
      startPts = [{ x: sourceX, y: sourceY }, { x: sourceX, y: firstBend.position }]
    } else {
      const refX = secondBend?.axis === 'x' ? secondBend.position : targetX
      const turnX =
        Math.abs(refX - sourceX) >= ORTHOGONAL_STUB * 2
          ? sourceX + Math.sign(refX - sourceX) * ORTHOGONAL_STUB
          : sourceX - MIN_DETOUR_OFFSET
      startPts = [
        { x: sourceX, y: sourceY },
        sStub,
        { x: turnX, y: sStub.y },
        { x: turnX, y: firstBend.position },
      ]
    }
  }

  // 2. Conexão do último desvio até o destino
  let endPts: FlowPoint[]
  if (lastBend.axis === 'x') {
    const tHoriz = tDir.x !== 0
    const tNeedsDetour = tHoriz && (lastBend.position - tStub.x) * tDir.x < 0
    if (!tHoriz) {
      endPts = [{ x: lastBend.position, y: tStub.y }, tStub, { x: targetX, y: targetY }]
    } else if (!tNeedsDetour) {
      endPts = [{ x: lastBend.position, y: targetY }, { x: targetX, y: targetY }]
    } else {
      const refY = prevLastBend?.axis === 'y' ? prevLastBend.position : sourceY
      const turnY =
        Math.abs(refY - targetY) >= ORTHOGONAL_STUB * 2
          ? targetY + Math.sign(refY - targetY) * ORTHOGONAL_STUB
          : targetY + MIN_DETOUR_OFFSET
      endPts = [
        { x: lastBend.position, y: turnY },
        { x: tStub.x, y: turnY },
        tStub,
        { x: targetX, y: targetY },
      ]
    }
  } else {
    const tVert = tDir.y !== 0
    const tNeedsDetour = tVert && (lastBend.position - tStub.y) * tDir.y < 0
    if (!tVert) {
      endPts = [{ x: tStub.x, y: lastBend.position }, tStub, { x: targetX, y: targetY }]
    } else if (!tNeedsDetour) {
      endPts = [{ x: targetX, y: lastBend.position }, { x: targetX, y: targetY }]
    } else {
      const refX = prevLastBend?.axis === 'x' ? prevLastBend.position : sourceX
      const turnX =
        Math.abs(refX - targetX) >= ORTHOGONAL_STUB * 2
          ? targetX + Math.sign(refX - targetX) * ORTHOGONAL_STUB
          : targetX + MIN_DETOUR_OFFSET
      endPts = [
        { x: turnX, y: lastBend.position },
        { x: turnX, y: tStub.y },
        tStub,
        { x: targetX, y: targetY },
      ]
    }
  }

  // 3. Transições ordenadas entre dobras consecutivas
  const endEntry = endPts[0]
  const pts: FlowPoint[] = [...startPts]
  let curr = pts[pts.length - 1]

  for (let i = 0; i < bends.length - 1; i++) {
    const bCurr = bends[i]
    const bNext = bends[i + 1]

    if (bCurr.axis === 'x' && bNext.axis === 'y') {
      curr = { x: bCurr.position, y: bNext.position }
      pts.push(curr)
    } else if (bCurr.axis === 'y' && bNext.axis === 'x') {
      curr = { x: bNext.position, y: bCurr.position }
      pts.push(curr)
    } else if (bCurr.axis === 'y' && bNext.axis === 'y') {
      if (Math.abs(bCurr.position - bNext.position) > EPS) {
        const nextX = bends.slice(i + 2).find((b) => b.axis === 'x')?.position ?? endEntry.x
        const midX = (curr.x + nextX) / 2
        pts.push({ x: midX, y: bCurr.position })
        curr = { x: midX, y: bNext.position }
        pts.push(curr)
      }
    } else if (bCurr.axis === 'x' && bNext.axis === 'x') {
      if (Math.abs(bCurr.position - bNext.position) > EPS) {
        const nextY = bends.slice(i + 2).find((b) => b.axis === 'y')?.position ?? endEntry.y
        const midY = (curr.y + nextY) / 2
        pts.push({ x: bCurr.position, y: midY })
        curr = { x: bNext.position, y: midY }
        pts.push(curr)
      }
    }
  }

  return simplifyOrthogonalPoints([...pts, ...endPts])
}

function buildAutoOrthogonalPoints(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position,
): FlowPoint[] {
  const sDir = getDirection(sourcePosition)
  const tDir = getDirection(targetPosition)
  const s: FlowPoint = { x: sourceX, y: sourceY }
  const t: FlowPoint = { x: targetX, y: targetY }
  const sStub: FlowPoint = { x: sourceX + sDir.x * ORTHOGONAL_STUB, y: sourceY + sDir.y * ORTHOGONAL_STUB }
  const tStub: FlowPoint = { x: targetX + tDir.x * ORTHOGONAL_STUB, y: targetY + tDir.y * ORTHOGONAL_STUB }

  const sHoriz = sDir.x !== 0
  const tHoriz = tDir.x !== 0

  // Horizontal -> Horizontal
  if (sHoriz && tHoriz) {
    if (sDir.x === -tDir.x) {
      // Faces opostas (ex: Right -> Left ou Left -> Right)
      const facing = (targetX - sourceX) * sDir.x >= ORTHOGONAL_STUB * 2
      if (facing) {
        if (Math.abs(targetY - sourceY) <= EPS) {
          return simplifyOrthogonalPoints([s, t])
        }
        const midX = (sourceX + targetX) / 2
        return simplifyOrthogonalPoints([s, { x: midX, y: sourceY }, { x: midX, y: targetY }, t])
      }
      const midY =
        Math.abs(targetY - sourceY) >= ORTHOGONAL_STUB * 2
          ? (sourceY + targetY) / 2
          : sourceY - MIN_DETOUR_OFFSET
      return simplifyOrthogonalPoints([
        s,
        sStub,
        { x: sStub.x, y: midY },
        { x: tStub.x, y: midY },
        tStub,
        t,
      ])
    }
    // Mesmo lado (Right -> Right ou Left -> Left)
    const outerX = sDir.x > 0 ? Math.max(sStub.x, tStub.x) : Math.min(sStub.x, tStub.x)
    return simplifyOrthogonalPoints([s, { x: outerX, y: sourceY }, { x: outerX, y: targetY }, t])
  }

  // Vertical -> Vertical
  if (!sHoriz && !tHoriz) {
    if (sDir.y === -tDir.y) {
      const facing = (targetY - sourceY) * sDir.y >= ORTHOGONAL_STUB * 2
      if (facing) {
        if (Math.abs(targetX - sourceX) <= EPS) {
          return simplifyOrthogonalPoints([s, t])
        }
        const midY = (sourceY + targetY) / 2
        return simplifyOrthogonalPoints([s, { x: sourceX, y: midY }, { x: targetX, y: midY }, t])
      }
      const midX =
        Math.abs(targetX - sourceX) >= ORTHOGONAL_STUB * 2
          ? (sourceX + targetX) / 2
          : sourceX - MIN_DETOUR_OFFSET
      return simplifyOrthogonalPoints([
        s,
        sStub,
        { x: midX, y: sStub.y },
        { x: midX, y: tStub.y },
        tStub,
        t,
      ])
    }
    const outerY = sDir.y > 0 ? Math.max(sStub.y, tStub.y) : Math.min(sStub.y, tStub.y)
    return simplifyOrthogonalPoints([s, { x: sourceX, y: outerY }, { x: targetX, y: outerY }, t])
  }

  // Perpendicular: Horizontal -> Vertical
  if (sHoriz && !tHoriz) {
    if ((targetX - sStub.x) * sDir.x >= 0 && (sourceY - tStub.y) * tDir.y >= 0) {
      return simplifyOrthogonalPoints([s, { x: targetX, y: sourceY }, t])
    }
    const bendX =
      Math.abs(sStub.x - tStub.x) <= EPS && (sStub.y - tStub.y) * tDir.y < 0
        ? sStub.x + sDir.x * ORTHOGONAL_STUB
        : sStub.x
    return simplifyOrthogonalPoints([s, { x: bendX, y: sourceY }, { x: bendX, y: tStub.y }, tStub, t])
  }

  // Perpendicular: Vertical -> Horizontal
  if ((targetY - sStub.y) * sDir.y >= 0 && (sourceX - tStub.x) * tDir.x >= 0) {
    return simplifyOrthogonalPoints([s, { x: sourceX, y: targetY }, t])
  }
  const bendY =
    Math.abs(sStub.y - tStub.y) <= EPS && (sStub.x - tStub.x) * tDir.x < 0
      ? sStub.y + sDir.y * ORTHOGONAL_STUB
      : sStub.y
  return simplifyOrthogonalPoints([s, { x: sourceX, y: bendY }, { x: tStub.x, y: bendY }, tStub, t])
}

function choosePrimarySegmentIndex(
  segments: OrthogonalSegment[],
  route?: ManualOrthogonalRoute,
): number {
  if (segments.length === 0) {
    return -1
  }

  const bends = normalizeManualBends(route)
  if (bends.length > 0) {
    const primaryBend = bends[0]
    let bestMatch = -1
    let bestMatchLen = -1
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      if (seg.dragAxis === primaryBend.axis && Math.abs(seg.fixedCoordinate - primaryBend.position) <= 1) {
        if (seg.length > bestMatchLen) {
          bestMatchLen = seg.length
          bestMatch = i
        }
      }
    }
    if (bestMatch !== -1) {
      return bestMatch
    }
  }

  // Em trajetos com 3+ trechos, prioriza o maior trecho interno para evitar stubs de extremidade
  if (segments.length >= 3) {
    let bestInner = -1
    let bestInnerLen = -1
    for (let i = 1; i < segments.length - 1; i++) {
      if (segments[i].length > bestInnerLen) {
        bestInnerLen = segments[i].length
        bestInner = i
      }
    }
    if (bestInner !== -1 && bestInnerLen >= ORTHOGONAL_STUB) {
      return bestInner
    }
  }

  let best = 0
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].length > segments[best].length) {
      best = i
    }
  }
  return best
}

function computeGripPosition(segment: OrthogonalSegment, offsetFromMidpoint: boolean): FlowPoint {
  const midX = (segment.x1 + segment.x2) / 2
  const midY = (segment.y1 + segment.y2) / 2

  if (!offsetFromMidpoint || segment.length < 24) {
    return { x: midX, y: midY }
  }

  const ux = (segment.x2 - segment.x1) / segment.length
  const uy = (segment.y2 - segment.y1) / segment.length

  // Afasta o grip do ponto médio (onde o rótulo fica centralizado) mantendo margem dos cantos
  const desiredOffset =
    segment.orientation === 'horizontal'
      ? Math.min(92, Math.max(28, segment.length * 0.28))
      : Math.min(56, Math.max(22, segment.length * 0.26))
  const maxSafeOffset = Math.max(0, segment.length / 2 - 14)
  const actualOffset = Math.min(desiredOffset, maxSafeOffset)

  if (actualOffset < 8) {
    return { x: midX, y: midY }
  }

  return {
    x: midX - ux * actualOffset,
    y: midY - uy * actualOffset,
  }
}

export function buildOrthogonalLayoutFromPoints(
  rawPoints: FlowPoint[],
  params: OrthogonalLayoutParams,
): OrthogonalLayout {
  const { sourceX, sourceY, targetX, targetY, route, rounded, borderRadius } = params
  const points = simplifyOrthogonalPoints(rawPoints)
  const cornerRadius = rounded ? (borderRadius ?? DEFAULT_CORNER_RADIUS) : 0
  const path = buildSvgPath(points, cornerRadius)
  const segments = extractSegments(points)

  if (segments.length === 0) {
    return {
      points,
      path,
      labelX: (sourceX + targetX) / 2,
      labelY: (sourceY + targetY) / 2,
      segments,
      grips: [],
    }
  }

  const bends = normalizeManualBends(route)

  if (bends.length >= 2) {
    const usedSegments = new Set<number>()
    const matched: Array<{ bendIndex: number; bend: ManualBend; segmentIndex: number }> = []
    let searchFrom = 0

    for (let b = 0; b < bends.length; b++) {
      const bend = bends[b]
      let found = -1
      for (let i = searchFrom; i < segments.length; i++) {
        if (usedSegments.has(i)) continue
        const seg = segments[i]
        if (seg.dragAxis === bend.axis && Math.abs(seg.fixedCoordinate - bend.position) <= 1.5) {
          found = i
          break
        }
      }
      if (found === -1) {
        for (let i = 0; i < segments.length; i++) {
          if (usedSegments.has(i)) continue
          const seg = segments[i]
          if (seg.dragAxis === bend.axis && Math.abs(seg.fixedCoordinate - bend.position) <= 1.5) {
            found = i
            break
          }
        }
      }
      if (found !== -1) {
        usedSegments.add(found)
        searchFrom = found + 1
        matched.push({ bendIndex: b, bend, segmentIndex: found })
      }
    }

    if (matched.length > 0) {
      let labelSegIndex = matched[Math.floor(matched.length / 2)].segmentIndex
      let bestLen = segments[labelSegIndex].length
      for (const item of matched) {
        if (segments[item.segmentIndex].length > bestLen) {
          bestLen = segments[item.segmentIndex].length
          labelSegIndex = item.segmentIndex
        }
      }

      const labelSeg = segments[labelSegIndex]
      const labelX = (labelSeg.x1 + labelSeg.x2) / 2
      const labelY = (labelSeg.y1 + labelSeg.y2) / 2

      const grips: OrthogonalGrip[] = matched.map((item, idx) => {
        const seg = segments[item.segmentIndex]
        const pos = computeGripPosition(seg, item.segmentIndex === labelSegIndex)
        return {
          id: idx === 0 ? 'primary' : `bend-${item.bendIndex}`,
          axis: item.bend.axis,
          position: item.bend.position,
          x: pos.x,
          y: pos.y,
          primary: idx === 0,
          segmentIndex: item.segmentIndex,
          bendIndex: item.bendIndex,
        }
      })

      return {
        points,
        path,
        labelX,
        labelY,
        segments,
        grips,
      }
    }
  }

  const primaryIndex = choosePrimarySegmentIndex(segments, route)
  const primarySeg = segments[primaryIndex]
  const labelX = (primarySeg.x1 + primarySeg.x2) / 2
  const labelY = (primarySeg.y1 + primarySeg.y2) / 2

  const primaryGripPos = computeGripPosition(primarySeg, true)
  const grips: OrthogonalGrip[] = [
    {
      id: 'primary',
      axis: primarySeg.dragAxis,
      position: primarySeg.fixedCoordinate,
      x: primaryGripPos.x,
      y: primaryGripPos.y,
      primary: true,
      segmentIndex: primaryIndex,
      ...(bends.length === 1 ? { bendIndex: 0 } : {}),
    },
  ]

  // Oferece uma segunda alça no eixo ortogonal oposto quando houver um trecho longo disponível
  let altIndex = -1
  let altLen = -1
  for (let i = 0; i < segments.length; i++) {
    if (i === primaryIndex) {
      continue
    }
    const seg = segments[i]
    if (seg.dragAxis !== primarySeg.dragAxis && seg.length >= SECONDARY_MIN_LENGTH && seg.length > altLen) {
      altLen = seg.length
      altIndex = i
    }
  }

  if (altIndex !== -1) {
    const altSeg = segments[altIndex]
    const altPos = computeGripPosition(altSeg, false)
    grips.push({
      id: 'alt',
      axis: altSeg.dragAxis,
      position: altSeg.fixedCoordinate,
      x: altPos.x,
      y: altPos.y,
      primary: false,
      segmentIndex: altIndex,
    })
  }

  return {
    points,
    path,
    labelX,
    labelY,
    segments,
    grips,
  }
}

export function computeOrthogonalLayout(params: OrthogonalLayoutParams): OrthogonalLayout {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, route } = params
  const bends = normalizeManualBends(route)

  const points =
    bends.length > 0
      ? buildMultiBendPoints(sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, bends)
      : buildAutoOrthogonalPoints(sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition)

  return buildOrthogonalLayoutFromPoints(points, params)
}

export function updateBendInRoute(
  route: ManualOrthogonalRoute | undefined,
  bendIndex: number,
  position: number,
): ManualOrthogonalRoute {
  const bends = normalizeManualBends(route)
  if (bends.length === 0 || bendIndex < 0 || bendIndex >= bends.length) {
    return {
      axis: route?.axis ?? 'x',
      position,
    }
  }
  const nextBends = bends.map((bend, idx) =>
    idx === bendIndex ? { ...bend, position } : bend,
  )
  return createManualRouteFromBends(nextBends)!
}

export function addBendToRoute(
  params: OrthogonalLayoutParams,
  segmentIndex: number,
  splitPoint?: FlowPoint,
): ManualOrthogonalRoute {
  const layout = computeOrthogonalLayout(params)
  const seg = layout.segments[segmentIndex] ?? layout.segments[0]
  const existingBends = normalizeManualBends(params.route)

  if (!seg) {
    return (
      createManualRouteFromBends(existingBends) ?? {
        axis: 'x',
        position: Math.round((params.sourceX + params.targetX) / 2),
      }
    )
  }

  const oppositeAxis: 'x' | 'y' = seg.dragAxis === 'x' ? 'y' : 'x'
  const splitPos = Math.round(
    splitPoint
      ? oppositeAxis === 'x'
        ? splitPoint.x
        : splitPoint.y
      : oppositeAxis === 'x'
        ? (seg.x1 + seg.x2) / 2
        : (seg.y1 + seg.y2) / 2,
  )
  const targetCoord = seg.dragAxis === 'x' ? params.targetX : params.targetY
  const dir = targetCoord >= seg.fixedCoordinate ? 1 : -1
  const nextCoord = Math.round(seg.fixedCoordinate + dir * DEFAULT_BEND_STEP)

  const matchingGrip = layout.grips.find(
    (grip) => grip.segmentIndex === segmentIndex && grip.bendIndex !== undefined,
  )

  if (matchingGrip?.bendIndex !== undefined && existingBends.length > 0) {
    const idx = matchingGrip.bendIndex
    const currentBend = existingBends[idx]
    const nextBends = [
      ...existingBends.slice(0, idx),
      currentBend,
      { axis: oppositeAxis, position: splitPos },
      { axis: currentBend.axis, position: nextCoord },
      ...existingBends.slice(idx + 1),
    ]
    return createManualRouteFromBends(nextBends)!
  }

  if (existingBends.length === 0) {
    return createManualRouteFromBends([
      { axis: seg.dragAxis, position: Math.round(seg.fixedCoordinate) },
      { axis: oppositeAxis, position: splitPos },
      { axis: seg.dragAxis, position: nextCoord },
    ])!
  }

  // Trecho auxiliar em rota manual existente: insere dobra antes ou depois da dobra principal
  const primaryGrip = layout.grips.find((grip) => grip.primary)
  const newBend: ManualBend = { axis: seg.dragAxis, position: Math.round(seg.fixedCoordinate) }
  const nextBends =
    primaryGrip && segmentIndex < primaryGrip.segmentIndex
      ? [newBend, ...existingBends]
      : [...existingBends, newBend]
  return createManualRouteFromBends(nextBends)!
}

export function removeBendFromRoute(
  route: ManualOrthogonalRoute | undefined,
  bendIndex: number,
): ManualOrthogonalRoute | undefined {
  const bends = normalizeManualBends(route)
  if (bends.length === 0 || bendIndex < 0 || bendIndex >= bends.length) {
    return route
  }
  const remaining = bends.filter((_, idx) => idx !== bendIndex)
  return createManualRouteFromBends(remaining)
}
