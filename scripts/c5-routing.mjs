import { computeOrthogonalLayout } from '../src/features/board/edges/orthogonalGeometry.ts'
import { statSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { getSmoothStepPath, Position } from '@xyflow/react'

/**
 * Benchmark isolado e offline para a prova de decisão de roteamento do C5/C6.
 * Compara também a rota ortogonal nativa do Nexora (computeOrthogonalLayout).
 * 1. Cálculo atual do React Flow (`getSmoothStepPath` com `borderRadius: 0`)
 * 2. Extensão local simples de desvio ortogonal (`local-detour`)
 * 3. Roteamento ortogonal incremental em WebAssembly (`libavoid-js` 0.5.0)
 *
 * Não utiliza dados reais de projetos nem faz acesso à rede.
 * Saída exclusiva em JSON no stdout.
 */

const SCALES = [100, 500, 1000]
const MOVEMENT_STEPS = 5

const ORTHOGONAL_STUB = 20
const LOCAL_CLEARANCE = 14
const LIBAVOID_BUFFER = 12
const LIBAVOID_NUDGE = 4
const EPS = 0.5

const LIBAVOID_MODULE_URL = new URL(
  '../.c5-lab/node_modules/libavoid-js/dist/index-node.mjs',
  import.meta.url,
)
const LIBAVOID_WASM_URL = new URL(
  '../.c5-lab/node_modules/libavoid-js/dist/libavoid.wasm',
  import.meta.url,
)

function round(value, digits = 3) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function bytesToMb(bytes) {
  return round(bytes / (1024 * 1024), 3)
}

function snapshotMemoryMb() {
  const mem = process.memoryUsage()
  return {
    rss: bytesToMb(mem.rss),
    heapUsed: bytesToMb(mem.heapUsed),
    external: bytesToMb(mem.external),
  }
}

function median(values) {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2
}

function max(values) {
  if (values.length === 0) {
    return 0
  }
  let best = values[0]
  for (let i = 1; i < values.length; i++) {
    if (values[i] > best) {
      best = values[i]
    }
  }
  return best
}

function cloneCards(cards) {
  return cards.map((card) => ({ ...card }))
}

/**
 * Gera cartões de fundo fora do corredor ativo (y >= 1200) em grade espaçada,
 * evitando aglomeração ou sobreposição que distorça o grafo de visibilidade.
 */
function generateBackgroundCards(count) {
  const cards = []
  const cols = 25
  const width = 180
  const height = 90
  const stepX = 280
  const stepY = 180
  const startX = 0
  const startY = 1200

  for (let i = 0; i < count; i++) {
    const col = i % cols
    const row = Math.floor(i / cols)
    cards.push({
      id: `bg-${i + 1}`,
      role: 'background',
      x: startX + col * stepX,
      y: startY + row * stepY,
      width,
      height,
    })
  }
  return cards
}

/**
 * Define as 6 cenas sintéticas previstas na prova de decisão antes de C6.
 * Cada cena possui uma conexão ativa entre `source` (face direita) e `target` (face esquerda)
 * e uma sequência determinística de 5 passos de movimento.
 */
function createSceneDefinitions() {
  const baseSource = { id: 'source', role: 'source', x: 80, y: 240, width: 200, height: 100 }
  const baseTarget = { id: 'target', role: 'target', x: 820, y: 240, width: 200, height: 100 }

  return [
    {
      id: 'zero-obstaculos',
      label: 'Zero obstáculos',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'target', dx: 24, dy: 20 },
      ]),
    },
    {
      id: 'um-obstaculo',
      label: 'Um obstáculo',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
        { id: 'obs-1', role: 'obstacle', x: 450, y: 230, width: 200, height: 120 },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'obs-1', dx: 0, dy: 24 },
      ]),
    },
    {
      id: 'dois-obstaculos',
      label: 'Dois obstáculos',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
        { id: 'obs-1', role: 'obstacle', x: 360, y: 210, width: 170, height: 110 },
        { id: 'obs-2', role: 'obstacle', x: 590, y: 260, width: 170, height: 110 },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'obs-2', dx: -10, dy: -22 },
      ]),
    },
    {
      id: 'corredor-sem-saida',
      label: 'Corredor sem saída',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
        // Três obstáculos formando um bolsão em U fechado à direita
        { id: 'parede-topo', role: 'obstacle', x: 360, y: 136, width: 340, height: 70 },
        { id: 'parede-base', role: 'obstacle', x: 360, y: 374, width: 340, height: 70 },
        { id: 'parede-fundo', role: 'obstacle', x: 640, y: 210, width: 60, height: 160 },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'target', dx: 0, dy: 24 },
      ]),
    },
    {
      id: 'cartoes-sobrepostos',
      label: 'Cartões sobrepostos',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
        { id: 'obs-a', role: 'obstacle', x: 420, y: 210, width: 200, height: 110 },
        { id: 'obs-b', role: 'obstacle', x: 520, y: 260, width: 200, height: 110 },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'obs-b', dx: 16, dy: 14 },
      ]),
    },
    {
      id: 'grupo-em-movimento',
      label: 'Grupo em movimento',
      activeCards: [
        { ...baseSource },
        { ...baseTarget },
        { id: 'grp-1', role: 'obstacle', x: 420, y: 170, width: 180, height: 90 },
        { id: 'grp-2', role: 'obstacle', x: 420, y: 280, width: 180, height: 90 },
        { id: 'grp-3', role: 'obstacle', x: 620, y: 225, width: 160, height: 90 },
      ],
      steps: Array.from({ length: MOVEMENT_STEPS }, () => [
        { id: 'grp-1', dx: 0, dy: 26 },
        { id: 'grp-2', dx: 0, dy: 26 },
        { id: 'grp-3', dx: 0, dy: 26 },
      ]),
    },
  ]
}

