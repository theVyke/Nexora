import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react'
import { useStore, type Node, type ReactFlowState } from '@xyflow/react'
import type {
  GroupRecord,
  NodeRecord,
  NodeStyle,
  ShapeKind,
  TextNodeRecord,
} from '../../core/domain/canvas'
import {
  subscribeAppearancePreferences,
  type ResolvedTheme,
} from '../settings/editorPreferences'
import { isPointInTriangle } from './edges/shapeGeometry'
import { clampFillOpacity, normalizeHexColor } from './nodeStyle'

export const WCAG_AA_NORMAL_TEXT = 4.5

export const AUTO_LIGHT_TITLE = '#FFFFFF'
export const AUTO_LIGHT_BODY = '#DCDBDB'
export const AUTO_DARK_TITLE = '#191918'
export const AUTO_DARK_BODY = '#2B2B29'
export const AUTO_FALLBACK_DARK = '#000000'

export const THEME_BACKGROUNDS: Record<
  ResolvedTheme,
  {
    canvas: string
    surface: string
    groupColor: string
    groupOpacity: number
  }
> = {
  dark: {
    canvas: '#1C1C1B',
    surface: '#292929',
    groupColor: '#878783',
    groupOpacity: 0.07,
  },
  light: {
    canvas: '#F4F3EF',
    surface: '#FFFFFF',
    groupColor: '#6E6D68',
    groupOpacity: 0.06,
  },
}

export type RgbColor = {
  r: number
  g: number
  b: number
}

export type ContrastTone = 'light' | 'dark'

export type ContrastUncertainReason = 'image-backdrop' | 'mixed-backdrop'

export type ContrastRect = {
  x: number
  y: number
  width: number
  height: number
}

export type BackdropLayer = {
  id: string
  rect: ContrastRect
  zIndex: number
  orderIndex: number
  color: string | null
  opacity: number
  shape?: ShapeKind
  heterogeneous?: boolean
}

export type TextContrastResult = {
  titleColor: string
  bodyColor: string
  tone: ContrastTone
  effectiveBackground: string
  titleRatio: number
  bodyRatio: number
  meetsWcagAa: boolean
  uncertain: boolean
  uncertainReason: ContrastUncertainReason | null
  hasManualTitle: boolean
  hasManualBody: boolean
}

type NodeStyleWithOptionalBody = NodeStyle & {
  bodyColor?: string
}

const LIGHT_TITLE_RGB: RgbColor = { r: 255, g: 255, b: 255 }
const LIGHT_BODY_RGB: RgbColor = { r: 220, g: 219, b: 219 }
const DARK_TITLE_RGB: RgbColor = { r: 25, g: 25, b: 24 }
const DARK_BODY_RGB: RgbColor = { r: 43, g: 43, b: 41 }
const FALLBACK_DARK_RGB: RgbColor = { r: 0, g: 0, b: 0 }
const PURE_WHITE_RGB: RgbColor = { r: 255, g: 255, b: 255 }

const SAMPLE_STEPS = [0.15, 0.5, 0.85] as const

export function hexToRgb(hex: string): RgbColor | null {
  const normalized = normalizeHexColor(hex)
  if (!normalized) {
    return null
  }
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  }
}

export function rgbToHex(rgb: RgbColor): string {
  const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)))
  const toHex = (value: number) => clampByte(value).toString(16).padStart(2, '0').toUpperCase()
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

