import { Position } from '@xyflow/react'
import {
  computeOrthogonalLayout,
  ORTHOGONAL_STUB,
  simplifyOrthogonalPoints,
  type FlowPoint,
  type OrthogonalLayoutParams,
} from './orthogonalGeometry'

export type ObstacleRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ObstacleRouteResult = {
  points: FlowPoint[]
  blocked: boolean
}

type DirectionIndex = 0 | 1 | 2 | 3 // 0: +x, 1: -x, 2: +y, 3: -y

type RoutingPass = {
  clearance: number
  stub: number
}

type HeapNode = {
  state: number
  ix: number
  iy: number
  dir: DirectionIndex
  g: number
  f: number
  bends: number
}

const EPS = 0.5
const REAL_INSET = 0.5
const EXPANDED_INSET = 0.05
const BEND_PENALTY = 40
const LOCAL_WINDOW_MARGIN = 220
const MAX_LOCAL_OBSTACLES = 40
const MAX_GRID_COORDS = 64
const MAX_ASTAR_EXPANSIONS = 2500
const NARROW_CORRIDOR_MAX_GAP = 32

const ROUTING_PASSES: readonly RoutingPass[] = [
  { clearance: 14, stub: ORTHOGONAL_STUB },
  { clearance: 4, stub: 12 },
  { clearance: 0.5, stub: 6 },
]

const DIR_DELTAS: readonly { dx: number; dy: number }[] = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
]

const OPPOSITE_DIR: readonly DirectionIndex[] = [1, 0, 3, 2]

function getDirectionVector(pos: Position): FlowPoint {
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

function positionToDirIndex(pos: Position): DirectionIndex {
  switch (pos) {
    case Position.Right:
      return 0
    case Position.Left:
      return 1
    case Position.Bottom:
      return 2
    case Position.Top:
      return 3
  }
}

function isValidObstacle(rect: ObstacleRect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  )
}

function expandRect(rect: ObstacleRect, margin: number): ObstacleRect {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    width: rect.width + margin * 2,
    height: rect.height + margin * 2,
  }
}

/**
 * Teste geométrico Liang-Barsky de interseção entre o segmento AB e o retângulo,
 * encolhendo as bordas por `inset` para ignorar apenas tangência exata.
 */
function segmentIntersectsRect(a: FlowPoint, b: FlowPoint, rect: ObstacleRect, inset: number): boolean {
  const left = rect.x + inset
  const right = rect.x + rect.width - inset
  const top = rect.y + inset
  const bottom = rect.y + rect.height - inset

  if (right <= left || bottom <= top) {
    return false
  }

  const dx = b.x - a.x
  const dy = b.y - a.y

  let t0 = 0
  let t1 = 1
  const p = [-dx, dx, -dy, dy]
  const q = [a.x - left, right - a.x, a.y - top, bottom - a.y]

  for (let i = 0; i < 4; i++) {
    const pi = p[i]
    const qi = q[i]
    if (pi === 0) {
      if (qi < 0) {
        return false
      }
    } else {
      const t = qi / pi
      if (pi < 0) {
        if (t > t1) return false
        if (t > t0) t0 = t
      } else {
        if (t < t0) return false
        if (t < t1) t1 = t
      }
    }
  }

  return t0 <= t1
}

function segmentIntersectsAny(
  a: FlowPoint,
  b: FlowPoint,
  rects: readonly ObstacleRect[],
  inset: number,
): boolean {
  for (let i = 0; i < rects.length; i++) {
    if (segmentIntersectsRect(a, b, rects[i], inset)) {
      return true
    }
  }
  return false
}

function findCrossedObstacles(
  points: readonly FlowPoint[],
  obstacles: readonly ObstacleRect[],
  inset: number,
): ObstacleRect[] {
  const crossed: ObstacleRect[] = []
  if (points.length < 2) {
    return crossed
  }

  for (let o = 0; o < obstacles.length; o++) {
    const rect = obstacles[o]
    for (let i = 0; i < points.length - 1; i++) {
      if (segmentIntersectsRect(points[i], points[i + 1], rect, inset)) {
        crossed.push(rect)
        break
      }
    }
  }

  return crossed
}

