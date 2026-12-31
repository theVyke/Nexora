import type { CSSProperties } from 'react'
import type {
  EdgeRecord,
  NodeRecord,
  NodeStyle,
  NodeStyleDefaultsMap,
  NodeStylePreset,
  NodeTypeKey,
  TextAlignment,
  TitleMark,
} from '../../core/domain/canvas'
import type { CardTypography } from '../../core/domain/noteFonts'

export const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i

export const DEFAULT_NODE_BACKGROUND = '#292929'
export const DEFAULT_NODE_BORDER = '#3A3A39'
export const DEFAULT_REFERENCE_BORDER = '#4A4A48'
export const DEFAULT_NODE_TITLE_COLOR = '#FFFFFF'
export const DEFAULT_NODE_BODY_COLOR = '#DCDBDB'
export const DEFAULT_NODE_FILL_OPACITY = 1
export const DEFAULT_NODE_BORDER_OPACITY = 1
export const DEFAULT_NODE_BORDER_RADIUS = 6

export type ResolvedNodeStyle = {
  backgroundColor: string
  borderColor: string
  borderOpacity: number
  borderRadius: number
  isBorderRadiusCustom: boolean
  titleColor: string
  bodyColor: string
  fillOpacity: number
  isTitleColorManual: boolean
  isBodyColorManual: boolean
}

function isFreeTextNode(node: NodeRecord): boolean {
  return node.type === 'text' && node.data.presentation === 'free'
}

export function supportsNodeProperties(_node: NodeRecord): boolean {
  return true
}

export function supportsBorderRadius(node: NodeRecord): boolean {
  return !(node.type === 'shape' && (node.data.kind === 'circle' || node.data.kind === 'triangle'))
}

export function getMaxBorderRadius(width: number, height: number): number {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 0
  return Math.max(0, Math.min(safeWidth, safeHeight) / 2)
}

export function clampBorderRadius(value: number): number {
  if (!Number.isFinite(value)) {
    return 0
  }
  return Math.max(0, Math.round(value * 100) / 100)
}

export function resolveEffectiveBorderRadius(node: NodeRecord, fallback = DEFAULT_NODE_BORDER_RADIUS): number {
  if (!supportsBorderRadius(node)) {
    return 0
  }
  const maxRadius = getMaxBorderRadius(node.width, node.height)
  const raw = node.style?.borderRadius
  if (raw === undefined || !Number.isFinite(raw)) {
    return Math.min(Math.max(0, fallback), maxRadius)
  }
  return Math.min(Math.max(0, raw), maxRadius)
}

export function getDefaultNodeStyle(node: NodeRecord): ResolvedNodeStyle {
  return {
    backgroundColor: DEFAULT_NODE_BACKGROUND,
    borderColor: node.type === 'reference' ? DEFAULT_REFERENCE_BORDER : DEFAULT_NODE_BORDER,
    borderOpacity: DEFAULT_NODE_BORDER_OPACITY,
    borderRadius: supportsBorderRadius(node)
      ? Math.min(DEFAULT_NODE_BORDER_RADIUS, getMaxBorderRadius(node.width, node.height))
      : 0,
    isBorderRadiusCustom: false,
    titleColor: DEFAULT_NODE_TITLE_COLOR,
    bodyColor: DEFAULT_NODE_BODY_COLOR,
    fillOpacity: DEFAULT_NODE_FILL_OPACITY,
    isTitleColorManual: false,
    isBodyColorManual: false,
  }
}

export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim()
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  if (!HEX_COLOR_PATTERN.test(withHash)) {
    return null
  }
  return withHash.toUpperCase()
}

export function clampFillOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_NODE_FILL_OPACITY
  }
  const clamped = Math.min(1, Math.max(0, value))
  return Math.round(clamped * 100) / 100
}

export function clampBorderOpacity(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_NODE_BORDER_OPACITY
  }
  const clamped = Math.min(1, Math.max(0, value))
  return Math.round(clamped * 100) / 100
}