function srgbChannelToLinear(channel8Bit: number): number {
  const s = Math.max(0, Math.min(255, channel8Bit)) / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbChannelToLinear(rgb.r)
  const g = srgbChannelToLinear(rgb.g)
  const b = srgbChannelToLinear(rgb.b)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: RgbColor, b: RgbColor): number {
  const l1 = relativeLuminance(a)
  const l2 = relativeLuminance(b)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

export function contrastRatioHex(hexA: string, hexB: string): number {
  const rgbA = hexToRgb(hexA)
  const rgbB = hexToRgb(hexB)
  if (!rgbA || !rgbB) {
    return 1
  }
  return contrastRatio(rgbA, rgbB)
}

export function compositeOver(
  foreground: RgbColor,
  alpha: number,
  background: RgbColor,
): RgbColor {
  const safeAlpha = clampFillOpacity(alpha)
  if (safeAlpha <= 0) {
    return background
  }
  if (safeAlpha >= 1) {
    return foreground
  }
  const inv = 1 - safeAlpha
  return {
    r: Math.round(foreground.r * safeAlpha + background.r * inv),
    g: Math.round(foreground.g * safeAlpha + background.g * inv),
    b: Math.round(foreground.b * safeAlpha + background.b * inv),
  }
}

export function chooseAccessibleTextColors(background: RgbColor): {
  titleColor: string
  bodyColor: string
  tone: ContrastTone
  titleRatio: number
  bodyRatio: number
} {
  const lightTitleRatio = contrastRatio(LIGHT_TITLE_RGB, background)
  const darkTitleRatio = contrastRatio(DARK_TITLE_RGB, background)

  if (lightTitleRatio >= WCAG_AA_NORMAL_TEXT && lightTitleRatio >= darkTitleRatio) {
    const lightBodyRatio = contrastRatio(LIGHT_BODY_RGB, background)
    if (lightBodyRatio >= WCAG_AA_NORMAL_TEXT) {
      return {
        titleColor: AUTO_LIGHT_TITLE,
        bodyColor: AUTO_LIGHT_BODY,
        tone: 'light',
        titleRatio: lightTitleRatio,
        bodyRatio: lightBodyRatio,
      }
    }
    return {
      titleColor: AUTO_LIGHT_TITLE,
      bodyColor: AUTO_LIGHT_TITLE,
      tone: 'light',
      titleRatio: lightTitleRatio,
      bodyRatio: lightTitleRatio,
    }
  }

  if (darkTitleRatio >= WCAG_AA_NORMAL_TEXT) {
    const darkBodyRatio = contrastRatio(DARK_BODY_RGB, background)
    if (darkBodyRatio >= WCAG_AA_NORMAL_TEXT) {
      return {
        titleColor: AUTO_DARK_TITLE,
        bodyColor: AUTO_DARK_BODY,
        tone: 'dark',
        titleRatio: darkTitleRatio,
        bodyRatio: darkBodyRatio,
      }
    }
    return {
      titleColor: AUTO_DARK_TITLE,
      bodyColor: AUTO_DARK_TITLE,
      tone: 'dark',
      titleRatio: darkTitleRatio,
      bodyRatio: darkTitleRatio,
    }
  }

  if (lightTitleRatio >= WCAG_AA_NORMAL_TEXT) {
    const lightBodyRatio = contrastRatio(LIGHT_BODY_RGB, background)
    return {
      titleColor: AUTO_LIGHT_TITLE,
      bodyColor: lightBodyRatio >= WCAG_AA_NORMAL_TEXT ? AUTO_LIGHT_BODY : AUTO_LIGHT_TITLE,
      tone: 'light',
      titleRatio: lightTitleRatio,
      bodyRatio: lightBodyRatio >= WCAG_AA_NORMAL_TEXT ? lightBodyRatio : lightTitleRatio,
    }
  }

  const fallbackDarkRatio = contrastRatio(FALLBACK_DARK_RGB, background)
  if (fallbackDarkRatio >= lightTitleRatio) {
    return {
      titleColor: AUTO_FALLBACK_DARK,
      bodyColor: AUTO_FALLBACK_DARK,
      tone: 'dark',
      titleRatio: fallbackDarkRatio,
      bodyRatio: fallbackDarkRatio,
    }
  }

  return {
    titleColor: AUTO_LIGHT_TITLE,
    bodyColor: AUTO_LIGHT_TITLE,
    tone: 'light',
    titleRatio: lightTitleRatio,
    bodyRatio: lightTitleRatio,
  }
}

export function getTextNodeOwnFill(
  node: TextNodeRecord,
  theme: ResolvedTheme,
): { color: string; opacity: number } {
  const themeSurface = THEME_BACKGROUNDS[theme].surface
  const customBg = node.style?.backgroundColor
    ? normalizeHexColor(node.style.backgroundColor)
    : null
  const hasExplicitOpacity = node.style?.fillOpacity !== undefined

  if (node.data.presentation === 'free') {
    if (customBg) {
      return {
        color: customBg,
        opacity: hasExplicitOpacity ? clampFillOpacity(node.style!.fillOpacity!) : 1,
      }
    }
    if (hasExplicitOpacity) {
      const opacity = clampFillOpacity(node.style!.fillOpacity!)
      return {
        color: themeSurface,
        opacity,
      }
    }
    return {
      color: themeSurface,
      opacity: 0,
    }
  }

  return {
    color: customBg ?? themeSurface,
    opacity: hasExplicitOpacity ? clampFillOpacity(node.style!.fillOpacity!) : 1,
  }
}

export function rectsIntersect(a: ContrastRect, b: ContrastRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

function pointInLayer(px: number, py: number, layer: BackdropLayer): boolean {
  const { x, y, width, height } = layer.rect
  if (px < x || px > x + width || py < y || py > y + height) {
    return false
  }
  if (layer.shape === 'circle' && width > 0 && height > 0) {
    const rx = width / 2
    const ry = height / 2
    const cx = x + rx
    const cy = y + ry
    const dx = (px - cx) / rx
    const dy = (py - cy) / ry
    return dx * dx + dy * dy <= 1
  }
  if (layer.shape === 'triangle') {
    return isPointInTriangle(px, py, layer.rect)
  }
  return true
}

export function nodeRecordToBackdropLayer(
  node: NodeRecord,
  orderIndex: number,
  theme: ResolvedTheme,
  measuredWidth?: number,
  measuredHeight?: number,
  effectiveZIndex?: number,
): BackdropLayer {
  const rect: ContrastRect = {
    x: node.position.x,
    y: node.position.y,
    width: measuredWidth ?? node.width,
    height: measuredHeight ?? node.height,
  }
  const zIndex = effectiveZIndex ?? node.zIndex + 5

  if (node.type === 'text') {
    const ownFill = getTextNodeOwnFill(node, theme)
    return {
      id: node.id,
      rect,
      zIndex,
      orderIndex,
      color: ownFill.opacity > 0 ? ownFill.color : null,
      opacity: ownFill.opacity,
      shape: 'rectangle',
      heterogeneous: false,
    }
  }

  const themeSurface = THEME_BACKGROUNDS[theme].surface
  const customBg = node.style?.backgroundColor
    ? normalizeHexColor(node.style.backgroundColor)
    : null
  const opacity =
    node.style?.fillOpacity !== undefined ? clampFillOpacity(node.style.fillOpacity) : 1

  if (node.type === 'shape') {
    return {
      id: node.id,
      rect,
      zIndex,
      orderIndex,
      color: customBg ?? themeSurface,
      opacity,
      shape: node.data.kind,
      heterogeneous: false,
    }
  }

  if (node.type === 'image') {
    return {
      id: node.id,
      rect,
      zIndex,
      orderIndex,
      color: customBg ?? themeSurface,
      opacity: Math.max(opacity, 1),
      shape: 'rectangle',
      heterogeneous: true,
    }
  }

  // subcanvas e reference exibem miniatura visual heterogênea sobre a superfície do cartão
  return {
    id: node.id,
    rect,
    zIndex,
    orderIndex,
    color: customBg ?? themeSurface,
    opacity,
    shape: 'rectangle',
    heterogeneous: true,
  }
}

export function groupRecordToBackdropLayer(
  group: GroupRecord,
  rect: ContrastRect,
  orderIndex: number,
  theme: ResolvedTheme,
): BackdropLayer {
  const themeTokens = THEME_BACKGROUNDS[theme]
  const customColor = group.color ? normalizeHexColor(group.color) : null
  const opacity =
    group.fillOpacity !== undefined
      ? clampFillOpacity(group.fillOpacity)
      : themeTokens.groupOpacity

  return {
    id: `__group__:${group.id}`,
    rect,
    zIndex: -10,
    orderIndex,
    color: customColor ?? themeTokens.groupColor,
    opacity,
    shape: 'rectangle',
    heterogeneous: false,
  }
}

function evaluateCandidateAcrossSamples(
  samples: RgbColor[],
  tone: ContrastTone,
): {
  titleColor: string
  bodyColor: string
  titleRgb: RgbColor
  minTitleRatio: number
  minBodyRatio: number
  avgTitleRatio: number
} {
  if (tone === 'light') {
    let minTitle = Infinity
    let minBody = Infinity
    let sumTitle = 0
    for (const sample of samples) {
      const tr = contrastRatio(LIGHT_TITLE_RGB, sample)
      const br = contrastRatio(LIGHT_BODY_RGB, sample)
      if (tr < minTitle) minTitle = tr
      if (br < minBody) minBody = br
      sumTitle += tr
    }
    const usePureForBody = minBody < WCAG_AA_NORMAL_TEXT && minTitle > minBody
    return {
      titleColor: AUTO_LIGHT_TITLE,
      bodyColor: usePureForBody ? AUTO_LIGHT_TITLE : AUTO_LIGHT_BODY,
      titleRgb: LIGHT_TITLE_RGB,
      minTitleRatio: minTitle,
      minBodyRatio: usePureForBody ? minTitle : minBody,
      avgTitleRatio: sumTitle / samples.length,
    }
  }

  let minTitle = Infinity
  let minBody = Infinity
  let minFallback = Infinity
  let sumTitle = 0
  let sumFallback = 0
  for (const sample of samples) {
    const tr = contrastRatio(DARK_TITLE_RGB, sample)
    const br = contrastRatio(DARK_BODY_RGB, sample)
    const fr = contrastRatio(FALLBACK_DARK_RGB, sample)
    if (tr < minTitle) minTitle = tr
    if (br < minBody) minBody = br
    if (fr < minFallback) minFallback = fr
    sumTitle += tr
    sumFallback += fr
  }

  if (minTitle < WCAG_AA_NORMAL_TEXT && minFallback >= WCAG_AA_NORMAL_TEXT) {
    return {
      titleColor: AUTO_FALLBACK_DARK,
      bodyColor: AUTO_FALLBACK_DARK,
      titleRgb: FALLBACK_DARK_RGB,
      minTitleRatio: minFallback,
      minBodyRatio: minFallback,
      avgTitleRatio: sumFallback / samples.length,
    }
  }

  const useTitleForBody = minBody < WCAG_AA_NORMAL_TEXT && minTitle > minBody
  return {
    titleColor: AUTO_DARK_TITLE,
    bodyColor: useTitleForBody ? AUTO_DARK_TITLE : AUTO_DARK_BODY,
    titleRgb: DARK_TITLE_RGB,
    minTitleRatio: minTitle,
    minBodyRatio: useTitleForBody ? minTitle : minBody,
    avgTitleRatio: sumTitle / samples.length,
  }
}

export function computeTextNodeContrast(params: {
  node: TextNodeRecord
  rect: ContrastRect
  zIndex: number
  orderIndex: number
  layers: BackdropLayer[]
  theme: ResolvedTheme
  /** Fundo final do canvas (exportação com cor sólida). Ausente usa o fundo do tema. */
  canvasColor?: string | null | undefined
}): TextContrastResult {
  const { node, rect, zIndex, orderIndex, layers, theme } = params
  const style = node.style as NodeStyleWithOptionalBody | undefined
  const hasManualTitle = Boolean(style?.titleColor && normalizeHexColor(style.titleColor))
  const hasManualBody = Boolean(style?.bodyColor && normalizeHexColor(style.bodyColor))
  const bothManual = hasManualTitle && hasManualBody

  const themeTokens = THEME_BACKGROUNDS[theme]
  const canvasBgRgb =
    (params.canvasColor ? hexToRgb(params.canvasColor) : null) ??
    hexToRgb(themeTokens.canvas) ?? { r: 28, g: 28, b: 27 }
  const ownFill = getTextNodeOwnFill(node, theme)
  const ownColorRgb = hexToRgb(ownFill.color) ?? canvasBgRgb

  if (ownFill.opacity >= 1) {
    const chosen = chooseAccessibleTextColors(ownColorRgb)
    return {
      titleColor: chosen.titleColor,
      bodyColor: chosen.bodyColor,
      tone: chosen.tone,
      effectiveBackground: rgbToHex(ownColorRgb),
      titleRatio: chosen.titleRatio,
      bodyRatio: chosen.bodyRatio,
      meetsWcagAa:
        chosen.titleRatio >= WCAG_AA_NORMAL_TEXT && chosen.bodyRatio >= WCAG_AA_NORMAL_TEXT,
      uncertain: false,
      uncertainReason: null,
      hasManualTitle,
      hasManualBody,
    }
  }

  const relevantLayers = layers
    .filter((layer) => {
      if (layer.id === node.id) {
        return false
      }
      if (layer.opacity <= 0 && !layer.heterogeneous) {
        return false
      }
      const isBehind =
        layer.zIndex < zIndex || (layer.zIndex === zIndex && layer.orderIndex < orderIndex)
      if (!isBehind) {
        return false
      }
      return rectsIntersect(rect, layer.rect)
    })
    .sort((a, b) => (a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : a.orderIndex - b.orderIndex))

  if (relevantLayers.length === 0) {
    const effectiveRgb = compositeOver(ownColorRgb, ownFill.opacity, canvasBgRgb)
    const chosen = chooseAccessibleTextColors(effectiveRgb)
    return {
      titleColor: chosen.titleColor,
      bodyColor: chosen.bodyColor,
      tone: chosen.tone,
      effectiveBackground: rgbToHex(effectiveRgb),
      titleRatio: chosen.titleRatio,
      bodyRatio: chosen.bodyRatio,
      meetsWcagAa:
        chosen.titleRatio >= WCAG_AA_NORMAL_TEXT && chosen.bodyRatio >= WCAG_AA_NORMAL_TEXT,
      uncertain: false,
      uncertainReason: null,
      hasManualTitle,
      hasManualBody,
    }
  }

  const sampleLayers = relevantLayers.map((layer) => ({
    layer,
    rgb: layer.color && layer.opacity > 0 ? hexToRgb(layer.color) : null,
  }))

  const sampleColors: RgbColor[] = []
  let hasHeterogeneousSample = false

  for (const vy of SAMPLE_STEPS) {
    for (const vx of SAMPLE_STEPS) {
      const px = rect.x + rect.width * vx
      const py = rect.y + rect.height * vy
      let backdrop = canvasBgRgb
      for (const { layer, rgb } of sampleLayers) {
        if (!pointInLayer(px, py, layer)) {
          continue
        }
        if (rgb) {
          backdrop = compositeOver(rgb, layer.opacity, backdrop)
        }
        if (layer.heterogeneous) {
          hasHeterogeneousSample = true
        }
      }
      sampleColors.push(
        ownFill.opacity > 0
          ? compositeOver(ownColorRgb, ownFill.opacity, backdrop)
          : backdrop,
      )
    }
  }

  const avgRgb: RgbColor = {
    r: Math.round(sampleColors.reduce((sum, c) => sum + c.r, 0) / sampleColors.length),
    g: Math.round(sampleColors.reduce((sum, c) => sum + c.g, 0) / sampleColors.length),
    b: Math.round(sampleColors.reduce((sum, c) => sum + c.b, 0) / sampleColors.length),
  }

  const lightEval = evaluateCandidateAcrossSamples(sampleColors, 'light')
  const darkEval = evaluateCandidateAcrossSamples(sampleColors, 'dark')

  const preferLight =
    lightEval.minTitleRatio > darkEval.minTitleRatio ||
    (lightEval.minTitleRatio === darkEval.minTitleRatio &&
      lightEval.avgTitleRatio >= darkEval.avgTitleRatio)

  const winner = preferLight ? lightEval : darkEval
  const tone: ContrastTone = preferLight ? 'light' : 'dark'

  let uncertain = false
  let uncertainReason: ContrastUncertainReason | null = null

  if (!bothManual) {
    if (hasHeterogeneousSample) {
      const overBlack = compositeOver(ownColorRgb, ownFill.opacity, FALLBACK_DARK_RGB)
      const overWhite = compositeOver(ownColorRgb, ownFill.opacity, PURE_WHITE_RGB)
      const worstOverImage = Math.min(
        contrastRatio(winner.titleRgb, overBlack),
        contrastRatio(winner.titleRgb, overWhite),
      )
      if (worstOverImage < WCAG_AA_NORMAL_TEXT) {
        uncertain = true
        uncertainReason = 'image-backdrop'
      }
    }

    if (
      !uncertain &&
      (winner.minTitleRatio < WCAG_AA_NORMAL_TEXT || winner.minBodyRatio < WCAG_AA_NORMAL_TEXT)
    ) {
      uncertain = true
      uncertainReason = 'mixed-backdrop'
    }
  }

  return {
    titleColor: winner.titleColor,
    bodyColor: winner.bodyColor,
    tone,
    effectiveBackground: rgbToHex(avgRgb),
    titleRatio: winner.minTitleRatio,
    bodyRatio: winner.minBodyRatio,
    meetsWcagAa:
      !uncertain &&
      winner.minTitleRatio >= WCAG_AA_NORMAL_TEXT &&
      winner.minBodyRatio >= WCAG_AA_NORMAL_TEXT,
    uncertain,
    uncertainReason,
    hasManualTitle,
    hasManualBody,
  }
}

// ===== Tema reativo compartilhado (um único MutationObserver por documento) =====

const themeListeners = new Set<() => void>()
let themeObserver: MutationObserver | null = null
let unsubscribePrefs: (() => void) | null = null

function readDocumentTheme(): ResolvedTheme {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light') {
    return 'light'
  }
  return 'dark'
}

function notifyThemeListeners(): void {
  for (const listener of themeListeners) {
    listener()
  }
}

function subscribeDocumentTheme(listener: () => void): () => void {
  themeListeners.add(listener)

  if (themeListeners.size === 1) {
    unsubscribePrefs = subscribeAppearancePreferences(notifyThemeListeners)
    if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
      themeObserver = new MutationObserver(() => {
        notifyThemeListeners()
      })
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      })
    }
  }

  return () => {
    themeListeners.delete(listener)
    if (themeListeners.size === 0) {
      themeObserver?.disconnect()
      themeObserver = null
      unsubscribePrefs?.()
      unsubscribePrefs = null
    }
  }
}