function buildSceneCards(scene, scale) {
  const active = cloneCards(scene.activeCards)
  const bgCount = Math.max(0, scale - active.length)
  const background = generateBackgroundCards(bgCount)
  return {
    allCards: [...active, ...background],
    activeCount: active.length,
    backgroundCount: background.length,
  }
}

function getEndpoints(cardsById) {
  const source = cardsById.get('source')
  const target = cardsById.get('target')
  return {
    sourceX: source.x + source.width,
    sourceY: source.y + source.height / 2,
    targetX: target.x,
    targetY: target.y + target.height / 2,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
  }
}

function applyStepMoves(cardsById, moves) {
  let maxMoveMagnitude = 0
  for (const move of moves) {
    const card = cardsById.get(move.id)
    if (!card) {
      continue
    }
    card.x += move.dx
    card.y += move.dy
    const mag = Math.hypot(move.dx, move.dy)
    if (mag > maxMoveMagnitude) {
      maxMoveMagnitude = mag
    }
  }
  return maxMoveMagnitude
}

/**
 * Simplifica uma polilinha removendo pontos consecutivos duplicados ou colineares.
 */
function simplifyPoints(rawPoints) {
  const deduped = []
  for (const pt of rawPoints) {
    const prev = deduped[deduped.length - 1]
    if (!prev || Math.abs(prev.x - pt.x) > EPS || Math.abs(prev.y - pt.y) > EPS) {
      deduped.push({ x: pt.x, y: pt.y })
    }
  }
  if (deduped.length <= 2) {
    return deduped
  }
  const simplified = [deduped[0]]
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

/**
 * Converte o caminho SVG gerado por `getSmoothStepPath(..., borderRadius: 0)` em pontos.
 */
function parseSvgPathPoints(svgPath) {
  const points = []
  const tokenRegex = /([MLHVQ])|(-?\d*\.?\d+(?:e[-+]?\d+)?)/gi
  let cmd = null
  const nums = []

  const flush = () => {
    if (!cmd) {
      return
    }
    const upper = cmd.toUpperCase()
    if (upper === 'M' || upper === 'L') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        points.push({ x: nums[i], y: nums[i + 1] })
      }
    } else if (upper === 'H') {
      const lastY = points.length > 0 ? points[points.length - 1].y : 0
      for (const x of nums) {
        points.push({ x, y: lastY })
      }
    } else if (upper === 'V') {
      const lastX = points.length > 0 ? points[points.length - 1].x : 0
      for (const y of nums) {
        points.push({ x: lastX, y })
      }
    } else if (upper === 'Q') {
      for (let i = 0; i + 3 < nums.length; i += 4) {
        points.push({ x: nums[i + 2], y: nums[i + 3] })
      }
    }
    nums.length = 0
  }

  let match
  while ((match = tokenRegex.exec(svgPath)) !== null) {
    if (match[1]) {
      flush()
      cmd = match[1]
    } else if (match[2]) {
      nums.push(Number(match[2]))
    }
  }
  flush()
  return simplifyPoints(points)
}