function filterLocalObstacles(
  source: FlowPoint,
  target: FlowPoint,
  obstacles: readonly ObstacleRect[],
  extraObstacles: readonly ObstacleRect[] = [],
): ObstacleRect[] {
  let minX = Math.min(source.x, target.x) - LOCAL_WINDOW_MARGIN
  let maxX = Math.max(source.x, target.x) + LOCAL_WINDOW_MARGIN
  let minY = Math.min(source.y, target.y) - LOCAL_WINDOW_MARGIN
  let maxY = Math.max(source.y, target.y) + LOCAL_WINDOW_MARGIN

  for (const rect of extraObstacles) {
    minX = Math.min(minX, rect.x - LOCAL_WINDOW_MARGIN * 0.5)
    maxX = Math.max(maxX, rect.x + rect.width + LOCAL_WINDOW_MARGIN * 0.5)
    minY = Math.min(minY, rect.y - LOCAL_WINDOW_MARGIN * 0.5)
    maxY = Math.max(maxY, rect.y + rect.height + LOCAL_WINDOW_MARGIN * 0.5)
  }

  const nearby: ObstacleRect[] = []
  for (let i = 0; i < obstacles.length; i++) {
    const rect = obstacles[i]
    if (
      rect.x + rect.width >= minX &&
      rect.x <= maxX &&
      rect.y + rect.height >= minY &&
      rect.y <= maxY
    ) {
      nearby.push(rect)
    }
  }

  if (nearby.length <= MAX_LOCAL_OBSTACLES) {
    return nearby
  }

  const midX = (source.x + target.x) / 2
  const midY = (source.y + target.y) / 2

  return [...nearby]
    .sort((a, b) => {
      const da = Math.hypot(a.x + a.width / 2 - midX, a.y + a.height / 2 - midY)
      const db = Math.hypot(b.x + b.width / 2 - midX, b.y + b.height / 2 - midY)
      if (Math.abs(da - db) > EPS) return da - db
      if (a.x !== b.x) return a.x - b.x
      return a.y - b.y
    })
    .slice(0, MAX_LOCAL_OBSTACLES)
}

function buildAxisCoordinates(
  rawValues: readonly number[],
  mandatoryValues: readonly number[],
): number[] {
  const sorted = [...rawValues, ...mandatoryValues]
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b)

  const deduped: number[] = []
  for (let i = 0; i < sorted.length; i++) {
    const val = sorted[i]
    const prev = deduped[deduped.length - 1]
    if (prev === undefined || Math.abs(val - prev) > EPS) {
      deduped.push(val)
    }
  }

  // Garante presença exata dos valores obrigatórios (stubs e limites externos)
  for (const req of mandatoryValues) {
    if (!Number.isFinite(req)) continue
    let found = false
    for (let i = 0; i < deduped.length; i++) {
      if (Math.abs(deduped[i] - req) <= EPS) {
        deduped[i] = req
        found = true
        break
      }
    }
    if (!found) {
      deduped.push(req)
    }
  }

  deduped.sort((a, b) => a - b)

  if (deduped.length <= MAX_GRID_COORDS) {
    return deduped
  }

  // Redução determinística preservando obrigatórios e amostrando o restante
  const mandatorySet = new Set(mandatoryValues)
  const kept: number[] = []
  const optional: number[] = []

  for (const v of deduped) {
    if (mandatorySet.has(v)) {
      kept.push(v)
    } else {
      optional.push(v)
    }
  }

  const budget = Math.max(0, MAX_GRID_COORDS - kept.length)
  if (budget > 0 && optional.length > 0) {
    const step = optional.length / budget
    for (let i = 0; i < budget; i++) {
      const idx = Math.min(optional.length - 1, Math.floor(i * step))
      kept.push(optional[idx])
    }
  }

  return kept.sort((a, b) => a - b)
}