export function useResolvedBoardTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeDocumentTheme, readDocumentTheme, () => 'dark')
}

// ===== Extração de camadas do React Flow Store =====

function isNodeRecordLike(value: unknown): value is NodeRecord {
  if (!value || typeof value !== 'object') {
    return false
  }
  const candidate = value as { type?: unknown; position?: unknown; id?: unknown }
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.type === 'string' &&
    typeof candidate.position === 'object' &&
    candidate.position !== null
  )
}

function isGroupRecordLike(value: unknown): value is GroupRecord {
  if (!value || typeof value !== 'object') {
    return false
  }
  const candidate = value as { id?: unknown; canvasId?: unknown; name?: unknown }
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.canvasId === 'string' &&
    typeof candidate.name === 'string'
  )
}

function readFlowNodeRect(flowNode: Node, fallback?: { width: number; height: number }): ContrastRect {
  const width =
    flowNode.measured?.width ??
    (typeof flowNode.width === 'number' ? flowNode.width : undefined) ??
    fallback?.width ??
    240
  const height =
    flowNode.measured?.height ??
    (typeof flowNode.height === 'number' ? flowNode.height : undefined) ??
    fallback?.height ??
    120

  return {
    x: flowNode.position.x,
    y: flowNode.position.y,
    width,
    height,
  }
}

