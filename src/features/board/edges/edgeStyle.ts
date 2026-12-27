export type EdgeDirection = 'none' | 'forward' | 'reverse' | 'both'

export type EdgeStrokePattern = 'solid' | 'dashed' | 'dotted'

export const DEFAULT_EDGE_COLOR = '#878783'
export const DEFAULT_EDGE_STROKE_WIDTH = 1.5
export const MIN_EDGE_STROKE_WIDTH = 0.5
export const MAX_EDGE_STROKE_WIDTH = 8
export const DEFAULT_EDGE_STROKE_PATTERN: EdgeStrokePattern = 'solid'

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function normalizeEdgeDirection(value: unknown): EdgeDirection {
  if (
    value === 'none' ||
    value === 'forward' ||
    value === 'reverse' ||
    value === 'both'
  ) {
    return value
  }
  return 'none'
}

export function normalizeEdgeStrokeWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_EDGE_STROKE_WIDTH
  }
  const clamped = Math.min(MAX_EDGE_STROKE_WIDTH, Math.max(MIN_EDGE_STROKE_WIDTH, value))
  return round2(clamped)
}

export function normalizeEdgeStrokePattern(value: unknown): EdgeStrokePattern {
  if (value === 'solid' || value === 'dashed' || value === 'dotted') {
    return value
  }
  return DEFAULT_EDGE_STROKE_PATTERN
}

export function hasStartArrow(direction: EdgeDirection): boolean {
  return direction === 'reverse' || direction === 'both'
}

export function hasEndArrow(direction: EdgeDirection): boolean {
  return direction === 'forward' || direction === 'both'
}

export function getEdgeStrokeDasharray(
  pattern: EdgeStrokePattern,
  strokeWidth: number,
): string | undefined {
  const width = normalizeEdgeStrokeWidth(strokeWidth)
  if (pattern === 'dashed') {
    const dash = round2(Math.max(8, width * 4.5))
    const gap = round2(Math.max(5, width * 2.8))
    return `${dash} ${gap}`
  }
  if (pattern === 'dotted') {
    const gap = round2(Math.max(4.5, width * 2.4))
    return `0.1 ${gap}`
  }
  return undefined
}

export function getEdgeStrokeLinecap(pattern: EdgeStrokePattern): 'butt' | 'round' {
  return pattern === 'dotted' ? 'round' : 'butt'
}

/**
 * Calcula o tamanho da seta em unidades de usuário (markerUnits="userSpaceOnUse")
 * para preservar legibilidade em traços finos (0.5) e proporção em traços grossos (8).
 */
export function getEdgeMarkerSize(strokeWidth: number): number {
  const width = normalizeEdgeStrokeWidth(strokeWidth)
  return round2(Math.min(24, Math.max(9, 8 + width * 2.1)))
}

/**
 * Preserva área clicável acessível mesmo em conexões muito finas (0.5 px)
 * e amplia proporcionalmente em conexões espessas ou selecionadas.
 */
export function getEdgeInteractionWidth(strokeWidth: number, selected: boolean): number {
  const width = normalizeEdgeStrokeWidth(strokeWidth)
  const minHit = selected ? 22 : 20
  return Math.max(minHit, Math.round(width + 14))
}
