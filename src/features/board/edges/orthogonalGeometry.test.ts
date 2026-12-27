import { describe, expect, it } from 'vitest'
import { Position } from '@xyflow/react'
import {
  computeOrthogonalLayout,
  ORTHOGONAL_STUB,
  type FlowPoint,
} from './orthogonalGeometry'

function assertAllSegmentsOrthogonal(points: FlowPoint[]) {
  expect(points.length).toBeGreaterThanOrEqual(2)
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const sameX = Math.abs(a.x - b.x) < 0.5
    const sameY = Math.abs(a.y - b.y) < 0.5
    expect(sameX || sameY).toBe(true)
  }
}

describe('computeOrthogonalLayout', () => {
  it('gera trajeto automático em Z com segmentos estritamente ortogonais e grip deslocado do rótulo', () => {
    const layout = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 100,
      targetX: 400,
      targetY: 260,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    })

    assertAllSegmentsOrthogonal(layout.points)
    expect(layout.points).toEqual([
      { x: 100, y: 100 },
      { x: 250, y: 100 },
      { x: 250, y: 260 },
      { x: 400, y: 260 },
    ])
    expect(layout.path).toBe('M 100 100 L 250 100 L 250 260 L 400 260')
    expect(layout.labelX).toBe(250)
    expect(layout.labelY).toBe(180)

    const primaryGrip = layout.grips.find((grip) => grip.primary)
    expect(primaryGrip).toBeDefined()
    expect(primaryGrip?.axis).toBe('x')
    expect(primaryGrip?.position).toBe(250)
    // Grip não fica exatamente sobre o ponto médio do rótulo
    expect(Math.hypot((primaryGrip?.x ?? 0) - layout.labelX, (primaryGrip?.y ?? 0) - layout.labelY)).toBeGreaterThanOrEqual(20)
  })

  it('expõe grip perpendicular em pontas alinhadas horizontalmente para permitir desvio de obstáculo', () => {
    const layout = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 200,
      targetX: 500,
      targetY: 200,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    })

    expect(layout.points).toEqual([
      { x: 100, y: 200 },
      { x: 500, y: 200 },
    ])
    const primaryGrip = layout.grips.find((grip) => grip.primary)
    expect(primaryGrip).toBeDefined()
    expect(primaryGrip?.axis).toBe('y')
    expect(primaryGrip?.position).toBe(200)
    expect(primaryGrip?.x).not.toBe(layout.labelX)
  })

  it('expõe grip perpendicular em pontas alinhadas verticalmente para permitir desvio de obstáculo', () => {
    const layout = computeOrthogonalLayout({
      sourceX: 200,
      sourceY: 100,
      targetX: 200,
      targetY: 500,
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
    })

    expect(layout.points).toEqual([
      { x: 200, y: 100 },
      { x: 200, y: 500 },
    ])
    const primaryGrip = layout.grips.find((grip) => grip.primary)
    expect(primaryGrip).toBeDefined()
    expect(primaryGrip?.axis).toBe('x')
    expect(primaryGrip?.position).toBe(200)
    expect(primaryGrip?.y).not.toBe(layout.labelY)
  })

  it('cria desvio em ponte com rota manual axis y preservando os stubs laterais', () => {
    const layout = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 200,
      targetX: 500,
      targetY: 200,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'y', position: 80 },
    })

    assertAllSegmentsOrthogonal(layout.points)
    expect(layout.points).toEqual([
      { x: 100, y: 200 },
      { x: 100 + ORTHOGONAL_STUB, y: 200 },
      { x: 100 + ORTHOGONAL_STUB, y: 80 },
      { x: 500 - ORTHOGONAL_STUB, y: 80 },
      { x: 500 - ORTHOGONAL_STUB, y: 200 },
      { x: 500, y: 200 },
    ])
    expect(layout.labelY).toBe(80)
    const primaryGrip = layout.grips.find((grip) => grip.primary)
    expect(primaryGrip?.axis).toBe('y')
    expect(primaryGrip?.position).toBe(80)
  })

  it('mantém o segmento vertical fixo em coordenadas de fluxo quando apenas uma extremidade se move', () => {
    const before = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 100,
      targetX: 400,
      targetY: 260,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'x', position: 310 },
    })
    const after = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 100,
      targetX: 480,
      targetY: 340,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'x', position: 310 },
    })

    assertAllSegmentsOrthogonal(before.points)
    assertAllSegmentsOrthogonal(after.points)
    const beforeVert = before.segments.find((s) => s.dragAxis === 'x' && s.fixedCoordinate === 310)
    const afterVert = after.segments.find((s) => s.dragAxis === 'x' && s.fixedCoordinate === 310)
    expect(beforeVert).toBeDefined()
    expect(afterVert).toBeDefined()
  })

  it('preserva o stub de saída mesmo quando o trecho manual é arrastado para trás da origem', () => {
    const layout = computeOrthogonalLayout({
      sourceX: 200,
      sourceY: 100,
      targetX: 500,
      targetY: 300,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'x', position: 120 },
    })

    assertAllSegmentsOrthogonal(layout.points)
    // Primeiro segmento sai para a direita (Right) preservando o stub
    expect(layout.points[0]).toEqual({ x: 200, y: 100 })
    expect(layout.points[1].x).toBeGreaterThanOrEqual(200 + ORTHOGONAL_STUB)
    expect(layout.points[1].y).toBe(100)
    // Existe um trecho vertical exatamente em x = 120
    expect(layout.segments.some((s) => s.dragAxis === 'x' && s.fixedCoordinate === 120)).toBe(true)
  })

  it('acompanha translação igual das duas pontas quando a rota também é transladada', () => {
    const dx = 65
    const dy = -40
    const base = computeOrthogonalLayout({
      sourceX: 100,
      sourceY: 120,
      targetX: 420,
      targetY: 280,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'x', position: 290 },
    })
    const shifted = computeOrthogonalLayout({
      sourceX: 100 + dx,
      sourceY: 120 + dy,
      targetX: 420 + dx,
      targetY: 280 + dy,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      route: { axis: 'x', position: 290 + dx },
    })

    expect(shifted.points).toEqual(base.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })))
  })
})
