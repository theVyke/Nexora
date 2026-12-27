import type { FlowPoint } from './orthogonalGeometry'

export type EdgeLabelPosition = {
  t: number
  offset: number
}

export type SampledLabelPoint = {
  x: number
  y: number
  baseX: number
  baseY: number
  tangent: FlowPoint
  normal: FlowPoint
}

export const MAX_EDGE_LABEL_OFFSET = 240
export const DEFAULT_EDGE_LABEL_T = 0.5

const EPS = 1e-6
const PATH_TOKEN_RE = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundT(value: number): number {
  return Math.round(value * 10000) / 10000
}

function roundOffset(value: number): number {
  const rounded = Math.round(value * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

export function normalizeEdgeLabelPosition(
  value: EdgeLabelPosition | null | undefined,
): EdgeLabelPosition | undefined {
  if (!value || !Number.isFinite(value.t) || !Number.isFinite(value.offset)) {
    return undefined
  }
  return {
    t: roundT(clamp(value.t, 0, 1)),
    offset: roundOffset(clamp(value.offset, -MAX_EDGE_LABEL_OFFSET, MAX_EDGE_LABEL_OFFSET)),
  }
}

export function areEdgeLabelPositionsEqual(
  a: EdgeLabelPosition | undefined,
  b: EdgeLabelPosition | undefined,
): boolean {
  const normA = normalizeEdgeLabelPosition(a)
  const normB = normalizeEdgeLabelPosition(b)
  if (normA === normB) {
    return true
  }
  if (!normA || !normB) {
    return false
  }
  return Math.abs(normA.t - normB.t) <= 1e-4 && Math.abs(normA.offset - normB.offset) <= 0.1
}

function appendPoint(points: FlowPoint[], x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return
  }
  const prev = points[points.length - 1]
  if (!prev || Math.hypot(x - prev.x, y - prev.y) > EPS) {
    points.push({ x, y })
  }
}

function sampleQuadratic(
  points: FlowPoint[],
  p0: FlowPoint,
  p1: FlowPoint,
  p2: FlowPoint,
  steps: number,
) {
  const count = Math.max(2, steps)
  for (let i = 1; i <= count; i++) {
    const u = i / count
    const inv = 1 - u
    const x = inv * inv * p0.x + 2 * inv * u * p1.x + u * u * p2.x
    const y = inv * inv * p0.y + 2 * inv * u * p1.y + u * u * p2.y
    appendPoint(points, x, y)
  }
}

function sampleCubic(
  points: FlowPoint[],
  p0: FlowPoint,
  p1: FlowPoint,
  p2: FlowPoint,
  p3: FlowPoint,
  steps: number,
) {
  const count = Math.max(4, steps)
  for (let i = 1; i <= count; i++) {
    const u = i / count
    const inv = 1 - u
    const inv2 = inv * inv
    const u2 = u * u
    const x =
      inv2 * inv * p0.x +
      3 * inv2 * u * p1.x +
      3 * inv * u2 * p2.x +
      u2 * u * p3.x
    const y =
      inv2 * inv * p0.y +
      3 * inv2 * u * p1.y +
      3 * inv * u2 * p2.y +
      u2 * u * p3.y
    appendPoint(points, x, y)
  }
}

/**
 * Converte um atributo `d` de caminho SVG (M, L, H, V, Q, C, Z) em uma polilinha amostrada
 * para cálculos determinísticos de comprimento de arco e projeção sem depender de DOM SVG.
 */
export function sampleSvgPath(pathData: string, curveSteps = 28): FlowPoint[] {
  const tokens = pathData.match(PATH_TOKEN_RE)
  if (!tokens || tokens.length === 0) {
    return []
  }

  const points: FlowPoint[] = []
  let index = 0
  let cmd = ''
  let current: FlowPoint = { x: 0, y: 0 }
  let subpathStart: FlowPoint = { x: 0, y: 0 }

  const isCommand = (token: string | undefined): boolean =>
    token !== undefined && /^[a-zA-Z]$/.test(token)

  const readNumber = (): number | null => {
    if (index >= tokens.length || isCommand(tokens[index])) {
      return null
    }
    const parsed = Number(tokens[index])
    index += 1
    return Number.isFinite(parsed) ? parsed : null
  }

  const quadSteps = Math.max(8, Math.round(curveSteps / 2))

  while (index < tokens.length) {
    if (isCommand(tokens[index])) {
      cmd = tokens[index]
      index += 1
    }
    if (!cmd) {
      break
    }

    switch (cmd) {
      case 'M':
      case 'm': {
        const x = readNumber()
        const y = readNumber()
        if (x === null || y === null) {
          return points
        }
        current = cmd === 'm' ? { x: current.x + x, y: current.y + y } : { x, y }
        subpathStart = { ...current }
        appendPoint(points, current.x, current.y)
        cmd = cmd === 'm' ? 'l' : 'L'
        break
      }
      case 'L':
      case 'l': {
        const x = readNumber()
        const y = readNumber()
        if (x === null || y === null) {
          return points
        }
        current = cmd === 'l' ? { x: current.x + x, y: current.y + y } : { x, y }
        appendPoint(points, current.x, current.y)
        break
      }
      case 'H':
      case 'h': {
        const x = readNumber()
        if (x === null) {
          return points
        }
        current = { x: cmd === 'h' ? current.x + x : x, y: current.y }
        appendPoint(points, current.x, current.y)
        break
      }
      case 'V':
      case 'v': {
        const y = readNumber()
        if (y === null) {
          return points
        }
        current = { x: current.x, y: cmd === 'v' ? current.y + y : y }
        appendPoint(points, current.x, current.y)
        break
      }
      case 'Q':
      case 'q': {
        const cx = readNumber()
        const cy = readNumber()
        const x = readNumber()
        const y = readNumber()
        if (cx === null || cy === null || x === null || y === null) {
          return points
        }
        const ctrl: FlowPoint =
          cmd === 'q' ? { x: current.x + cx, y: current.y + cy } : { x: cx, y: cy }
        const next: FlowPoint =
          cmd === 'q' ? { x: current.x + x, y: current.y + y } : { x, y }
        sampleQuadratic(points, current, ctrl, next, quadSteps)
        current = next
        break
      }
      case 'C':
      case 'c': {
        const c1x = readNumber()
        const c1y = readNumber()
        const c2x = readNumber()
        const c2y = readNumber()
        const x = readNumber()
        const y = readNumber()
        if (
          c1x === null ||
          c1y === null ||
          c2x === null ||
          c2y === null ||
          x === null ||
          y === null
        ) {
          return points
        }
        const ctrl1: FlowPoint =
          cmd === 'c' ? { x: current.x + c1x, y: current.y + c1y } : { x: c1x, y: c1y }
        const ctrl2: FlowPoint =
          cmd === 'c' ? { x: current.x + c2x, y: current.y + c2y } : { x: c2x, y: c2y }
        const next: FlowPoint =
          cmd === 'c' ? { x: current.x + x, y: current.y + y } : { x, y }
        sampleCubic(points, current, ctrl1, ctrl2, next, curveSteps)
        current = next
        break
      }
      case 'Z':
      case 'z': {
        current = { ...subpathStart }
        appendPoint(points, current.x, current.y)
        cmd = ''
        break
      }
      default: {
        // Ignora comandos não suportados sem entrar em loop infinito
        if (!isCommand(tokens[index])) {
          index += 1
        }
        break
      }
    }
  }

  return points
}

export function computePolylineLength(points: readonly FlowPoint[]): number {
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
  }
  return total
}