/**
 * Teste geométrico de interseção entre segmento AB e retângulo (Liang-Barsky),
 * encolhendo o retângulo em `inset` para ignorar apenas tangência exata de borda.
 */
function segmentIntersectsRect(a, b, rect, inset = 0.5) {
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
    if (p[i] === 0) {
      if (q[i] < 0) {
        return false
      }
    } else {
      const t = q[i] / p[i]
      if (p[i] < 0) {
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

function polylineIntersectsRect(points, rect, inset = 0.5) {
  for (let i = 0; i < points.length - 1; i++) {
    if (segmentIntersectsRect(points[i], points[i + 1], rect, inset)) {
      return true
    }
  }
  return false
}

/**
 * Conta quantos cartões obstáculo (excluindo origem e destino) são atravessados pela rota.
 */
function countObstacleCrossings(points, allCards) {
  if (points.length < 2) {
    return 0
  }
  let crossings = 0
  for (const card of allCards) {
    if (card.id === 'source' || card.id === 'target') {
      continue
    }
    if (polylineIntersectsRect(points, card, 0.5)) {
      crossings++
    }
  }
  return crossings
}

function polylineLength(points) {
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
  }
  return total
}

function samplePolyline(points, sampleCount = 20) {
  if (points.length === 0) {
    return []
  }
  if (points.length === 1) {
    return Array.from({ length: sampleCount + 1 }, () => ({ ...points[0] }))
  }
  const lengths = [0]
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
    lengths.push(total)
  }
  if (total <= 1e-6) {
    return Array.from({ length: sampleCount + 1 }, () => ({ ...points[0] }))
  }

  const samples = []
  let segIndex = 0
  for (let k = 0; k <= sampleCount; k++) {
    const targetDist = (total * k) / sampleCount
    while (segIndex < lengths.length - 2 && lengths[segIndex + 1] < targetDist) {
      segIndex++
    }
    const segStart = lengths[segIndex]
    const segEnd = lengths[segIndex + 1]
    const span = segEnd - segStart
    const ratio = span > 1e-6 ? (targetDist - segStart) / span : 0
    const a = points[segIndex]
    const b = points[segIndex + 1]
    samples.push({
      x: a.x + (b.x - a.x) * ratio,
      y: a.y + (b.y - a.y) * ratio,
    })
  }
  return samples
}

/**
 * Avalia se houve mudança brusca entre duas rotas consecutivas após um passo de movimento.
 */
function evaluateRouteTransition(prevPoints, currPoints, moveMagnitude) {
  const prevSamples = samplePolyline(prevPoints, 20)
  const currSamples = samplePolyline(currPoints, 20)
  let maxShift = 0
  let sumShift = 0
  const count = Math.min(prevSamples.length, currSamples.length)

  for (let i = 0; i < count; i++) {
    const dist = Math.hypot(
      currSamples[i].x - prevSamples[i].x,
      currSamples[i].y - prevSamples[i].y,
    )
    if (dist > maxShift) {
      maxShift = dist
    }
    sumShift += dist
  }

  const meanShift = count > 0 ? sumShift / count : 0
  const lengthDelta = Math.abs(polylineLength(currPoints) - polylineLength(prevPoints))
  const bendDelta = Math.abs(Math.max(0, currPoints.length - 2) - Math.max(0, prevPoints.length - 2))

  const abrupt =
    maxShift > Math.max(80, moveMagnitude * 3.5) ||
    lengthDelta > Math.max(120, moveMagnitude * 4) ||
    (bendDelta >= 2 && meanShift > Math.max(45, moveMagnitude * 2))

  return {
    abrupt,
    maxShift: round(maxShift, 2),
  }
}

/* ============================================================================
 * Roteador 1: React Flow atual (`getSmoothStepPath` com `borderRadius: 0`)
 * ========================================================================== */

function routeWithReactFlow(endpoints) {
  const [svgPath] = getSmoothStepPath({
    sourceX: endpoints.sourceX,
    sourceY: endpoints.sourceY,
    sourcePosition: endpoints.sourcePosition,
    targetX: endpoints.targetX,
    targetY: endpoints.targetY,
    targetPosition: endpoints.targetPosition,
    borderRadius: 0,
    offset: ORTHOGONAL_STUB,
  })
  return parseSvgPathPoints(svgPath)
}

/* ============================================================================
 * Roteador 2: Extensão local simples de desvio ortogonal (`local-detour`)
 * ========================================================================== */

function expandRect(rect, margin) {
  return {
    x: rect.x - margin,
    y: rect.y - margin,
    width: rect.width + margin * 2,
    height: rect.height + margin * 2,
  }
}

function buildDirectOrthogonal(endpoints) {
  const { sourceX, sourceY, targetX, targetY } = endpoints
  const sStubX = sourceX + ORTHOGONAL_STUB
  const tStubX = targetX - ORTHOGONAL_STUB
  if (tStubX >= sStubX) {
    if (Math.abs(targetY - sourceY) <= EPS) {
      return simplifyPoints([
        { x: sourceX, y: sourceY },
        { x: targetX, y: targetY },
      ])
    }
    const midX = (sourceX + targetX) / 2
    return simplifyPoints([
      { x: sourceX, y: sourceY },
      { x: midX, y: sourceY },
      { x: midX, y: targetY },
      { x: targetX, y: targetY },
    ])
  }
  const midY = (sourceY + targetY) / 2
  return simplifyPoints([
    { x: sourceX, y: sourceY },
    { x: sStubX, y: sourceY },
    { x: sStubX, y: midY },
    { x: tStubX, y: midY },
    { x: tStubX, y: targetY },
    { x: targetX, y: targetY },
  ])
}

/**
 * Desvio local simples: filtra apenas obstáculos próximos ao corredor,
 * tenta rota direta e, se houver bloqueio, avalia candidatos ortogonais simples
 * contornando por cima/baixo do bloco ou por canais intermediários entre obstáculos.
 */
function routeWithLocalDetour(endpoints, allCards) {
  const { sourceX, sourceY, targetX, targetY } = endpoints
  const sStubX = sourceX + ORTHOGONAL_STUB
  const tStubX = targetX - ORTHOGONAL_STUB

  const windowMargin = 220
  const minX = Math.min(sourceX, targetX) - windowMargin
  const maxX = Math.max(sourceX, targetX) + windowMargin
  const minY = Math.min(sourceY, targetY) - windowMargin
  const maxY = Math.max(sourceY, targetY) + windowMargin

  const nearbyObstacles = []
  for (const card of allCards) {
    if (card.id === 'source' || card.id === 'target') {
      continue
    }
    if (
      card.x + card.width >= minX &&
      card.x <= maxX &&
      card.y + card.height >= minY &&
      card.y <= maxY
    ) {
      nearbyObstacles.push(card)
    }
  }

  const direct = buildDirectOrthogonal(endpoints)
  if (nearbyObstacles.length === 0) {
    return direct
  }

  const directCrossings = countObstacleCrossings(direct, nearbyObstacles)
  if (directCrossings === 0) {
    return direct
  }

  const candidates = [direct]
  const expanded = nearbyObstacles.map((o) => expandRect(o, LOCAL_CLEARANCE))

  // Bounding box unido dos obstáculos na janela ativa
  let unionTop = Infinity
  let unionBottom = -Infinity
  let unionLeft = Infinity
  let unionRight = -Infinity
  for (const rect of expanded) {
    if (rect.y < unionTop) unionTop = rect.y
    if (rect.y + rect.height > unionBottom) unionBottom = rect.y + rect.height
    if (rect.x < unionLeft) unionLeft = rect.x
    if (rect.x + rect.width > unionRight) unionRight = rect.x + rect.width
  }

  const entryXs = [sStubX, Math.min(sStubX, unionLeft)]
  const exitXs = [tStubX, Math.max(tStubX, unionRight)]
  const detourYs = new Set([unionTop, unionBottom])

  for (const rect of expanded) {
    detourYs.add(rect.y)
    detourYs.add(rect.y + rect.height)
  }

  // Candidatos de desvio simples em U (por cima ou por baixo)
  for (const ex of entryXs) {
    for (const tx of exitXs) {
      for (const y of detourYs) {
        candidates.push(
          simplifyPoints([
            { x: sourceX, y: sourceY },
            { x: ex, y: sourceY },
            { x: ex, y },
            { x: tx, y },
            { x: tx, y: targetY },
            { x: targetX, y: targetY },
          ]),
        )
      }
    }
  }

  // Candidatos de 2 lances (chicane) para dois obstáculos escalonados
  if (expanded.length >= 2 && expanded.length <= 6) {
    const channelXs = new Set([Math.round((sourceX + targetX) / 2)])
    for (const rect of expanded) {
      channelXs.add(rect.x)
      channelXs.add(rect.x + rect.width)
    }
    const yList = [...detourYs]
    for (const midX of channelXs) {
      if (midX <= sStubX || midX >= tStubX) {
        continue
      }
      for (const y1 of yList) {
        for (const y2 of yList) {
          if (Math.abs(y1 - y2) <= EPS) {
            continue
          }
          candidates.push(
            simplifyPoints([
              { x: sourceX, y: sourceY },
              { x: sStubX, y: sourceY },
              { x: sStubX, y: y1 },
              { x: midX, y: y1 },
              { x: midX, y: y2 },
              { x: tStubX, y: y2 },
              { x: tStubX, y: targetY },
              { x: targetX, y: targetY },
            ]),
          )
        }
      }
    }
  }

  let bestPoints = direct
  let bestScore = Infinity

  for (const pts of candidates) {
    const crossings = countObstacleCrossings(pts, nearbyObstacles)
    const length = polylineLength(pts)
    const bends = Math.max(0, pts.length - 2)
    const score = crossings * 1_000_000 + length + bends * 35
    if (score < bestScore) {
      bestScore = score
      bestPoints = pts
    }
  }

  return bestPoints
}

/* ============================================================================
 * Executores de benchmark por roteador
 * ========================================================================== */

function runJsRouterScenario(routerFn, scene, scale) {
  const { allCards } = buildSceneCards(scene, scale)
  const cardsById = new Map(allCards.map((card) => [card.id, card]))

  const memBefore = snapshotMemoryMb()
  let peakRssMb = memBefore.rss
  let peakHeapMb = memBefore.heapUsed

  const t0 = performance.now()
  let prevPoints = routerFn(getEndpoints(cardsById), allCards)
  const initialMs = performance.now() - t0

  const memAfterInit = snapshotMemoryMb()
  peakRssMb = Math.max(peakRssMb, memAfterInit.rss)
  peakHeapMb = Math.max(peakHeapMb, memAfterInit.heapUsed)

  const initialCrossings = countObstacleCrossings(prevPoints, allCards)
  const initialPointsCount = prevPoints.length

  const moveStepsMs = []
  let movementCrossingsTotal = 0
  let maxStepCrossings = 0
  let abruptChanges = 0
  let maxRouteShiftPx = 0

  for (const stepMoves of scene.steps) {
    const moveMagnitude = applyStepMoves(cardsById, stepMoves)

    const s0 = performance.now()
    const currPoints = routerFn(getEndpoints(cardsById), allCards)
    const dt = performance.now() - s0
    moveStepsMs.push(round(dt, 3))

    const stepCrossings = countObstacleCrossings(currPoints, allCards)
    movementCrossingsTotal += stepCrossings
    if (stepCrossings > maxStepCrossings) {
      maxStepCrossings = stepCrossings
    }

    const transition = evaluateRouteTransition(prevPoints, currPoints, moveMagnitude)
    if (transition.abrupt) {
      abruptChanges++
    }
    if (transition.maxShift > maxRouteShiftPx) {
      maxRouteShiftPx = transition.maxShift
    }

    prevPoints = currPoints

    const memStep = snapshotMemoryMb()
    peakRssMb = Math.max(peakRssMb, memStep.rss)
    peakHeapMb = Math.max(peakHeapMb, memStep.heapUsed)
  }

  const memEnd = snapshotMemoryMb()
  peakRssMb = Math.max(peakRssMb, memEnd.rss)
  peakHeapMb = Math.max(peakHeapMb, memEnd.heapUsed)

  return {
    initialMs: round(initialMs, 3),
    moveMedianMs: round(median(moveStepsMs), 3),
    moveMaxMs: round(max(moveStepsMs), 3),
    moveStepsMs,
    initialCrossings,
    movementCrossingsTotal,
    maxStepCrossings,
    totalCrossings: initialCrossings + movementCrossingsTotal,
    abruptChanges,
    maxRouteShiftPx: round(maxRouteShiftPx, 2),
    initialPointsCount,
    finalPointsCount: prevPoints.length,
    memory: {
      rssBeforeMb: memBefore.rss,
      rssPeakMb: round(peakRssMb, 3),
      heapUsedBeforeMb: memBefore.heapUsed,
      heapUsedPeakMb: round(peakHeapMb, 3),
      heapDeltaMb: round(memEnd.heapUsed - memBefore.heapUsed, 3),
    },
  }
}

function runLibavoidScenario(Avoid, scene, scale) {
  const { allCards } = buildSceneCards(scene, scale)
  const cardsById = new Map(allCards.map((card) => [card.id, card]))

  const memBefore = snapshotMemoryMb()
  let peakRssMb = memBefore.rss
  let peakHeapMb = memBefore.heapUsed

  const router = new Avoid.Router(Avoid.RouterFlag.OrthogonalRouting)
  try {
    const tInitStart = performance.now()
    router.setRoutingParameter(Avoid.RoutingParameter.shapeBufferDistance, LIBAVOID_BUFFER)
    router.setRoutingParameter(Avoid.RoutingParameter.idealNudgingDistance, LIBAVOID_NUDGE)
    router.setRoutingParameter(Avoid.RoutingParameter.segmentPenalty, 50)

    const shapeRefs = new Map()
    for (const card of allCards) {
      const shapeRef = router.addShape({
        x: card.x,
        y: card.y,
        width: card.width,
        height: card.height,
      })
      shapeRefs.set(card.id, shapeRef)
    }

    const sourceShape = shapeRefs.get('source')
    const targetShape = shapeRefs.get('target')

    sourceShape.addPin({
      classId: 1,
      x: 1,
      y: 0.5,
      directions: Avoid.ConnDirFlag.ConnDirRight,
    })
    targetShape.addPin({
      classId: 2,
      x: 0,
      y: 0.5,
      directions: Avoid.ConnDirFlag.ConnDirLeft,
    })

    const conn = router.addConnector(
      { shape: sourceShape, pin: 1 },
      { shape: targetShape, pin: 2 },
    )
    conn.setRoutingType(Avoid.ConnType.ConnType_Orthogonal)

    const tTxStart = performance.now()
    router.processTransaction()
    let prevPoints = simplifyPoints(
      conn.displayRoute().map((pt) => ({ x: pt.x, y: pt.y })),
    )
    const tInitEnd = performance.now()

    const setupMs = tTxStart - tInitStart
    const firstTransactionMs = tInitEnd - tTxStart
    const initialMs = tInitEnd - tInitStart

    const memAfterInit = snapshotMemoryMb()
    peakRssMb = Math.max(peakRssMb, memAfterInit.rss)
    peakHeapMb = Math.max(peakHeapMb, memAfterInit.heapUsed)

    const initialCrossings = countObstacleCrossings(prevPoints, allCards)
    const initialPointsCount = prevPoints.length

    let validRoutesCount = conn.hasValidRoute() ? 1 : 0
    let libavoidCrossingFlagsCount = conn.hasCrossingObstacles() ? 1 : 0

    const moveStepsMs = []
    let movementCrossingsTotal = 0
    let maxStepCrossings = 0
    let abruptChanges = 0
    let maxRouteShiftPx = 0

    for (const stepMoves of scene.steps) {
      const moveMagnitude = applyStepMoves(cardsById, stepMoves)

      const s0 = performance.now()
      for (const move of stepMoves) {
        const shapeRef = shapeRefs.get(move.id)
        if (shapeRef) {
          router.moveShape(shapeRef, move.dx, move.dy)
        }
      }
      router.processTransaction()
      const currPoints = simplifyPoints(
        conn.displayRoute().map((pt) => ({ x: pt.x, y: pt.y })),
      )
      const dt = performance.now() - s0
      moveStepsMs.push(round(dt, 3))

      if (conn.hasValidRoute()) {
        validRoutesCount++
      }
      if (conn.hasCrossingObstacles()) {
        libavoidCrossingFlagsCount++
      }

      const stepCrossings = countObstacleCrossings(currPoints, allCards)
      movementCrossingsTotal += stepCrossings
      if (stepCrossings > maxStepCrossings) {
        maxStepCrossings = stepCrossings
      }

      const transition = evaluateRouteTransition(prevPoints, currPoints, moveMagnitude)
      if (transition.abrupt) {
        abruptChanges++
      }
      if (transition.maxShift > maxRouteShiftPx) {
        maxRouteShiftPx = transition.maxShift
      }

      prevPoints = currPoints

      const memStep = snapshotMemoryMb()
      peakRssMb = Math.max(peakRssMb, memStep.rss)
      peakHeapMb = Math.max(peakHeapMb, memStep.heapUsed)
    }

    const memEnd = snapshotMemoryMb()
    peakRssMb = Math.max(peakRssMb, memEnd.rss)
    peakHeapMb = Math.max(peakHeapMb, memEnd.heapUsed)

    return {
      initialMs: round(initialMs, 3),
      setupMs: round(setupMs, 3),
      firstTransactionMs: round(firstTransactionMs, 3),
      moveMedianMs: round(median(moveStepsMs), 3),
      moveMaxMs: round(max(moveStepsMs), 3),
      moveStepsMs,
      initialCrossings,
      movementCrossingsTotal,
      maxStepCrossings,
      totalCrossings: initialCrossings + movementCrossingsTotal,
      abruptChanges,
      maxRouteShiftPx: round(maxRouteShiftPx, 2),
      initialPointsCount,
      finalPointsCount: prevPoints.length,
      validRoutesCount,
      libavoidCrossingFlagsCount,
      memory: {
        rssBeforeMb: memBefore.rss,
        rssPeakMb: round(peakRssMb, 3),
        heapUsedBeforeMb: memBefore.heapUsed,
        heapUsedPeakMb: round(peakHeapMb, 3),
        heapDeltaMb: round(memEnd.heapUsed - memBefore.heapUsed, 3),
      },
    }
  } finally {
    router.delete()
  }
}

function buildSummary(results, routerNames) {
  const summary = {}
  for (const routerName of routerNames) {
    summary[routerName] = {}
    for (const scale of SCALES) {
      const subset = results
        .filter((entry) => entry.scale === scale)
        .map((entry) => entry.routers[routerName])

      summary[routerName][String(scale)] = {
        totalCrossings: subset.reduce((acc, item) => acc + item.totalCrossings, 0),
        totalAbruptChanges: subset.reduce((acc, item) => acc + item.abruptChanges, 0),
        initialMsMedian: round(median(subset.map((item) => item.initialMs)), 3),
        initialMsMax: round(max(subset.map((item) => item.initialMs)), 3),
        moveMedianMsMedian: round(median(subset.map((item) => item.moveMedianMs)), 3),
        moveMaxMsMax: round(max(subset.map((item) => item.moveMaxMs)), 3),
        peakRssMb: round(max(subset.map((item) => item.memory.rssPeakMb)), 3),
      }
    }
  }
  return summary
}

async function main() {
  const wasmPath = fileURLToPath(LIBAVOID_WASM_URL)
  const wasmBytes = statSync(wasmPath).size

  const memBeforeLoad = snapshotMemoryMb()
  const loadStart = performance.now()
  const { AvoidLib } = await import(LIBAVOID_MODULE_URL.href)
  await AvoidLib.load()
  const Avoid = AvoidLib.getInstance()
  const coldLoadMs = performance.now() - loadStart
  const memAfterLoad = snapshotMemoryMb()

  const scenes = createSceneDefinitions()
  const routerNames = ['nexora-orthogonal', 'reactflow-smoothstep', 'local-detour', 'libavoid-orthogonal']
  const results = []

  for (const scale of SCALES) {
    for (const scene of scenes) {
      const { activeCount, backgroundCount } = buildSceneCards(scene, scale)

      const current = runJsRouterScenario(p => computeOrthogonalLayout(p).points, scene, scale)
      const rfMetrics = runJsRouterScenario(
        (endpoints) => routeWithReactFlow(endpoints),
        scene,
        scale,
      )
      const localMetrics = runJsRouterScenario(
        (endpoints, cards) => routeWithLocalDetour(endpoints, cards),
        scene,
        scale,
      )
      const libavoidMetrics = runLibavoidScenario(Avoid, scene, scale)

      results.push({
        scale,
        sceneId: scene.id,
        sceneLabel: scene.label,
        cardCount: scale,
        activeCardCount: activeCount,
        backgroundCardCount: backgroundCount,
        routers: {
          'nexora-orthogonal': current,
          'reactflow-smoothstep': rfMetrics,
          'local-detour': localMetrics,
          'libavoid-orthogonal': libavoidMetrics,
        },
      })
    }
  }

  const report = {
    meta: {
      benchmark: 'nexora-c5-routing',
      generatedAt: new Date().toISOString(),
      nodeVersion: process.version,
      platform: process.platform,
      scales: SCALES,
      movementSteps: MOVEMENT_STEPS,
      scenes: scenes.map((s) => s.id),
      routers: routerNames,
      libavoid: {
        modulePath: '.c5-lab/node_modules/libavoid-js/dist/index-node.mjs',
        wasmBytes,
        coldLoadMs: round(coldLoadMs, 3),
        memoryBeforeMb: memBeforeLoad,
        memoryAfterMb: memAfterLoad,
        memoryDeltaMb: {
          rss: round(memAfterLoad.rss - memBeforeLoad.rss, 3),
          heapUsed: round(memAfterLoad.heapUsed - memBeforeLoad.heapUsed, 3),
          external: round(memAfterLoad.external - memBeforeLoad.external, 3),
        },
      },
    },
    results,
    summaryByRouterAndScale: buildSummary(results, routerNames),
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`Erro ao executar benchmark C5: ${error?.stack ?? String(error)}\n`)
  process.exitCode = 1
})
