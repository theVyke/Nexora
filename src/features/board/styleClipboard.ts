import { useSyncExternalStore } from 'react'
import type { ExtractedNodeStyle } from './nodeStyle'

/**
 * Área de transferência de estilo compartilhada em memória durante a sessão,
 * permitindo copiar o estilo de um cartão e aplicá-lo em outro canvas ou subcanvas.
 */
let currentCopiedStyle: ExtractedNodeStyle | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) {
    listener()
  }
}

export function getCopiedNodeStyle(): ExtractedNodeStyle | null {
  return currentCopiedStyle
}

export function setCopiedNodeStyle(style: ExtractedNodeStyle | null): void {
  currentCopiedStyle = style
  emit()
}

export function clearCopiedNodeStyle(): void {
  currentCopiedStyle = null
  emit()
}

export function subscribeCopiedNodeStyle(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useCopiedNodeStyle(): ExtractedNodeStyle | null {
  return useSyncExternalStore(
    subscribeCopiedNodeStyle,
    getCopiedNodeStyle,
    () => null,
  )
}