function getNormalFromTangent(tangent: FlowPoint): FlowPoint {
  // Rotação de -90° no espaço de tela (para L->R, normal aponta para cima: (0, -1))
  return { x: tangent.y, y: -tangent.x }
}

/**
 * Avalia um ponto no caminho pela fração de arco `t` (0..1) e deslocamento
 * perpendicular com sinal `offset` (em unidades do mundo).
 */
export function evaluateEdgeLabelPosition(
  points: readonly FlowPoint[],
  position: EdgeLabelPosition,
): SampledLabelPoint {
  if (points.length === 0) {
    return {
      x: 0,
      y: 0,
      baseX: 0,
      baseY: 0,
      tangent: { x: 1, y: 0 },
      normal: { x: 0, y: -1 },
    }
  }

  const normalized = normalizeEdgeLabelPosition(position) ?? {
    t: DEFAULT_EDGE_LABEL_T,
    offset: 0,
  }

  if (points.length === 1) {
    const only = points[0]
    const tangent = { x: 1, y: 0 }
    const normal = getNormalFromTangent(tangent)
    return {
      x: only.x + normal.x * normalized.offset,
      y: only.y + normal.y * normalized.offset,
      baseX: only.x,
      baseY: only.y,
      tangent,
      normal,
    }
  }

  const segLengths: number[] = []
  let totalLength = 0
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
    segLengths.push(len)
    totalLength += len
  }

  if (totalLength <= EPS) {
    const start = points[0]
    const tangent = { x: 1, y: 0 }
    const normal = getNormalFromTangent(tangent)
    return {
      x: start.x + normal.x * normalized.offset,
      y: start.y + normal.y * normalized.offset,
      baseX: start.x,
      baseY: start.y,
      tangent,
      normal,
    }
  }

  const targetDist = normalized.t * totalLength
  let traversed = 0
  let segIndex = segLengths.length - 1

  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i]
    if (len <= EPS) {
      continue
    }
    if (traversed + len >= targetDist || i === segLengths.length - 1) {
      segIndex = i
      break
    }
    traversed += len
  }

  const a = points[segIndex]
  const b = points[segIndex + 1]
  const segLen = segLengths[segIndex]
  const localRatio = segLen > EPS ? clamp((targetDist - traversed) / segLen, 0, 1) : 0
  const baseX = a.x + (b.x - a.x) * localRatio
  const baseY = a.y + (b.y - a.y) * localRatio
  const tangent: FlowPoint =
    segLen > EPS ? { x: (b.x - a.x) / segLen, y: (b.y - a.y) / segLen } : { x: 1, y: 0 }
  const normal = getNormalFromTangent(tangent)

  return {
    x: baseX + normal.x * normalized.offset,
    y: baseY + normal.y * normalized.offset,
    baseX,
    baseY,
    tangent,
    normal,
  }
}