function findCoordinateIndex(coords: readonly number[], target: number): number {
  let bestIndex = 0
  let bestDiff = Infinity
  for (let i = 0; i < coords.length; i++) {
    const diff = Math.abs(coords[i] - target)
    if (diff < bestDiff) {
      bestDiff = diff
      bestIndex = i
    }
  }
  return bestIndex
}

function compareHeapNodes(a: HeapNode, b: HeapNode): number {
  if (Math.abs(a.f - b.f) > 1e-6) return a.f - b.f
  if (Math.abs(a.g - b.g) > 1e-6) return a.g - b.g
  if (a.bends !== b.bends) return a.bends - b.bends
  if (a.iy !== b.iy) return a.iy - b.iy
  if (a.ix !== b.ix) return a.ix - b.ix
  return a.dir - b.dir
}

class MinHeap {
  private readonly items: HeapNode[] = []

  get size(): number {
    return this.items.length
  }

  push(node: HeapNode): void {
    this.items.push(node)
    let idx = this.items.length - 1
    while (idx > 0) {
      const parent = (idx - 1) >> 1
      if (compareHeapNodes(this.items[idx], this.items[parent]) < 0) {
        const tmp = this.items[parent]
        this.items[parent] = this.items[idx]
        this.items[idx] = tmp
        idx = parent
      } else {
        break
      }
    }
  }

  pop(): HeapNode | undefined {
    if (this.items.length === 0) {
      return undefined
    }
    const top = this.items[0]
    const last = this.items.pop()
    if (this.items.length > 0 && last !== undefined) {
      this.items[0] = last
      let idx = 0
      const len = this.items.length
      while (true) {
        const left = idx * 2 + 1
        const right = left + 1
        let smallest = idx

        if (left < len && compareHeapNodes(this.items[left], this.items[smallest]) < 0) {
          smallest = left
        }
        if (right < len && compareHeapNodes(this.items[right], this.items[smallest]) < 0) {
          smallest = right
        }
        if (smallest === idx) {
          break
        }
        const tmp = this.items[idx]
        this.items[idx] = this.items[smallest]
        this.items[smallest] = tmp
        idx = smallest
      }
    }
    return top
  }
}