export function resolveNodeStyle(node: NodeRecord): ResolvedNodeStyle {
  const defaults = getDefaultNodeStyle(node)
  if (!supportsNodeProperties(node) || !node.style) {
    return defaults
  }

  const normalizedBg =
    node.style.backgroundColor && HEX_COLOR_PATTERN.test(node.style.backgroundColor)
      ? node.style.backgroundColor.toUpperCase()
      : null
  const backgroundColor = normalizedBg ?? defaults.backgroundColor

  const borderColor =
    node.style.borderColor && HEX_COLOR_PATTERN.test(node.style.borderColor)
      ? node.style.borderColor.toUpperCase()
      : defaults.borderColor

  const borderOpacity =
    node.style.borderOpacity !== undefined
      ? clampBorderOpacity(node.style.borderOpacity)
      : defaults.borderOpacity

  const isBorderRadiusCustom =
    supportsBorderRadius(node) &&
    node.style.borderRadius !== undefined &&
    Number.isFinite(node.style.borderRadius)
  const borderRadius = isBorderRadiusCustom
    ? resolveEffectiveBorderRadius(node, DEFAULT_NODE_BORDER_RADIUS)
    : defaults.borderRadius

  const normalizedTitle =
    node.style.titleColor && HEX_COLOR_PATTERN.test(node.style.titleColor)
      ? node.style.titleColor.toUpperCase()
      : null
  const titleColor = normalizedTitle ?? defaults.titleColor
  const isTitleColorManual = normalizedTitle !== null

  const normalizedBody =
    node.style.bodyColor && HEX_COLOR_PATTERN.test(node.style.bodyColor)
      ? node.style.bodyColor.toUpperCase()
      : null
  const bodyColor = normalizedBody ?? defaults.bodyColor
  const isBodyColorManual = normalizedBody !== null

  let fillOpacity = defaults.fillOpacity
  if (node.style.fillOpacity !== undefined) {
    fillOpacity = clampFillOpacity(node.style.fillOpacity)
  } else if (isFreeTextNode(node) && normalizedBg !== null) {
    fillOpacity = 1
  }

  return {
    backgroundColor,
    borderColor,
    borderOpacity,
    borderRadius,
    isBorderRadiusCustom,
    titleColor,
    bodyColor,
    fillOpacity,
    isTitleColorManual,
    isBodyColorManual,
  }
}

export function normalizeNodeStyle(
  style: NodeStyle | undefined,
  node: NodeRecord,
): NodeStyle | undefined {
  if (!style || !supportsNodeProperties(node)) {
    return undefined
  }

  const defaults = getDefaultNodeStyle(node)
  const freeText = isFreeTextNode(node)
  const next: NodeStyle = {}

  if (style.backgroundColor !== undefined) {
    const normalized = normalizeHexColor(style.backgroundColor)
    if (normalized && (freeText || normalized !== defaults.backgroundColor)) {
      next.backgroundColor = normalized
    }
  }

  if (style.borderColor !== undefined) {
    const normalized = normalizeHexColor(style.borderColor)
    if (normalized && (freeText || normalized !== defaults.borderColor)) {
      next.borderColor = normalized
    }
  }

  if (style.borderOpacity !== undefined) {
    const clamped = clampBorderOpacity(style.borderOpacity)
    if (clamped !== DEFAULT_NODE_BORDER_OPACITY) {
      next.borderOpacity = clamped
    }
  }

  if (style.borderRadius !== undefined && supportsBorderRadius(node) && Number.isFinite(style.borderRadius)) {
    next.borderRadius = clampBorderRadius(style.borderRadius)
  }

  if (style.titleColor !== undefined) {
    const normalized = normalizeHexColor(style.titleColor)
    if (normalized) {
      next.titleColor = normalized
    }
  }

  if (style.bodyColor !== undefined) {
    const normalized = normalizeHexColor(style.bodyColor)
    if (normalized) {
      next.bodyColor = normalized
    }
  }

  if (style.fillOpacity !== undefined) {
    const clamped = clampFillOpacity(style.fillOpacity)
    const effectiveDefaultOpacity =
      freeText && next.backgroundColor !== undefined ? 1 : defaults.fillOpacity
    if (clamped !== effectiveDefaultOpacity) {
      next.fillOpacity = clamped
    }
  }

  return Object.keys(next).length > 0 ? next : undefined
}

export function areNodeStylesEqual(a: NodeStyle | undefined, b: NodeStyle | undefined): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.backgroundColor === b.backgroundColor &&
    a.borderColor === b.borderColor &&
    a.borderOpacity === b.borderOpacity &&
    a.borderRadius === b.borderRadius &&
    a.titleColor === b.titleColor &&
    a.bodyColor === b.bodyColor &&
    a.fillOpacity === b.fillOpacity
  )
}

export function hasCustomNodeStyle(node: NodeRecord): boolean {
  return normalizeNodeStyle(node.style, node) !== undefined
}