export function computeContrastFromFlowNodes(
  flowNodes: Node[],
  record: TextNodeRecord,
  theme: ResolvedTheme,
  canvasColor?: string | null,
): TextContrastResult {
  const ownFill = getTextNodeOwnFill(record, theme)
  if (ownFill.opacity >= 1) {
    return computeTextNodeContrast({
      canvasColor,
      node: record,
      rect: {
        x: record.position.x,
        y: record.position.y,
        width: record.width,
        height: record.height,
      },
      zIndex: record.zIndex + 5,
      orderIndex: 0,
      layers: [],
      theme,
    })
  }

  let targetRect: ContrastRect = {
    x: record.position.x,
    y: record.position.y,
    width: record.width,
    height: record.height,
  }
  let targetZIndex = record.zIndex + 5
  let targetOrderIndex = flowNodes.length

  for (let i = 0; i < flowNodes.length; i += 1) {
    const flowNode = flowNodes[i]
    if (flowNode.id === record.id) {
      targetRect = readFlowNodeRect(flowNode, { width: record.width, height: record.height })
      targetZIndex = typeof flowNode.zIndex === 'number' ? flowNode.zIndex : record.zIndex + 5
      targetOrderIndex = i
      break
    }
  }

  const layers: BackdropLayer[] = []

  for (let i = 0; i < flowNodes.length; i += 1) {
    const flowNode = flowNodes[i]
    if (flowNode.id === record.id) {
      continue
    }

    const data = flowNode.data as { record?: unknown; width?: number; height?: number } | undefined
    if (!data?.record) {
      continue
    }

    if (flowNode.type === 'group' && isGroupRecordLike(data.record)) {
      if (-10 > targetZIndex || (-10 === targetZIndex && i >= targetOrderIndex)) {
        continue
      }
      const rect = readFlowNodeRect(flowNode, {
        width: typeof data.width === 'number' ? data.width : 0,
        height: typeof data.height === 'number' ? data.height : 0,
      })
      if (rect.width > 0 && rect.height > 0 && rectsIntersect(targetRect, rect)) {
        layers.push(groupRecordToBackdropLayer(data.record, rect, i, theme))
      }
      continue
    }

    if (isNodeRecordLike(data.record)) {
      const effectiveZ =
        typeof flowNode.zIndex === 'number' ? flowNode.zIndex : data.record.zIndex + 5
      if (effectiveZ > targetZIndex || (effectiveZ === targetZIndex && i >= targetOrderIndex)) {
        continue
      }
      const rect = readFlowNodeRect(flowNode, {
        width: data.record.width,
        height: data.record.height,
      })
      if (!rectsIntersect(targetRect, rect)) {
        continue
      }
      layers.push(
        nodeRecordToBackdropLayer(
          {
            ...data.record,
            position: { x: rect.x, y: rect.y },
          },
          i,
          theme,
          rect.width,
          rect.height,
          effectiveZ,
        ),
      )
    }
  }

  return computeTextNodeContrast({
    canvasColor,
    node: record,
    rect: targetRect,
    zIndex: targetZIndex,
    orderIndex: targetOrderIndex,
    layers,
    theme,
  })
}