function searchOrthogonalGrid(
  source: FlowPoint,
  target: FlowPoint,
  sourcePosition: Position,
  targetPosition: Position,
  localObstacles: readonly ObstacleRect[],
  pass: RoutingPass,
): FlowPoint[] | null {
  const sDir = getDirectionVector(sourcePosition)
  const tDir = getDirectionVector(targetPosition)
  const sStub: FlowPoint = {
    x: source.x + sDir.x * pass.stub,
    y: source.y + sDir.y * pass.stub,
  }
  const tStub: FlowPoint = {
    x: target.x + tDir.x * pass.stub,
    y: target.y + tDir.y * pass.stub,
  }

  // Valida que os stubs de extremidade não atravessam obstáculos reais
  if (
    segmentIntersectsAny(source, sStub, localObstacles, REAL_INSET) ||
    segmentIntersectsAny(tStub, target, localObstacles, REAL_INSET)
  ) {
    return null
  }

  const expandedObstacles = localObstacles.map((rect) => expandRect(rect, pass.clearance))

  let outerMinX = Math.min(source.x, target.x, sStub.x, tStub.x)
  let outerMaxX = Math.max(source.x, target.x, sStub.x, tStub.x)
  let outerMinY = Math.min(source.y, target.y, sStub.y, tStub.y)
  let outerMaxY = Math.max(source.y, target.y, sStub.y, tStub.y)

  const rawXs: number[] = [(sStub.x + tStub.x) / 2]
  const rawYs: number[] = [(sStub.y + tStub.y) / 2]

  for (let i = 0; i < expandedObstacles.length; i++) {
    const rect = expandedObstacles[i]
    const left = rect.x
    const right = rect.x + rect.width
    const top = rect.y
    const bottom = rect.y + rect.height

    rawXs.push(left, right)
    rawYs.push(top, bottom)

    if (left < outerMinX) outerMinX = left
    if (right > outerMaxX) outerMaxX = right
    if (top < outerMinY) outerMinY = top
    if (bottom > outerMaxY) outerMaxY = bottom
  }

  // Em passes estreitos, inclui linhas centrais de corredores entre obstáculos adjacentes
  if (pass.clearance <= 4 && localObstacles.length >= 2) {
    for (let i = 0; i < localObstacles.length; i++) {
      const a = localObstacles[i]
      const aRight = a.x + a.width
      const aBottom = a.y + a.height
      for (let j = i + 1; j < localObstacles.length; j++) {
        const b = localObstacles[j]
        const bRight = b.x + b.width
        const bBottom = b.y + b.height

        const gapX1 = b.x - aRight
        if (gapX1 > 0 && gapX1 <= NARROW_CORRIDOR_MAX_GAP) {
          rawXs.push((aRight + b.x) / 2)
        }
        const gapX2 = a.x - bRight
        if (gapX2 > 0 && gapX2 <= NARROW_CORRIDOR_MAX_GAP) {
          rawXs.push((bRight + a.x) / 2)
        }

        const gapY1 = b.y - aBottom
        if (gapY1 > 0 && gapY1 <= NARROW_CORRIDOR_MAX_GAP) {
          rawYs.push((aBottom + b.y) / 2)
        }
        const gapY2 = a.y - bBottom
        if (gapY2 > 0 && gapY2 <= NARROW_CORRIDOR_MAX_GAP) {
          rawYs.push((bBottom + a.y) / 2)
        }
      }
    }
  }

  const outerPad = Math.max(pass.clearance, ORTHOGONAL_STUB)
  const mandatoryXs = [sStub.x, tStub.x, outerMinX - outerPad, outerMaxX + outerPad]
  const mandatoryYs = [sStub.y, tStub.y, outerMinY - outerPad, outerMaxY + outerPad]

  const xs = buildAxisCoordinates(rawXs, mandatoryXs)
  const ys = buildAxisCoordinates(rawYs, mandatoryYs)

  const nx = xs.length
  const ny = ys.length
  const sIx = findCoordinateIndex(xs, sStub.x)
  const sIy = findCoordinateIndex(ys, sStub.y)
  const tIx = findCoordinateIndex(xs, tStub.x)
  const tIy = findCoordinateIndex(ys, tStub.y)

  const startDir = positionToDirIndex(sourcePosition)
  const forbiddenGoalDir = positionToDirIndex(targetPosition)

  const totalStates = nx * ny * 4
  const bestG = new Float64Array(totalStates)
  bestG.fill(Infinity)
  const parentState = new Int32Array(totalStates)
  parentState.fill(-1)
  const closed = new Uint8Array(totalStates)

  const encodeState = (ix: number, iy: number, dir: DirectionIndex): number =>
    (iy * nx + ix) * 4 + dir

  const startState = encodeState(sIx, sIy, startDir)
  bestG[startState] = 0

  const goalX = xs[tIx]
  const goalY = ys[tIy]

  const open = new MinHeap()
  open.push({
    state: startState,
    ix: sIx,
    iy: sIy,
    dir: startDir,
    g: 0,
    f: Math.abs(xs[sIx] - goalX) + Math.abs(ys[sIy] - goalY),
    bends: 0,
  })

  let expansions = 0
  let reachedState = -1

  while (open.size > 0 && expansions < MAX_ASTAR_EXPANSIONS) {
    const curr = open.pop()
    if (!curr) {
      break
    }
    if (closed[curr.state] === 1) {
      continue
    }
    closed[curr.state] = 1
    expansions++

    if (curr.ix === tIx && curr.iy === tIy && curr.dir !== forbiddenGoalDir) {
      reachedState = curr.state
      break
    }

    const fromPt: FlowPoint = { x: xs[curr.ix], y: ys[curr.iy] }
    const opposite = OPPOSITE_DIR[curr.dir]

    for (let d = 0 as DirectionIndex; d < 4; d = (d + 1) as DirectionIndex) {
      if (d === opposite) {
        continue
      }

      const delta = DIR_DELTAS[d]
      const nextIx = curr.ix + delta.dx
      const nextIy = curr.iy + delta.dy

      if (nextIx < 0 || nextIx >= nx || nextIy < 0 || nextIy >= ny) {
        continue
      }

      const nextState = encodeState(nextIx, nextIy, d)
      if (closed[nextState] === 1) {
        continue
      }

      const toPt: FlowPoint = { x: xs[nextIx], y: ys[nextIy] }

      if (segmentIntersectsAny(fromPt, toPt, expandedObstacles, EXPANDED_INSET)) {
        continue
      }

      const stepDist = Math.abs(toPt.x - fromPt.x) + Math.abs(toPt.y - fromPt.y)
      const turned = d !== curr.dir
      const nextG = curr.g + stepDist + (turned ? BEND_PENALTY : 0)

      if (nextG + 1e-6 < bestG[nextState]) {
        bestG[nextState] = nextG
        parentState[nextState] = curr.state
        const h = Math.abs(toPt.x - goalX) + Math.abs(toPt.y - goalY)
        open.push({
          state: nextState,
          ix: nextIx,
          iy: nextIy,
          dir: d,
          g: nextG,
          f: nextG + h,
          bends: curr.bends + (turned ? 1 : 0),
        })
      }
    }
  }

  if (reachedState === -1) {
    return null
  }

  const gridPoints: FlowPoint[] = []
  let cursor = reachedState
  while (cursor !== -1) {
    const cell = cursor >> 2
    const ix = cell % nx
    const iy = Math.floor(cell / nx)
    gridPoints.push({ x: xs[ix], y: ys[iy] })
    cursor = parentState[cursor]
  }
  gridPoints.reverse()

  const candidate = simplifyOrthogonalPoints([source, ...gridPoints, target])

  if (findCrossedObstacles(candidate, localObstacles, REAL_INSET).length > 0) {
    return null
  }

  return candidate
}

