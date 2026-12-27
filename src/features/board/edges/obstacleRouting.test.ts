import { describe, expect, it } from 'vitest'
import { Position } from '@xyflow/react'
import {
  computeOrthogonalLayout,
  ORTHOGONAL_STUB,
  type FlowPoint,
  type OrthogonalLayoutParams,
} from './orthogonalGeometry'
import { routeAroundObstacles, type ObstacleRect } from './obstacleRouting'

function assertOrthogonalPolyline(points: FlowPoint[]) {
  expect(points.length).toBeGreaterThanOrEqual(2)
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const sameX = Math.abs(a.x - b.x) < 0.5
    const sameY = Math.abs(a.y - b.y) < 0.5
    expect(sameX || sameY).toBe(true)
  }
}

function segmentIntersectsRect(a: FlowPoint, b: FlowPoint, rect: ObstacleRect, inset = 0.5): boolean {
  const left = rect.x + inset
  const right = rect.x + rect.width - inset
  const top = rect.y + inset
  const bottom = rect.y + rect.height - inset
  if (right <= left || bottom <= top) return false

  const dx = b.x - a.x
  const dy = b.y - a.y
  let t0 = 0
  let t1 = 1
  const p = [-dx, dx, -dy, dy]
  const q = [a.x - left, right - a.x, a.y - top, bottom - a.y]

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false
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

function assertNoObstacleCrossings(points: FlowPoint[], obstacles: ObstacleRect[]) {
  for (const rect of obstacles) {
    for (let i = 0; i < points.length - 1; i++) {
      expect(segmentIntersectsRect(points[i], points[i + 1], rect, 0.5)).toBe(false)
    }
  }
}

function assertPreservesEndpointSides(points: FlowPoint[], params: OrthogonalLayoutParams) {
  expect(points[0]).toEqual({ x: params.sourceX, y: params.sourceY })
  expect(points[points.length - 1]).toEqual({ x: params.targetX, y: params.targetY })

  const first = points[1]
  const beforeLast = points[points.length - 2]

  if (params.sourcePosition === Position.Right) {
    expect(first.x).toBeGreaterThan(params.sourceX)
    expect(Math.abs(first.y - params.sourceY)).toBeLessThan(0.5)
  } else if (params.sourcePosition === Position.Left) {
    expect(first.x).toBeLessThan(params.sourceX)
    expect(Math.abs(first.y - params.sourceY)).toBeLessThan(0.5)
  } else if (params.sourcePosition === Position.Bottom) {
    expect(first.y).toBeGreaterThan(params.sourceY)
    expect(Math.abs(first.x - params.sourceX)).toBeLessThan(0.5)
  } else if (params.sourcePosition === Position.Top) {
    expect(first.y).toBeLessThan(params.sourceY)
    expect(Math.abs(first.x - params.sourceX)).toBeLessThan(0.5)
  }

  if (params.targetPosition === Position.Left) {
    expect(beforeLast.x).toBeLessThan(params.targetX)
    expect(Math.abs(beforeLast.y - params.targetY)).toBeLessThan(0.5)
  } else if (params.targetPosition === Position.Right) {
    expect(beforeLast.x).toBeGreaterThan(params.targetX)
    expect(Math.abs(beforeLast.y - params.targetY)).toBeLessThan(0.5)
  } else if (params.targetPosition === Position.Top) {
    expect(beforeLast.y).toBeLessThan(params.targetY)
    expect(Math.abs(beforeLast.x - params.targetX)).toBeLessThan(0.5)
  } else if (params.targetPosition === Position.Bottom) {
    expect(beforeLast.y).toBeGreaterThan(params.targetY)
    expect(Math.abs(beforeLast.x - params.targetX)).toBeLessThan(0.5)
  }
}

describe('routeAroundObstacles', () => {
  it('preserva o layout automático original quando não há obstáculos no caminho', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 280,
      sourceY: 290,
      targetX: 820,
      targetY: 290,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }
    const obstacles: ObstacleRect[] = [
      { x: 450, y: 600, width: 180, height: 100 },
    ]

    const base = computeOrthogonalLayout(params)
    const routed = routeAroundObstacles(params, obstacles)

    expect(routed.blocked).toBe(false)
    expect(routed.points).toEqual(base.points)
  })

  it('desvia de um obstáculo intermediário preservando os lados das pontas e os stubs', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 280,
      sourceY: 290,
      targetX: 820,
      targetY: 290,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }
    const obstacles: ObstacleRect[] = [
      { x: 450, y: 230, width: 200, height: 120 },
    ]

    const routed = routeAroundObstacles(params, obstacles)

    expect(routed.blocked).toBe(false)
    assertOrthogonalPolyline(routed.points)
    assertPreservesEndpointSides(routed.points, params)
    assertNoObstacleCrossings(routed.points, obstacles)
    expect(routed.points[1].x).toBeGreaterThanOrEqual(params.sourceX + ORTHOGONAL_STUB)
    expect(routed.points[routed.points.length - 2].x).toBeLessThanOrEqual(params.targetX - ORTHOGONAL_STUB)
  })

  it('desvia de dois obstáculos escalonados e contorna bolsão em U sem cruzamentos', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 280,
      sourceY: 290,
      targetX: 820,
      targetY: 290,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }
    const staggeredObstacles: ObstacleRect[] = [
      { x: 360, y: 210, width: 170, height: 110 },
      { x: 590, y: 260, width: 170, height: 110 },
    ]
    const uTrapObstacles: ObstacleRect[] = [
      { x: 360, y: 136, width: 340, height: 70 },
      { x: 360, y: 374, width: 340, height: 70 },
      { x: 640, y: 210, width: 60, height: 160 },
    ]

    const staggered = routeAroundObstacles(params, staggeredObstacles)
    expect(staggered.blocked).toBe(false)
    assertOrthogonalPolyline(staggered.points)
    assertPreservesEndpointSides(staggered.points, params)
    assertNoObstacleCrossings(staggered.points, staggeredObstacles)

    const uTrap = routeAroundObstacles(params, uTrapObstacles)
    expect(uTrap.blocked).toBe(false)
    assertOrthogonalPolyline(uTrap.points)
    assertPreservesEndpointSides(uTrap.points, params)
    assertNoObstacleCrossings(uTrap.points, uTrapObstacles)
  })

  it('atravessa corredor estreito quando a folga padrão é maior que o vão disponível', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 100,
      sourceY: 250,
      targetX: 600,
      targetY: 250,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }
    // Bloqueio central com corredor vertical estreito de 10 px entre y = 290 e y = 300
    const obstacles: ObstacleRect[] = [
      { x: 260, y: -120, width: 180, height: 410 }, // fundo em y = 290
      { x: 260, y: 300, width: 180, height: 420 },  // topo em y = 300
    ]

    const routed = routeAroundObstacles(params, obstacles)

    expect(routed.blocked).toBe(false)
    assertOrthogonalPolyline(routed.points)
    assertPreservesEndpointSides(routed.points, params)
    assertNoObstacleCrossings(routed.points, obstacles)
  })

  it('retorna fallback previsível com blocked: true quando a origem está completamente cercada', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 200,
      sourceY: 200,
      targetX: 620,
      targetY: 200,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }
    // Caixa fechada sem frestas ao redor da origem
    const enclosure: ObstacleRect[] = [
      { x: 100, y: 100, width: 220, height: 40 },
      { x: 100, y: 260, width: 220, height: 40 },
      { x: 100, y: 100, width: 40, height: 200 },
      { x: 280, y: 100, width: 40, height: 200 },
    ]

    const base = computeOrthogonalLayout(params)
    const routed = routeAroundObstacles(params, enclosure)

    expect(routed.blocked).toBe(true)
    expect(routed.points).toEqual(base.points)
  })

  it('é determinístico e funciona em orientações verticais e perpendiculares', () => {
    const params: OrthogonalLayoutParams = {
      sourceX: 300,
      sourceY: 120,
      targetX: 480,
      targetY: 440,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Left,
    }
    const obstacles: ObstacleRect[] = [
      { x: 240, y: 210, width: 140, height: 100 },
      { x: 330, y: 360, width: 110, height: 120 },
    ]

    const first = routeAroundObstacles(params, obstacles)
    const second = routeAroundObstacles(params, obstacles)

    expect(first.blocked).toBe(false)
    expect(first).toEqual(second)
    assertOrthogonalPolyline(first.points)
    assertPreservesEndpointSides(first.points, params)
    assertNoObstacleCrossings(first.points, obstacles)
  })
})