function serializeContrastResult(result: TextContrastResult): string {
  return [
    result.titleColor,
    result.bodyColor,
    result.tone,
    result.effectiveBackground,
    result.titleRatio.toFixed(2),
    result.bodyRatio.toFixed(2),
    result.meetsWcagAa ? '1' : '0',
    result.uncertain ? '1' : '0',
    result.uncertainReason ?? '',
    result.hasManualTitle ? '1' : '0',
    result.hasManualBody ? '1' : '0',
  ].join('|')
}

function deserializeContrastResult(serialized: string): TextContrastResult {
  const parts = serialized.split('|')
  const reason = parts[8]
  return {
    titleColor: parts[0] || AUTO_LIGHT_TITLE,
    bodyColor: parts[1] || AUTO_LIGHT_BODY,
    tone: parts[2] === 'dark' ? 'dark' : 'light',
    effectiveBackground: parts[3] || THEME_BACKGROUNDS.dark.canvas,
    titleRatio: Number.parseFloat(parts[4] || '1'),
    bodyRatio: Number.parseFloat(parts[5] || '1'),
    meetsWcagAa: parts[6] === '1',
    uncertain: parts[7] === '1',
    uncertainReason:
      reason === 'image-backdrop' || reason === 'mixed-backdrop' ? reason : null,
    hasManualTitle: parts[9] === '1',
    hasManualBody: parts[10] === '1',
  }
}

