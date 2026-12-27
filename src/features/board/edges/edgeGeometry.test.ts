import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EDGE_STROKE_PATTERN,
  DEFAULT_EDGE_STROKE_WIDTH,
  getEdgeInteractionWidth,
  getEdgeMarkerSize,
  getEdgeStrokeDasharray,
  getEdgeStrokeLinecap,
  hasEndArrow,
  hasStartArrow,
  MAX_EDGE_STROKE_WIDTH,
  MIN_EDGE_STROKE_WIDTH,
  normalizeEdgeDirection,
  normalizeEdgeStrokePattern,
  normalizeEdgeStrokeWidth,
} from './edgeStyle'
import {
  areEdgeLabelPositionsEqual,
  computePolylineLength,
  evaluateEdgeLabelPosition,
  MAX_EDGE_LABEL_OFFSET,
  normalizeEdgeLabelPosition,
  projectPointToEdgeLabelPosition,
  resolveRenderedEdgeLabelPoint,
  sampleSvgPath,
} from './labelGeometry'

describe('edgeStyle (M19–M21)', () => {
  it('normaliza direções incluindo seta dupla e mapeia marcadores de início e fim', () => {
    expect(normalizeEdgeDirection('both')).toBe('both')
    expect(normalizeEdgeDirection('forward')).toBe('forward')
    expect(normalizeEdgeDirection('reverse')).toBe('reverse')
    expect(normalizeEdgeDirection('invalido')).toBe('none')

    expect(hasStartArrow('none')).toBe(false)
    expect(hasEndArrow('none')).toBe(false)
    expect(hasStartArrow('forward')).toBe(false)
    expect(hasEndArrow('forward')).toBe(true)
    expect(hasStartArrow('reverse')).toBe(true)
    expect(hasEndArrow('reverse')).toBe(false)
    expect(hasStartArrow('both')).toBe(true)
    expect(hasEndArrow('both')).toBe(true)
  })

  it('limita espessura entre 0.5 e 8, aplica padrão 1.5 e mantém área clicável e setas proporcionais', () => {
    expect(normalizeEdgeStrokeWidth(undefined)).toBe(DEFAULT_EDGE_STROKE_WIDTH)
    expect(normalizeEdgeStrokeWidth(Number.NaN)).toBe(DEFAULT_EDGE_STROKE_WIDTH)
    expect(normalizeEdgeStrokeWidth(0.1)).toBe(MIN_EDGE_STROKE_WIDTH)
    expect(normalizeEdgeStrokeWidth(15)).toBe(MAX_EDGE_STROKE_WIDTH)
    expect(normalizeEdgeStrokeWidth(3.25)).toBe(3.25)

    // Área clicável preservada mesmo em traço mínimo (0.5)
    expect(getEdgeInteractionWidth(0.5, false)).toBeGreaterThanOrEqual(20)
    expect(getEdgeInteractionWidth(0.5, true)).toBeGreaterThanOrEqual(22)
    expect(getEdgeInteractionWidth(8, true)).toBeGreaterThanOrEqual(22)

    // Setas escalam proporcionalmente sem sumir no mínimo nem explodir no máximo
    const thinMarker = getEdgeMarkerSize(0.5)
    const defaultMarker = getEdgeMarkerSize(1.5)
    const thickMarker = getEdgeMarkerSize(8)
    expect(thinMarker).toBeGreaterThanOrEqual(9)
    expect(defaultMarker).toBeGreaterThan(thinMarker)
    expect(thickMarker).toBeGreaterThan(defaultMarker)
    expect(thickMarker).toBeLessThanOrEqual(24)
  })

  it('gera padrões solid, dashed e dotted consistentes e distinguíveis', () => {
    expect(normalizeEdgeStrokePattern(undefined)).toBe(DEFAULT_EDGE_STROKE_PATTERN)
    expect(normalizeEdgeStrokePattern('dashed')).toBe('dashed')
    expect(normalizeEdgeStrokePattern('dotted')).toBe('dotted')

    expect(getEdgeStrokeDasharray('solid', 1.5)).toBeUndefined()
    expect(getEdgeStrokeLinecap('solid')).toBe('butt')

    const dashed = getEdgeStrokeDasharray('dashed', 1.5)
    expect(dashed).toBeDefined()
    expect(dashed).not.toBe('6 4')
    expect(getEdgeStrokeLinecap('dashed')).toBe('butt')

    const dotted = getEdgeStrokeDasharray('dotted', 2)
    expect(dotted).toMatch(/^0\.1 /)
    expect(getEdgeStrokeLinecap('dotted')).toBe('round')
  })
})