export function hexToRgba(hex: string, alpha: number): string {
  const normalized = normalizeHexColor(hex) ?? DEFAULT_NODE_BACKGROUND
  const r = Number.parseInt(normalized.slice(1, 3), 16)
  const g = Number.parseInt(normalized.slice(3, 5), 16)
  const b = Number.parseInt(normalized.slice(5, 7), 16)
  const safeAlpha = clampFillOpacity(alpha)
  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`
}

export function getCardVisualStyle(
  node: NodeRecord,
  selected: boolean,
  previewBorderColor?: string | null,
): {
  cardStyle: CSSProperties | undefined
  titleStyle: CSSProperties | undefined
  bodyStyle: CSSProperties | undefined
  fillOpacityPercent: number
  borderOpacityPercent: number
  borderRadius: number
  isBorderPreview: boolean
} {
  if (!supportsNodeProperties(node)) {
    return {
      cardStyle: undefined,
      titleStyle: undefined,
      bodyStyle: undefined,
      fillOpacityPercent: 0,
      borderOpacityPercent: 100,
      borderRadius: 0,
      isBorderPreview: false,
    }
  }

  const resolved = resolveNodeStyle(node)
  const normalizedPreview =
    selected && previewBorderColor ? normalizeHexColor(previewBorderColor) : null
  const isBorderPreview = normalizedPreview !== null
  const fillOpacityPercent = Math.round(resolved.fillOpacity * 100)
  const borderOpacityPercent = Math.round(resolved.borderOpacity * 100)
  const cardStyle: CSSProperties & {
    '--nexora-border-preview-color'?: string
    '--nexora-card-radius'?: string
  } = {}

  if (node.style?.backgroundColor !== undefined) {
    cardStyle.backgroundColor = hexToRgba(resolved.backgroundColor, resolved.fillOpacity)
  } else if (node.style?.fillOpacity !== undefined) {
    if (resolved.fillOpacity <= 0) {
      cardStyle.backgroundColor = 'transparent'
    } else if (resolved.fillOpacity >= 1) {
      cardStyle.backgroundColor = `var(--nexora-surface, ${DEFAULT_NODE_BACKGROUND})`
    } else {
      const percent = Math.round(resolved.fillOpacity * 10000) / 100
      cardStyle.backgroundColor = `color-mix(in srgb, var(--nexora-surface, ${DEFAULT_NODE_BACKGROUND}) ${percent}%, transparent)`
    }
  }

  const hasCustomBorderOpacity = node.style?.borderOpacity !== undefined
  const formattedBorderColor = (hex: string) =>
    resolved.borderOpacity < 1 ? hexToRgba(hex, resolved.borderOpacity) : hex

  if (isBorderPreview) {
    const previewColor = formattedBorderColor(normalizedPreview)
    cardStyle.borderColor = previewColor
    cardStyle['--nexora-border-preview-color'] = previewColor
  } else if (!selected && (node.style?.borderColor !== undefined || hasCustomBorderOpacity)) {
    cardStyle.borderColor = formattedBorderColor(resolved.borderColor)
  }

  if (resolved.isBorderRadiusCustom) {
    cardStyle.borderRadius = `${resolved.borderRadius}px`
    cardStyle['--nexora-card-radius'] = `${resolved.borderRadius}px`
  }

  const titleStyle: CSSProperties | undefined = resolved.isTitleColorManual
    ? { color: resolved.titleColor }
    : undefined

  const bodyStyle: CSSProperties | undefined = resolved.isBodyColorManual
    ? { color: resolved.bodyColor }
    : undefined

  return {
    cardStyle: Object.keys(cardStyle).length > 0 ? cardStyle : undefined,
    titleStyle,
    bodyStyle,
    fillOpacityPercent,
    borderOpacityPercent,
    borderRadius: resolved.borderRadius,
    isBorderPreview,
  }
}

export type ExtractedNodeStyle = {
  nodeType: NodeTypeKey
  style?: NodeStyle
  width: number
  height: number
  typography?: CardTypography
  titleAlignment?: TextAlignment
  titleMarks?: TitleMark[]
  presentation?: 'note' | 'free'
}

export type StyleDefaultScope = 'canvas' | 'project' | 'global' | 'system'

export type ResolvedScopedDefault = {
  scope: StyleDefaultScope
  preset: NodeStylePreset | null
}

export type NodeStyleBatchPatch = {
  style?: Partial<NodeStyle>
  resetStyle?: boolean
  typography?: Partial<CardTypography>
  titleAlignment?: TextAlignment
  titleMarks?: TitleMark[]
  titleMarkToggle?: { mark: TitleMark; enabled: boolean }
  width?: number
  height?: number
}

import {
  areEdgeLabelTypographiesEqual,
  cleanEdgeLabelTypography,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
} from './edges/edgeStyle'

export type EdgeStyleBatchPatch = Partial<
  Pick<
    EdgeRecord,
    | 'color'
    | 'path'
    | 'direction'
    | 'strokeWidth'
    | 'strokePattern'
    | 'strokeOpacity'
    | 'strokeFinish'
    | 'labelTypography'
  >
> & {
  labelMarkToggle?: { mark: TitleMark; enabled: boolean }
}

function cloneTypography(typography: CardTypography | undefined): CardTypography | undefined {
  if (!typography) return undefined
  return {
    titleFontId: typography.titleFontId,
    bodyFontId: typography.bodyFontId,
    ...(typography.titleFontSize !== undefined ? { titleFontSize: typography.titleFontSize } : {}),
    ...(typography.bodyFontSize !== undefined ? { bodyFontSize: typography.bodyFontSize } : {}),
  }
}

function areTypographiesEqual(a: CardTypography | undefined, b: CardTypography | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.titleFontId === b.titleFontId &&
    a.bodyFontId === b.bodyFontId &&
    a.titleFontSize === b.titleFontSize &&
    a.bodyFontSize === b.bodyFontSize
  )
}

function areTitleMarksEqual(a: TitleMark[] | undefined, b: TitleMark[] | undefined): boolean {
  if (a === b) return true
  const listA = a ?? []
  const listB = b ?? []
  if (listA.length !== listB.length) return false
  return listA.every((mark, index) => mark === listB[index])
}

function resolveImageAspectRatioForStyle(node: Extract<NodeRecord, { type: 'image' }>): number {
  const { pixelWidth, pixelHeight, crop } = node.data
  if (typeof pixelWidth === 'number' && pixelWidth > 0 && typeof pixelHeight === 'number' && pixelHeight > 0) {
    const natural = pixelWidth / pixelHeight
    if (crop && crop.width > 0 && crop.height > 0) {
      return Math.max(0.1, Math.min(20, natural * (crop.width / crop.height)))
    }
    return Math.max(0.1, Math.min(20, natural))
  }
  if (node.width > 0 && node.height > 0) {
    return Math.max(0.1, Math.min(20, node.width / node.height))
  }
  return 16 / 9
}

function computeStyledDimensions(
  target: NodeRecord,
  desiredWidth: number | undefined,
  desiredHeight: number | undefined,
  preserveAspectRatio: boolean,
): { width: number; height: number } {
  const nextWidth =
    desiredWidth !== undefined && Number.isFinite(desiredWidth) && desiredWidth > 0
      ? Math.round(desiredWidth)
      : target.width
  if (preserveAspectRatio && target.type === 'image') {
    const ratio = resolveImageAspectRatioForStyle(target)
    const nextHeight = Math.max(56, Math.round(nextWidth / ratio))
    return { width: nextWidth, height: nextHeight }
  }
  const nextHeight =
    desiredHeight !== undefined && Number.isFinite(desiredHeight) && desiredHeight > 0
      ? Math.round(desiredHeight)
      : target.height
  return { width: nextWidth, height: nextHeight }
}

/**
 * Extrai somente propriedades de estilo, dimensões e tipografia do cartão.
 * Nunca copia ID, posição, texto, mídia, recorte ou vínculos.
 */
export function extractNodeStyle(node: NodeRecord): ExtractedNodeStyle {
  const extracted: ExtractedNodeStyle = {
    nodeType: node.type,
    width: Math.round(node.width),
    height: Math.round(node.height),
  }
  const normalizedStyle = normalizeNodeStyle(node.style, node)
  if (normalizedStyle !== undefined) {
    extracted.style = { ...normalizedStyle }
  }

  const typography = cloneTypography(node.data.typography)
  if (typography !== undefined) {
    extracted.typography = typography
  }

  if (node.type === 'text') {
    extracted.presentation = node.data.presentation
    if (node.data.titleAlignment !== undefined) {
      extracted.titleAlignment = node.data.titleAlignment
    }
    if (node.data.titleMarks !== undefined && node.data.titleMarks.length > 0) {
      extracted.titleMarks = [...node.data.titleMarks]
    }
  } else if (node.type === 'shape') {
    if (node.data.titleAlignment !== undefined) {
      extracted.titleAlignment = node.data.titleAlignment
    }
    if (node.data.titleMarks !== undefined && node.data.titleMarks.length > 0) {
      extracted.titleMarks = [...node.data.titleMarks]
    }
  } else if (node.type === 'image') {
    if (node.data.titleMarks !== undefined && node.data.titleMarks.length > 0) {
      extracted.titleMarks = [...node.data.titleMarks]
    }
  }

  return extracted
}

/**
 * Aplica um estilo extraído a um cartão do mesmo tipo preservando ID, posição,
 * conteúdo textual, mídia, recorte e vínculos. Retorna `null` se o tipo divergir.
 */
export function applyExtractedNodeStyle(
  target: NodeRecord,
  source: ExtractedNodeStyle,
  options: { now?: number; preserveAspectRatio?: boolean } = {},
): NodeRecord | null {
  if (target.type !== source.nodeType) {
    return null
  }
  const now = options.now ?? Date.now()
  const preserveAspectRatio = options.preserveAspectRatio ?? target.type === 'image'

  const candidateStyle = source.style ? { ...source.style } : undefined
  const nextStyle = normalizeNodeStyle(candidateStyle, target)
  const { width: nextWidth, height: nextHeight } = computeStyledDimensions(
    target,
    source.width,
    source.height,
    preserveAspectRatio,
  )

  let changed =
    !areNodeStylesEqual(target.style, nextStyle) ||
    target.width !== nextWidth ||
    target.height !== nextHeight

  const buildBase = (): NodeRecord => {
    const { style: _removed, ...rest } = target
    const base = {
      ...rest,
      width: nextWidth,
      height: nextHeight,
      updatedAt: now,
    } as NodeRecord
    return nextStyle !== undefined ? { ...base, style: nextStyle } : base
  }

  if (target.type === 'text') {
    const nextPresentation = source.presentation ?? target.data.presentation
    const nextTypography = cloneTypography(source.typography)
    const nextAlignment = source.titleAlignment
    const nextMarks = source.titleMarks ? [...source.titleMarks] : undefined
    const dataChanged =
      nextPresentation !== target.data.presentation ||
      !areTypographiesEqual(target.data.typography, nextTypography) ||
      target.data.titleAlignment !== nextAlignment ||
      !areTitleMarksEqual(target.data.titleMarks, nextMarks)
    if (!changed && !dataChanged) return target
    changed = true
    const { typography: _t, titleAlignment: _a, titleMarks: _m, ...dataRest } = target.data
    return {
      ...(buildBase() as Extract<NodeRecord, { type: 'text' }>),
      data: {
        ...dataRest,
        presentation: nextPresentation,
        ...(nextTypography !== undefined ? { typography: nextTypography } : {}),
        ...(nextAlignment !== undefined ? { titleAlignment: nextAlignment } : {}),
        ...(nextMarks !== undefined && nextMarks.length > 0 ? { titleMarks: nextMarks } : {}),
      },
    }
  }

  if (target.type === 'shape') {
    const nextTypography = cloneTypography(source.typography)
    const nextAlignment = source.titleAlignment
    const nextMarks = source.titleMarks ? [...source.titleMarks] : undefined
    const dataChanged =
      !areTypographiesEqual(target.data.typography, nextTypography) ||
      target.data.titleAlignment !== nextAlignment ||
      !areTitleMarksEqual(target.data.titleMarks, nextMarks)
    if (!changed && !dataChanged) return target
    const { typography: _t, titleAlignment: _a, titleMarks: _m, ...dataRest } = target.data
    return {
      ...(buildBase() as Extract<NodeRecord, { type: 'shape' }>),
      data: {
        ...dataRest,
        ...(nextTypography !== undefined ? { typography: nextTypography } : {}),
        ...(nextAlignment !== undefined ? { titleAlignment: nextAlignment } : {}),
        ...(nextMarks !== undefined && nextMarks.length > 0 ? { titleMarks: nextMarks } : {}),
      },
    }
  }

  if (target.type === 'image') {
    const nextTypography = cloneTypography(source.typography)
    const nextMarks = source.titleMarks ? [...source.titleMarks] : undefined
    const dataChanged =
      !areTypographiesEqual(target.data.typography, nextTypography) ||
      !areTitleMarksEqual(target.data.titleMarks, nextMarks)
    if (!changed && !dataChanged) return target
    const { typography: _t, titleMarks: _m, ...dataRest } = target.data
    return {
      ...(buildBase() as Extract<NodeRecord, { type: 'image' }>),
      data: {
        ...dataRest,
        ...(nextTypography !== undefined ? { typography: nextTypography } : {}),
        ...(nextMarks !== undefined && nextMarks.length > 0 ? { titleMarks: nextMarks } : {}),
      },
    }
  }

  // subcanvas | reference
  const nextTypography = cloneTypography(source.typography)
  const dataChanged = !areTypographiesEqual(target.data.typography, nextTypography)
  if (!changed && !dataChanged) return target
  const { typography: _t, ...dataRest } = target.data
  return {
    ...(buildBase() as Extract<NodeRecord, { type: 'subcanvas' | 'reference' }>),
    data: {
      ...dataRest,
      ...(nextTypography !== undefined ? { typography: nextTypography } : {}),
    },
  }
}

export function toNodeStylePreset(extracted: ExtractedNodeStyle): NodeStylePreset {
  return {
    ...(extracted.style !== undefined ? { style: { ...extracted.style } } : {}),
    width: extracted.width,
    height: extracted.height,
    ...(extracted.typography !== undefined ? { typography: cloneTypography(extracted.typography) } : {}),
    ...(extracted.titleAlignment !== undefined ? { titleAlignment: extracted.titleAlignment } : {}),
    ...(extracted.titleMarks !== undefined && extracted.titleMarks.length > 0
      ? { titleMarks: [...extracted.titleMarks] }
      : {}),
    ...(extracted.presentation !== undefined ? { presentation: extracted.presentation } : {}),
  }
}

/**
 * Resolve o estilo padrão por tipo seguindo estritamente a precedência:
 * canvas → project → global → system.
 * Não mescla campos entre níveis diferentes.
 */
export function resolveScopedDefaultStyle(
  nodeType: NodeTypeKey,
  sources: {
    canvasDefaults?: NodeStyleDefaultsMap
    projectDefaults?: NodeStyleDefaultsMap
    globalDefaults?: NodeStyleDefaultsMap
  },
): ResolvedScopedDefault {
  if (sources.canvasDefaults?.[nodeType] !== undefined) {
    return { scope: 'canvas', preset: sources.canvasDefaults[nodeType] ?? null }
  }
  if (sources.projectDefaults?.[nodeType] !== undefined) {
    return { scope: 'project', preset: sources.projectDefaults[nodeType] ?? null }
  }
  if (sources.globalDefaults?.[nodeType] !== undefined) {
    return { scope: 'global', preset: sources.globalDefaults[nodeType] ?? null }
  }
  return { scope: 'system', preset: null }
}

/**
 * Aplica um preset de estilo padrão a um cartão recém-criado,
 * preservando proporção de imagens quando aplicável.
 */
export function applyPresetToNewNode<T extends NodeRecord>(
  node: T,
  preset: NodeStylePreset | null | undefined,
): T {
  if (!preset) return node
  const extracted: ExtractedNodeStyle = {
    nodeType: node.type,
    width: preset.width ?? node.width,
    height: preset.height ?? node.height,
    ...(preset.style !== undefined ? { style: preset.style } : {}),
    ...(preset.typography !== undefined ? { typography: preset.typography } : {}),
    ...(preset.titleAlignment !== undefined ? { titleAlignment: preset.titleAlignment } : {}),
    ...(preset.titleMarks !== undefined ? { titleMarks: preset.titleMarks } : {}),
    ...(preset.presentation !== undefined ? { presentation: preset.presentation } : {}),
  }
  const applied = applyExtractedNodeStyle(node, extracted, {
    now: node.updatedAt,
    preserveAspectRatio: node.type === 'image',
  })
  return (applied ?? node) as T
}

export function isHomogeneousNodeSelection(
  nodes: NodeRecord[],
  nodeIds: string[],
): { homogeneous: true; nodeType: NodeTypeKey; targets: NodeRecord[] } | { homogeneous: false } {
  if (nodeIds.length === 0) {
    return { homogeneous: false }
  }
  const idSet = new Set(nodeIds)
  const targets = nodes.filter((node) => idSet.has(node.id))
  if (targets.length !== idSet.size) {
    return { homogeneous: false }
  }
  const firstType = targets[0]!.type
  if (!targets.every((node) => node.type === firstType)) {
    return { homogeneous: false }
  }
  return { homogeneous: true, nodeType: firstType, targets }
}

/**
 * Aplica um patch parcial a uma seleção homogênea de cartões em uma única operação.
 * Se algum ID não existir mais ou se houver tipos mistos, retorna o mesmo snapshot
 * sem aplicação parcial.
 */
export function applyNodeStyleBatch<
  TSnapshot extends { nodes: NodeRecord[] },
>(
  snapshot: TSnapshot,
  nodeIds: string[],
  patch: NodeStyleBatchPatch,
  now = Date.now(),
): TSnapshot {
  const check = isHomogeneousNodeSelection(snapshot.nodes, nodeIds)
  if (!check.homogeneous) {
    return snapshot
  }
  const targetIdSet = new Set(nodeIds)
  let anyChanged = false

  const nextNodes = snapshot.nodes.map((node) => {
    if (!targetIdSet.has(node.id)) {
      return node
    }
    let nextNode: NodeRecord = node
    let nodeChanged = false

    if (patch.resetStyle) {
      if (node.style !== undefined) {
        const { style: _removed, ...rest } = nextNode
        nextNode = rest as NodeRecord
        nodeChanged = true
      }
    } else if (patch.style) {
      const merged = normalizeNodeStyle({ ...(node.style ?? {}), ...patch.style }, node)
      if (!areNodeStylesEqual(node.style, merged)) {
        if (merged === undefined) {
          const { style: _removed, ...rest } = nextNode
          nextNode = rest as NodeRecord
        } else {
          nextNode = { ...nextNode, style: merged }
        }
        nodeChanged = true
      }
    }

    if (patch.width !== undefined || patch.height !== undefined) {
      const dims = computeStyledDimensions(
        nextNode,
        patch.width,
        patch.height,
        nextNode.type === 'image',
      )
      if (dims.width !== nextNode.width || dims.height !== nextNode.height) {
        nextNode = { ...nextNode, width: dims.width, height: dims.height }
        nodeChanged = true
      }
    }

    if (patch.typography) {
      const currentTypo = nextNode.data.typography ?? { titleFontId: 'inter', bodyFontId: 'inter' }
      const mergedTypo: CardTypography = {
        ...currentTypo,
        ...patch.typography,
      }
      const nextTypo: CardTypography = {
        titleFontId: mergedTypo.titleFontId,
        bodyFontId: mergedTypo.bodyFontId,
        ...(mergedTypo.titleFontSize !== undefined ? { titleFontSize: mergedTypo.titleFontSize } : {}),
        ...(mergedTypo.bodyFontSize !== undefined ? { bodyFontSize: mergedTypo.bodyFontSize } : {}),
      }
      if (!areTypographiesEqual(nextNode.data.typography, nextTypo)) {
        nextNode = {
          ...nextNode,
          data: {
            ...nextNode.data,
            typography: nextTypo,
          },
        } as NodeRecord
        nodeChanged = true
      }
    }

    if (patch.titleAlignment !== undefined && (nextNode.type === 'text' || nextNode.type === 'shape')) {
      if (nextNode.data.titleAlignment !== patch.titleAlignment) {
        nextNode = {
          ...nextNode,
          data: {
            ...nextNode.data,
            titleAlignment: patch.titleAlignment,
          },
        } as NodeRecord
        nodeChanged = true
      }
    }

    if (patch.titleMarks !== undefined && (nextNode.type === 'text' || nextNode.type === 'shape' || nextNode.type === 'image')) {
      if (!areTitleMarksEqual(nextNode.data.titleMarks, patch.titleMarks)) {
        const nextData = { ...nextNode.data }
        if (patch.titleMarks.length > 0) {
          nextData.titleMarks = [...patch.titleMarks]
        } else {
          delete nextData.titleMarks
        }
        nextNode = {
          ...nextNode,
          data: nextData,
        } as NodeRecord
        nodeChanged = true
      }
    }

    if (patch.titleMarkToggle !== undefined && (nextNode.type === 'text' || nextNode.type === 'shape' || nextNode.type === 'image')) {
      const { mark, enabled } = patch.titleMarkToggle
      const currentMarks = nextNode.data.titleMarks ?? []
      const hasMark = currentMarks.includes(mark)
      if (hasMark !== enabled) {
        const nextMarks = enabled
          ? [...currentMarks, mark]
          : currentMarks.filter((item) => item !== mark)
        const nextData = { ...nextNode.data }
        if (nextMarks.length > 0) {
          nextData.titleMarks = nextMarks
        } else {
          delete nextData.titleMarks
        }
        nextNode = {
          ...nextNode,
          data: nextData,
        } as NodeRecord
        nodeChanged = true
      }
    }

    if (!nodeChanged) {
      return node
    }
    anyChanged = true
    return { ...nextNode, updatedAt: now }
  })

  if (!anyChanged) {
    return snapshot
  }
  return { ...snapshot, nodes: nextNodes }
}

/**
 * Aplica apenas as propriedades informadas a um lote de conexões.
 * Impede aplicação parcial caso algum alvo não exista mais no snapshot.
 */
export function applyEdgeStyleBatch<
  TSnapshot extends { edges: EdgeRecord[] },
>(
  snapshot: TSnapshot,
  edgeIds: string[],
  patch: EdgeStyleBatchPatch,
  now = Date.now(),
): TSnapshot {
  const uniqueIds = Array.from(new Set(edgeIds))
  if (uniqueIds.length === 0) {
    return snapshot
  }
  const existingIds = new Set(snapshot.edges.map((edge) => edge.id))
  if (uniqueIds.some((id) => !existingIds.has(id))) {
    return snapshot
  }

  const idSet = new Set(uniqueIds)
  let anyChanged = false

  const nextEdges = snapshot.edges.map((edge) => {
    if (!idSet.has(edge.id)) {
      return edge
    }
    let updated = edge
    let edgeChanged = false

    if (patch.color !== undefined) {
      const normalized = normalizeHexColor(patch.color)
      if (normalized && normalized !== edge.color.toUpperCase()) {
        updated = { ...updated, color: normalized }
        edgeChanged = true
      }
    }
    if (patch.path !== undefined && patch.path !== edge.path) {
      updated = { ...updated, path: patch.path }
      edgeChanged = true
    }
    if (patch.direction !== undefined && patch.direction !== edge.direction) {
      updated = { ...updated, direction: patch.direction }
      edgeChanged = true
    }
    if (patch.strokeWidth !== undefined && Number.isFinite(patch.strokeWidth)) {
      const clamped = Math.round(Math.min(8, Math.max(0.5, patch.strokeWidth)) * 10) / 10
      if (clamped !== updated.strokeWidth) {
        updated = { ...updated, strokeWidth: clamped }
        edgeChanged = true
      }
    }
    if (patch.strokePattern !== undefined && patch.strokePattern !== updated.strokePattern) {
      updated = { ...updated, strokePattern: patch.strokePattern }
      edgeChanged = true
    }
    if ('strokeOpacity' in patch && patch.strokeOpacity !== undefined && Number.isFinite(patch.strokeOpacity)) {
      const nextOpacity = normalizeEdgeStrokeOpacity(patch.strokeOpacity)
      if (nextOpacity !== updated.strokeOpacity) {
        updated = { ...updated, strokeOpacity: nextOpacity }
        edgeChanged = true
      }
    }
    if ('strokeFinish' in patch && patch.strokeFinish !== undefined) {
      const nextFinish = normalizeEdgeStrokeFinish(patch.strokeFinish)
      if (nextFinish !== updated.strokeFinish) {
        updated = { ...updated, strokeFinish: nextFinish }
        edgeChanged = true
      }
    }
    if ('labelTypography' in patch && patch.labelTypography !== undefined) {
      const mergedTypography = cleanEdgeLabelTypography({
        ...updated.labelTypography,
        ...patch.labelTypography,
      })
      if (!areEdgeLabelTypographiesEqual(updated.labelTypography, mergedTypography)) {
        if (mergedTypography) {
          updated = { ...updated, labelTypography: mergedTypography }
        } else {
          const rest = { ...updated }
          delete rest.labelTypography
          updated = rest
        }
        edgeChanged = true
      }
    }
    if (patch.labelMarkToggle) {
      const { mark, enabled } = patch.labelMarkToggle
      const currentMarks = updated.labelTypography?.marks ?? []
      const hasMark = currentMarks.includes(mark)
      if (enabled !== hasMark) {
        const nextMarks = enabled
          ? [...currentMarks, mark]
          : currentMarks.filter((m) => m !== mark)
        const nextTypography = cleanEdgeLabelTypography({
          ...updated.labelTypography,
          marks: nextMarks,
        })
        if (nextTypography) {
          updated = { ...updated, labelTypography: nextTypography }
        } else {
          const rest = { ...updated }
          delete rest.labelTypography
          updated = rest
        }
        edgeChanged = true
      }
    }

    if (!edgeChanged) {
      return edge
    }
    anyChanged = true
    return { ...updated, updatedAt: now }
  })

  if (!anyChanged) {
    return snapshot
  }
  return { ...snapshot, edges: nextEdges }
}
