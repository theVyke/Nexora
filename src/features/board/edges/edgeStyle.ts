import type { EdgeLabelTypography, EdgeStrokeFinish } from '../../../core/domain/canvas'
import { noteFontFamily, noteFonts, NOTE_FONT_SIZE_MAX, NOTE_FONT_SIZE_MIN } from '../../../core/domain/noteFonts'
import type { FlowPoint } from './orthogonalGeometry'

export type EdgeDirection = 'none' | 'forward' | 'reverse' | 'both'

export type EdgeStrokePattern = 'solid' | 'dashed' | 'dotted'

export type { EdgeLabelTypography, EdgeStrokeFinish }

export const DEFAULT_EDGE_COLOR = '#878783'
export const DEFAULT_EDGE_STROKE_WIDTH = 1.5
export const MIN_EDGE_STROKE_WIDTH = 0.5
export const MAX_EDGE_STROKE_WIDTH = 8
export const DEFAULT_EDGE_STROKE_PATTERN: EdgeStrokePattern = 'solid'
export const DEFAULT_EDGE_STROKE_OPACITY = 1
export const DEFAULT_EDGE_STROKE_FINISH: EdgeStrokeFinish = 'clean'
export const DEFAULT_EDGE_LABEL_FONT_ID = noteFonts[0].id
export const DEFAULT_EDGE_LABEL_FONT_SIZE = 12
export const MIN_EDGE_LABEL_FONT_SIZE = NOTE_FONT_SIZE_MIN
export const MAX_EDGE_LABEL_FONT_SIZE = NOTE_FONT_SIZE_MAX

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

export function normalizeEdgeStrokeOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_EDGE_STROKE_OPACITY
  }
  const clamped = Math.min(1, Math.max(0, value))
  return round2(clamped)
}

export function normalizeEdgeStrokeFinish(value: unknown): EdgeStrokeFinish {
  return value === 'hand-drawn' ? 'hand-drawn' : DEFAULT_EDGE_STROKE_FINISH
}

export function normalizeEdgeLabelTypography(
  value: EdgeLabelTypography | undefined,
): { fontId: string; fontSize: number; marks: Array<'bold' | 'italic' | 'strike'> } {
  const fontId =
    value?.fontId && noteFonts.some((font) => font.id === value.fontId)
      ? value.fontId
      : DEFAULT_EDGE_LABEL_FONT_ID
  const rawSize = value?.fontSize
  const fontSize =
    typeof rawSize === 'number' && Number.isFinite(rawSize)
      ? Math.round(Math.min(MAX_EDGE_LABEL_FONT_SIZE, Math.max(MIN_EDGE_LABEL_FONT_SIZE, rawSize)))
      : DEFAULT_EDGE_LABEL_FONT_SIZE
  const marks: Array<'bold' | 'italic' | 'strike'> = []
  if (Array.isArray(value?.marks)) {
    for (const mark of value.marks) {
      if ((mark === 'bold' || mark === 'italic' || mark === 'strike') && !marks.includes(mark)) {
        marks.push(mark)
      }
    }
  }
  return { fontId, fontSize, marks }
}

export function getEdgeLabelFontFamily(value: EdgeLabelTypography | undefined): string {
  return noteFontFamily(normalizeEdgeLabelTypography(value).fontId)
}

