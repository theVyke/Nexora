import type { CSSProperties } from 'react'
import type { NodeRecord, NodeStyle } from '../../core/domain/canvas'

export const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i

export const DEFAULT_NODE_BACKGROUND = '#292929'
export const DEFAULT_NODE_BORDER = '#3A3A39'
export const DEFAULT_REFERENCE_BORDER = '#4A4A48'
export const DEFAULT_NODE_TITLE_COLOR = '#FFFFFF'
export const DEFAULT_NODE_BODY_COLOR = '#DCDBDB'
export const DEFAULT_NODE_FILL_OPACITY = 1

export type ResolvedNodeStyle = {
  backgroundColor: string
  borderColor: string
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

export function getDefaultNodeStyle(node: NodeRecord): ResolvedNodeStyle {
  return {
    backgroundColor: DEFAULT_NODE_BACKGROUND,
    borderColor: node.type === 'reference' ? DEFAULT_REFERENCE_BORDER : DEFAULT_NODE_BORDER,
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
  isBorderPreview: boolean
} {
  if (!supportsNodeProperties(node)) {
    return {
      cardStyle: undefined,
      titleStyle: undefined,
      bodyStyle: undefined,
      fillOpacityPercent: 0,
      isBorderPreview: false,
    }
  }

  const resolved = resolveNodeStyle(node)
  const normalizedPreview =
    selected && previewBorderColor ? normalizeHexColor(previewBorderColor) : null
  const isBorderPreview = normalizedPreview !== null
  const fillOpacityPercent = Math.round(resolved.fillOpacity * 100)
  const cardStyle: CSSProperties & { '--nexora-border-preview-color'?: string } = {}

  if (node.style?.backgroundColor !== undefined || node.style?.fillOpacity !== undefined) {
    cardStyle.backgroundColor = hexToRgba(resolved.backgroundColor, resolved.fillOpacity)
  }

  if (isBorderPreview) {
    cardStyle.borderColor = normalizedPreview
    cardStyle['--nexora-border-preview-color'] = normalizedPreview
  } else if (!selected && node.style?.borderColor !== undefined) {
    cardStyle.borderColor = resolved.borderColor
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
    isBorderPreview,
  }
}