describe('labelGeometry (M22)', () => {
  it('amostra caminhos SVG retos, ortogonais, arredondados (Q) e Bézier cúbicos (C)', () => {
    const straight = sampleSvgPath('M 0 0 L 200 0')
    expect(straight).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ])
    expect(computePolylineLength(straight)).toBeCloseTo(200, 3)

    const orthogonal = sampleSvgPath('M 0 0 L 100 0 L 100 100 L 200 100')
    expect(computePolylineLength(orthogonal)).toBeCloseTo(300, 3)

    const rounded = sampleSvgPath('M 0 0 L 92 0 Q 100 0 100 8 L 100 100')
    expect(rounded.length).toBeGreaterThan(4)
    expect(rounded[0]).toEqual({ x: 0, y: 0 })
    expect(rounded[rounded.length - 1]).toEqual({ x: 100, y: 100 })

    const bezier = sampleSvgPath('M 0 0 C 100 0 100 120 200 120')
    expect(bezier.length).toBeGreaterThan(10)
    expect(bezier[0]).toEqual({ x: 0, y: 0 })
    expect(bezier[bezier.length - 1]).toEqual({ x: 200, y: 120 })
  })

  it('avalia fração de arco t e deslocamento normal com sinal em linha reta', () => {
    const line = sampleSvgPath('M 100 200 L 500 200')

    const start = evaluateEdgeLabelPosition(line, { t: 0, offset: 0 })
    expect(start.x).toBeCloseTo(100, 3)
    expect(start.y).toBeCloseTo(200, 3)

    const quarterAbove = evaluateEdgeLabelPosition(line, { t: 0.25, offset: 24 })
    expect(quarterAbove.x).toBeCloseTo(200, 3)
    expect(quarterAbove.y).toBeCloseTo(176, 3)

    const threeQuartersBelow = evaluateEdgeLabelPosition(line, { t: 0.75, offset: -18 })
    expect(threeQuartersBelow.x).toBeCloseTo(400, 3)
    expect(threeQuartersBelow.y).toBeCloseTo(218, 3)
  })

  it('projeta ponto do mundo de volta para { t, offset } em reta, ortogonal e Bézier', () => {
    const paths = [
      'M 0 0 L 400 0',
      'M 0 0 L 150 0 L 150 160 L 350 160',
      'M 0 0 C 120 0 120 180 280 180',
    ]

    for (const d of paths) {
      const polyline = sampleSvgPath(d)
      const target = { t: 0.35, offset: 22 }
      const evaluated = evaluateEdgeLabelPosition(polyline, target)
      const projected = projectPointToEdgeLabelPosition(polyline, {
        x: evaluated.x,
        y: evaluated.y,
      })

      expect(projected.t).toBeCloseTo(target.t, 2)
      expect(projected.offset).toBeCloseTo(target.offset, 0)
    }
  })

  it('mantém a posição relativa quando as pontas da conexão mudam', () => {
    const saved = { t: 0.25, offset: 20 }
    const before = sampleSvgPath('M 0 100 L 200 100')
    const afterStretched = sampleSvgPath('M 0 100 L 400 100')
    const afterTranslated = sampleSvgPath('M 50 160 L 250 160')

    const posBefore = evaluateEdgeLabelPosition(before, saved)
    const posStretched = evaluateEdgeLabelPosition(afterStretched, saved)
    const posTranslated = evaluateEdgeLabelPosition(afterTranslated, saved)

    expect(posBefore.x).toBeCloseTo(50, 3)
    expect(posBefore.y).toBeCloseTo(80, 3)

    // Com o dobro do comprimento, t=0.25 acompanha proporcionalmente mantendo offset=20
    expect(posStretched.x).toBeCloseTo(100, 3)
    expect(posStretched.y).toBeCloseTo(80, 3)

    // Translação das pontas carrega o rótulo pelo mesmo vetor
    expect(posTranslated.x).toBeCloseTo(posBefore.x + 50, 3)
    expect(posTranslated.y).toBeCloseTo(posBefore.y + 60, 3)
  })

  it('limita t em [0, 1], offset em [-MAX, MAX] e preserva posição padrão quando indefinido', () => {
    expect(normalizeEdgeLabelPosition({ t: -0.4, offset: 999 })).toEqual({
      t: 0,
      offset: MAX_EDGE_LABEL_OFFSET,
    })
    expect(normalizeEdgeLabelPosition({ t: 1.8, offset: -999 })).toEqual({
      t: 1,
      offset: -MAX_EDGE_LABEL_OFFSET,
    })
    expect(normalizeEdgeLabelPosition(undefined)).toBeUndefined()
    expect(areEdgeLabelPositionsEqual({ t: 0.5, offset: 12 }, { t: 0.5, offset: 12 })).toBe(true)
    expect(areEdgeLabelPositionsEqual({ t: 0.5, offset: 12 }, undefined)).toBe(false)

    const line = sampleSvgPath('M 0 0 L 200 0')
    const fallback = resolveRenderedEdgeLabelPoint({
      points: line,
      defaultX: 100,
      defaultY: 0,
      position: undefined,
    })
    expect(fallback).toEqual({
      x: 100,
      y: 0,
      baseX: 100,
      baseY: 0,
      isCustom: false,
    })
  })
})