export function cleanEdgeLabelTypography(
  value: EdgeLabelTypography | undefined,
): EdgeLabelTypography | undefined {
  if (!value) {
    return undefined
  }
  const cleaned: EdgeLabelTypography = {}
  if (value.fontId && noteFonts.some((font) => font.id === value.fontId)) {
    cleaned.fontId = value.fontId
  }
  if (typeof value.fontSize === 'number' && Number.isFinite(value.fontSize)) {
    cleaned.fontSize = Math.round(
      Math.min(MAX_EDGE_LABEL_FONT_SIZE, Math.max(MIN_EDGE_LABEL_FONT_SIZE, value.fontSize)),
    )
  }
  if (Array.isArray(value.marks) && value.marks.length > 0) {
    const marks: Array<'bold' | 'italic' | 'strike'> = []
    for (const mark of value.marks) {
      if ((mark === 'bold' || mark === 'italic' || mark === 'strike') && !marks.includes(mark)) {
        marks.push(mark)
      }
    }
    if (marks.length > 0) {
      cleaned.marks = marks
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

export function areEdgeLabelTypographiesEqual(
  a: EdgeLabelTypography | undefined,
  b: EdgeLabelTypography | undefined,
): boolean {
  const normA = normalizeEdgeLabelTypography(a)
  const normB = normalizeEdgeLabelTypography(b)
  if (normA.fontId !== normB.fontId || normA.fontSize !== normB.fontSize) {
    return false
  }
  if (normA.marks.length !== normB.marks.length) {
    return false
  }
  return normA.marks.every((mark) => normB.marks.includes(mark))
}

function hashSeed(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function deterministicNoise(seed: number, index: number): number {
  let x = (seed ^ Math.imul(index + 1, 374761393)) >>> 0
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0
  x = Math.imul(x ^ (x >>> 13), 3266489917) >>> 0
  x = (x ^ (x >>> 16)) >>> 0
  return (x / 0xffffffff) * 2 - 1
}

/**
 * Gera uma variação determinística e estável com aparência desenhada à mão,
 * preservando exatamente as âncoras inicial e final da trajetória.
 */
export function buildHandDrawnPathFromPolyline(
  edgeId: string,
  polyline: readonly FlowPoint[],
  strokeWidth: number,
): string {
  if (polyline.length < 2) {
    return ''
  }
  const first = polyline[0]!
  const last = polyline[polyline.length - 1]!
  if (polyline.length === 2) {
    const dx = last.x - first.x
    const dy = last.y - first.y
    const len = Math.hypot(dx, dy)
    if (len < 1) {
      return `M ${first.x},${first.y} L ${last.x},${last.y}`
    }
    const nx = -dy / len
    const ny = dx / len
    const seed = hashSeed(edgeId)
    const amplitude = Math.min(3.4, Math.max(1.2, 1.35 + strokeWidth * 0.25))
    const steps = Math.max(3, Math.min(18, Math.round(len / 28)))
    const points: FlowPoint[] = [first]
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps
      const envelope = Math.sin(t * Math.PI)
      const jitter = deterministicNoise(seed, i) * amplitude * envelope
      points.push({
        x: round2(first.x + dx * t + nx * jitter),
        y: round2(first.y + dy * t + ny * jitter),
      })
    }
    points.push(last)
    return polylineToSmoothSvgPath(points)
  }

  const seed = hashSeed(edgeId)
  const amplitude = Math.min(3.4, Math.max(1.2, 1.35 + strokeWidth * 0.25))
  const total = polyline.length
  const displaced: FlowPoint[] = polyline.map((point, index) => {
    if (index === 0 || index === total - 1) {
      return point
    }
    const prev = polyline[index - 1]!
    const next = polyline[index + 1]!
    const dx = next.x - prev.x
    const dy = next.y - prev.y
    const len = Math.hypot(dx, dy)
    if (len < 0.001) {
      return point
    }
    const nx = -dy / len
    const ny = dx / len
    const t = index / (total - 1)
    const envelope = Math.sin(t * Math.PI)
    const jitter = deterministicNoise(seed, index) * amplitude * Math.max(0.35, envelope)
    return {
      x: round2(point.x + nx * jitter),
      y: round2(point.y + ny * jitter),
    }
  })

  return polylineToSmoothSvgPath(displaced)
}

function polylineToSmoothSvgPath(points: readonly FlowPoint[]): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0]!.x},${points[0]!.y}`
  if (points.length === 2) {
    return `M ${points[0]!.x},${points[0]!.y} L ${points[1]!.x},${points[1]!.y}`
  }
  const commands: string[] = [`M ${points[0]!.x},${points[0]!.y}`]
  for (let i = 1; i < points.length - 1; i += 1) {
    const current = points[i]!
    const next = points[i + 1]!
    const midX = round2((current.x + next.x) / 2)
    const midY = round2((current.y + next.y) / 2)
    commands.push(`Q ${current.x},${current.y} ${midX},${midY}`)
  }
  const last = points[points.length - 1]!
  commands.push(`L ${last.x},${last.y}`)
  return commands.join(' ')
}

export function resolveEdgeRenderPath(
  edgeId: string,
  basePath: string,
  polyline: readonly FlowPoint[],
  finish: EdgeStrokeFinish,
  strokeWidth: number,
): string {
  if (finish !== 'hand-drawn') {
    return basePath
  }
  const handDrawn = buildHandDrawnPathFromPolyline(edgeId, polyline, strokeWidth)
  return handDrawn || basePath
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
