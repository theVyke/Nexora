import type { CSSProperties } from 'react'
import type { TitleMark } from '../../core/domain/canvas'

export function getTitleMarkStyle(marks: readonly TitleMark[] = []): CSSProperties {
  return {
    fontWeight: marks.includes('bold') ? 700 : undefined,
    fontStyle: marks.includes('italic') ? 'italic' : undefined,
    textDecorationLine: marks.includes('strike') ? 'line-through' : undefined,
  }
}
