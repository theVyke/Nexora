import type { CSSProperties } from 'react'
import type { NodeRecord, NodeStyle, RichText, TextNodeRecord } from '../../core/domain/canvas'

export type TextDescriptionState = 'absent' | 'open' | 'collapsed'

function hasRichTextContent(node: RichText | undefined): boolean {
  if (!node) {
    return false
  }
  if (typeof node.text === 'string' && node.text.trim().length > 0) {
    return true
  }
  if (!Array.isArray(node.content) || node.content.length === 0) {
    return false
  }
  return node.content.some((child) => hasRichTextContent(child))
}

export const TITLE_ONLY_DEFAULT_HEIGHT = 48
export const EXPANDED_NOTE_DEFAULT_HEIGHT = 152

type ProgressiveTextData = TextNodeRecord['data'] & {
  descriptionState?: TextDescriptionState
}

type ExtendedNodeStyle = NodeStyle & {
  bodyColor?: string
}

const HEX_COLOR_RE = /^#[\da-f]{6}$/i

export function getTextDescriptionState(
  node: TextNodeRecord,
): TextDescriptionState | undefined {
  const value = (node.data as ProgressiveTextData).descriptionState
  if (value === 'absent' || value === 'open' || value === 'collapsed') {
    return value
  }
  return undefined
}

export function isTextTitleOnly(node: NodeRecord): boolean {
  return node.type === 'text' && node.data.presentation === 'note' && getTextDescriptionState(node) === 'absent'
}

export function isTextDescriptionCollapsed(node: NodeRecord): boolean {
  return (
    node.type === 'text' &&
    node.data.presentation === 'note' &&
    getTextDescriptionState(node) === 'collapsed'
  )
}

export function isTextDescriptionHidden(node: NodeRecord): boolean {
  return isTextTitleOnly(node) || isTextDescriptionCollapsed(node)
}

export function canAddTextDescription(node: NodeRecord): boolean {
  return isTextTitleOnly(node)
}

export function canCollapseTextDescription(node: NodeRecord): boolean {
  if (node.type !== 'text' || node.data.presentation !== 'note') {
    return false
  }
  const state = getTextDescriptionState(node)
  if (state === 'absent' || state === 'collapsed') {
    return false
  }
  return hasRichTextContent(node.data.content)
}

export function canExpandTextDescription(node: NodeRecord): boolean {
  if (!isTextDescriptionCollapsed(node) || node.type !== 'text') {
    return false
  }
  return hasRichTextContent(node.data.content)
}

export function withTextDescriptionState(
  node: TextNodeRecord,
  nextState: TextDescriptionState | undefined,
): TextNodeRecord {
  const nextData: ProgressiveTextData = { ...node.data }
  if (nextState === undefined) {
    delete nextData.descriptionState
  } else {
    nextData.descriptionState = nextState
  }
  return {
    ...node,
    data: nextData,
  }
}

export function getBodyStyleFromNode(node: NodeRecord): CSSProperties | undefined {
  const bodyColor = (node.style as ExtendedNodeStyle | undefined)?.bodyColor
  if (typeof bodyColor === 'string' && HEX_COLOR_RE.test(bodyColor)) {
    return { color: bodyColor.toUpperCase() }
  }
  return undefined
}

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function findNormalizedMatchRange(
  source: string,
  query: string,
): { start: number; end: number } | null {
  const normalizedQuery = stripDiacritics(query).trim().replace(/\s+/g, ' ')
  if (!normalizedQuery) {
    return null
  }

  // Mapeia cada caractere normalizado de volta ao índice original em `source`
  const normChars: string[] = []
  const origIndices: number[] = []
  let prevWasSpace = false

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i] ?? ''
    if (/\s/.test(ch)) {
      if (normChars.length > 0 && !prevWasSpace) {
        normChars.push(' ')
        origIndices.push(i)
        prevWasSpace = true
      }
      continue
    }
    prevWasSpace = false
    const stripped = stripDiacritics(ch)
    for (let j = 0; j < stripped.length; j += 1) {
      normChars.push(stripped[j] ?? '')
      origIndices.push(i)
    }
  }

  const normalizedSource = normChars.join('')
  const matchIdx = normalizedSource.indexOf(normalizedQuery)
  if (matchIdx === -1) {
    return null
  }

  const start = origIndices[matchIdx] ?? 0
  const endNormIdx = matchIdx + normalizedQuery.length - 1
  const end = (origIndices[endNormIdx] ?? start) + 1
  return { start, end }
}

export function buildSearchMatchSnippet(
  text: string,
  query: string,
  maxLength = 96,
): { snippet: string; matched: boolean } {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) {
    return { snippet: '', matched: false }
  }

  const range = findNormalizedMatchRange(clean, query)
  if (!range) {
    if (clean.length <= maxLength) {
      return { snippet: clean, matched: false }
    }
    return { snippet: `${clean.slice(0, maxLength - 1).trimEnd()}…`, matched: false }
  }

  if (clean.length <= maxLength) {
    return { snippet: clean, matched: true }
  }

  const matchLen = range.end - range.start
  const contextBudget = Math.max(12, Math.floor((maxLength - matchLen) / 2))
  let sliceStart = Math.max(0, range.start - contextBudget)
  let sliceEnd = Math.min(clean.length, sliceStart + maxLength)

  if (sliceEnd - sliceStart < maxLength && sliceStart > 0) {
    sliceStart = Math.max(0, sliceEnd - maxLength)
  }

  const prefix = sliceStart > 0 ? '…' : ''
  const suffix = sliceEnd < clean.length ? '…' : ''
  const core = clean.slice(sliceStart, sliceEnd).trim()
  return {
    snippet: `${prefix}${core}${suffix}`,
    matched: true,
  }
}
