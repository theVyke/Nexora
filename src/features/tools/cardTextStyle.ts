import type { CSSProperties } from 'react'
import { noteFontFamily, type CardTypography } from '../../core/domain/noteFonts'

export function cardTextStyle(
  typography: CardTypography | undefined,
  field: 'title' | 'body',
): CSSProperties | undefined {
  if (!typography) return undefined
  const fontId = field === 'title' ? typography.titleFontId : typography.bodyFontId
  const fontSize = field === 'title' ? typography.titleFontSize : typography.bodyFontSize
  return {
    fontFamily: noteFontFamily(fontId),
    fontSize,
    lineHeight: fontSize === undefined ? undefined : field === 'title' ? 1.4 : 1.5,
    ...(field === 'body' && fontSize !== undefined ? { '--nx-note-body-size': `${fontSize}px` } : {}),
  }
}