/**
 * Projeta um ponto do mundo sobre a polilinha da conexão, retornando
 * a fração de arco `t` (0..1) e o afastamento perpendicular com sinal `offset`.
 */
export function projectPointToEdgeLabelPosition(
  points: readonly FlowPoint[],
  point: FlowPoint,
): EdgeLabelPosition {
  if (points.length < 2) {
    return { t: DEFAULT_EDGE_LABEL_T, offset: 0 }
  }

  const totalLength = computePolylineLength(points)
  if (totalLength <= EPS) {
    return { t: DEFAULT_EDGE_LABEL_T, offset: 0 }
  }

  let bestDistSq = Infinity
  let bestArcDist = totalLength * DEFAULT_EDGE_LABEL_T
  let bestOffset = 0
  let traversed = 0

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const segLenSq = dx * dx + dy * dy
    if (segLenSq <= EPS * EPS) {
      continue
    }
    const segLen = Math.sqrt(segLenSq)
    const u = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / segLenSq, 0, 1)
    const projX = a.x + u * dx
    const projY = a.y + u * dy
    const diffX = point.x - projX
    const diffY = point.y - projY
    const distSq = diffX * diffX + diffY * diffY

    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestArcDist = traversed + u * segLen
      const normal = getNormalFromTangent({ x: dx / segLen, y: dy / segLen })
      bestOffset = diffX * normal.x + diffY * normal.y
    }

    traversed += segLen
  }

  return (
    normalizeEdgeLabelPosition({
      t: bestArcDist / totalLength,
      offset: bestOffset,
    }) ?? { t: DEFAULT_EDGE_LABEL_T, offset: 0 }
  )
}

export function resolveRenderedEdgeLabelPoint(params: {
  points: readonly FlowPoint[]
  defaultX: number
  defaultY: number
  position?: EdgeLabelPosition
}): {
  x: number
  y: number
  baseX: number
  baseY: number
  isCustom: boolean
} {
  const normalized = normalizeEdgeLabelPosition(params.position)
  if (!normalized || params.points.length < 2) {
    return {
      x: params.defaultX,
      y: params.defaultY,
      baseX: params.defaultX,
      baseY: params.defaultY,
      isCustom: false,
    }
  }
  const evaluated = evaluateEdgeLabelPosition(params.points, normalized)
  return {
    x: evaluated.x,
    y: evaluated.y,
    baseX: evaluated.baseX,
    baseY: evaluated.baseY,
    isCustom: true,
  }
}