/**
 * Calcula uma rota ortogonal automática desviando de obstáculos locais.
 * Preserva o traçado automático original quando não há cruzamentos,
 * mantém os stubs de saída/entrada nos lados configurados e aplica
 * fallback determinístico limitado com `blocked: true` quando não há passagem livre.
 */
export function routeAroundObstacles(
  params: OrthogonalLayoutParams,
  obstacles: ObstacleRect[],
): ObstacleRouteResult {
  const baseLayout = computeOrthogonalLayout(params)

  // Rotas manuais são preservadas sem interferência do desvio automático
  if (params.route) {
    return {
      points: baseLayout.points,
      blocked: false,
    }
  }

  const validObstacles = obstacles.filter(isValidObstacle)
  if (validObstacles.length === 0) {
    return {
      points: baseLayout.points,
      blocked: false,
    }
  }

  const baseCrossings = findCrossedObstacles(baseLayout.points, validObstacles, REAL_INSET)
  if (baseCrossings.length === 0) {
    return {
      points: baseLayout.points,
      blocked: false,
    }
  }

  const source: FlowPoint = { x: params.sourceX, y: params.sourceY }
  const target: FlowPoint = { x: params.targetX, y: params.targetY }

  let extraObstacles: ObstacleRect[] = baseCrossings

  // Até duas tentativas para incorporar obstáculos extras encontrados em desvios amplos
  for (let attempt = 0; attempt < 2; attempt++) {
    const localObstacles = filterLocalObstacles(source, target, validObstacles, extraObstacles)

    for (let p = 0; p < ROUTING_PASSES.length; p++) {
      const candidate = searchOrthogonalGrid(
        source,
        target,
        params.sourcePosition,
        params.targetPosition,
        localObstacles,
        ROUTING_PASSES[p],
      )

      if (!candidate) {
        continue
      }

      const outerCrossings = findCrossedObstacles(candidate, validObstacles, REAL_INSET)
      if (outerCrossings.length === 0) {
        return {
          points: candidate,
          blocked: false,
        }
      }

      // Um desvio amplo tocou um obstáculo fora da janela inicial: inclui e recalcula
      extraObstacles = [...extraObstacles, ...outerCrossings]
      break
    }
  }

  return {
    points: baseLayout.points,
    blocked: true,
  }
}