export function getUncertainContrastMessage(reason: ContrastUncertainReason | null): string {
  if (reason === 'image-backdrop') {
    return 'Contraste incerto sobre imagem ou miniatura. Ajuste a cor manualmente em Propriedades.'
  }
  return 'Contraste incerto sobre fundos mistos. Ajuste a cor manualmente em Propriedades.'
}

/**
 * Fundo final usado pela exportação visual (C7). Fora da exportação é nulo e
 * o contraste automático usa o fundo do tema.
 */
export const ContrastCanvasColorContext = createContext<string | null>(null)

export function useTextNodeContrast(record: TextNodeRecord): TextContrastResult {
  const theme = useResolvedBoardTheme()
  const canvasColor = useContext(ContrastCanvasColorContext)
  const ownFill = getTextNodeOwnFill(record, theme)
  const isOpaque = ownFill.opacity >= 1

  const opaqueResult = useMemo(() => {
    if (!isOpaque) {
      return null
    }
    return computeTextNodeContrast({
      canvasColor,
      node: record,
      rect: {
        x: record.position.x,
        y: record.position.y,
        width: record.width,
        height: record.height,
      },
      zIndex: record.zIndex + 5,
      orderIndex: 0,
      layers: [],
      theme,
    })
  }, [isOpaque, record, theme, canvasColor])

  const cacheRef = useRef<{
    nodes: Node[] | null
    record: TextNodeRecord | null
    theme: ResolvedTheme | null
    canvasColor: string | null
    serialized: string
  }>({
    nodes: null,
    record: null,
    theme: null,
    canvasColor: null,
    serialized: '',
  })

  const selector = useCallback(
    (state: ReactFlowState): string => {
      if (isOpaque) {
        return ''
      }
      const cache = cacheRef.current
      if (
        cache.nodes === state.nodes &&
        cache.record === record &&
        cache.theme === theme &&
        cache.canvasColor === canvasColor
      ) {
        return cache.serialized
      }
      const result = computeContrastFromFlowNodes(state.nodes, record, theme, canvasColor)
      const serialized = serializeContrastResult(result)
      cache.nodes = state.nodes
      cache.record = record
      cache.theme = theme
      cache.canvasColor = canvasColor
      cache.serialized = serialized
      return serialized
    },
    [isOpaque, record, theme, canvasColor],
  )

  const serialized = useStore(selector)

  return useMemo(() => {
    if (opaqueResult) {
      return opaqueResult
    }
    return deserializeContrastResult(serialized)
  }, [opaqueResult, serialized])
}
