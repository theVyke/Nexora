import type { NodeRecord } from '../../core/domain/canvas'
import { isTextDescriptionHidden } from './progressiveNotes'
import {
  computeImageMediaHeight,
  getImageEffectiveRatio,
  IMAGE_MIN_MEDIA_HEIGHT,
} from './types'

export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const

export type ResizeHandle = (typeof RESIZE_HANDLES)[number]

export type NodeRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ResizeLimits = {
  minWidth: number
  minHeight: number
  proportional: boolean
  aspectRatio?: number
  fixedExtraHeight?: number
  autoContentHeight: boolean
}

export type ResizePreview = {
  nodeId: string
  handle: ResizeHandle
  startRect: NodeRect
  rect: NodeRect
  lockSquare?: boolean
}

export function supportsSquareAspectLock(node: NodeRecord): boolean {
  return node.type === 'shape' && node.data.kind === 'circle'
}

export function getResizeLimits(node: NodeRecord): ResizeLimits {
  switch (node.type) {
    case 'text':
      if (node.data.presentation === 'free') {
        return {
          minWidth: 120,
          minHeight: 28,
          proportional: false,
          autoContentHeight: true,
        }
      }
      return {
        minWidth: 180,
        minHeight: isTextDescriptionHidden(node) ? 44 : 96,
        proportional: false,
        autoContentHeight: true,
      }
    case 'image': {
      const effectiveRatio = getImageEffectiveRatio(node)
      const showDetails = node.data.detailsVisible !== false
      const minWidth = 160
      if (!showDetails) {
        return {
          minWidth,
          minHeight: IMAGE_MIN_MEDIA_HEIGHT,
          proportional: true,
          aspectRatio: effectiveRatio,
          autoContentHeight: false,
        }
      }
      const currentMediaHeight = computeImageMediaHeight(node.width, effectiveRatio)
      const fixedExtraHeight = Math.max(0, Math.round(node.height - currentMediaHeight))
      return {
        minWidth,
        minHeight: IMAGE_MIN_MEDIA_HEIGHT + fixedExtraHeight,
        proportional: true,
        aspectRatio: effectiveRatio,
        fixedExtraHeight,
        autoContentHeight: true,
      }
    }
    case 'subcanvas':
      return {
        minWidth: 200,
        minHeight: 160,
        proportional: false,
        autoContentHeight: false,
      }
    case 'reference':
      return {
        minWidth: 180,
        minHeight: 88,
        proportional: false,
        autoContentHeight: false,
      }
    case 'shape':
      return {
        minWidth: 32,
        minHeight: 32,
        proportional: false,
        autoContentHeight: false,
      }
  }
}

export function computeResizedRect(params: {
  startRect: NodeRect
  handle: ResizeHandle
  dx: number
  dy: number
  limits: ResizeLimits
  minContentHeight?: number
  lockSquare?: boolean
}): NodeRect {
  const { startRect, handle, dx, dy, limits, minContentHeight, lockSquare = false } = params
  const right = startRect.x + startRect.width
  const bottom = startRect.y + startRect.height
  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')

  if (limits.proportional || lockSquare) {
    const extraHeight = lockSquare ? 0 : (limits.fixedExtraHeight ?? 0)
    const minMediaHeight = Math.max(1, limits.minHeight - extraHeight)
    const aspectRatio = lockSquare
      ? 1
      : (limits.aspectRatio ??
        (startRect.height - extraHeight > 0
          ? startRect.width / (startRect.height - extraHeight)
          : 1))
    const effectiveMinWidth = Math.max(limits.minWidth, Math.ceil(minMediaHeight * aspectRatio))
    const effectiveMinMediaHeight = Math.max(minMediaHeight, Math.ceil(effectiveMinWidth / aspectRatio))

    let nextWidth = startRect.width
    let nextMediaHeight = Math.max(effectiveMinMediaHeight, startRect.height - extraHeight)

    if ((hasE || hasW) && !(hasN || hasS)) {
      const rawWidth = hasE ? startRect.width + dx : startRect.width - dx
      nextWidth = Math.max(effectiveMinWidth, Math.round(rawWidth))
      nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
    } else if ((hasN || hasS) && !(hasE || hasW)) {
      const rawMediaHeight = (hasS ? startRect.height + dy : startRect.height - dy) - extraHeight
      nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(rawMediaHeight))
      nextWidth = Math.max(effectiveMinWidth, Math.round(nextMediaHeight * aspectRatio))
      nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
    } else {
      const rawWidth = hasE ? startRect.width + dx : startRect.width - dx
      const startMediaHeight = Math.max(1, startRect.height - extraHeight)
      const rawMediaHeight = (hasS ? startRect.height + dy : startRect.height - dy) - extraHeight
      const relX = startRect.width > 0 ? Math.abs(rawWidth - startRect.width) / startRect.width : 0
      const relY = Math.abs(rawMediaHeight - startMediaHeight) / startMediaHeight

      if (relX >= relY) {
        nextWidth = Math.max(effectiveMinWidth, Math.round(rawWidth))
        nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
      } else {
        nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(rawMediaHeight))
        nextWidth = Math.max(effectiveMinWidth, Math.round(nextMediaHeight * aspectRatio))
        nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
      }
    }

    const nextHeight = nextMediaHeight + extraHeight
    const nextX = hasW ? right - nextWidth : startRect.x
    const nextY = hasN ? bottom - nextHeight : startRect.y

    return {
      x: Math.round(nextX),
      y: Math.round(nextY),
      width: nextWidth,
      height: nextHeight,
    }
  }

  const effectiveMinHeight =
    limits.autoContentHeight && minContentHeight !== undefined
      ? Math.max(limits.minHeight, Math.ceil(minContentHeight))
      : limits.minHeight

  let nextWidth = startRect.width
  let nextX = startRect.x
  if (hasE) {
    nextWidth = Math.max(limits.minWidth, Math.round(startRect.width + dx))
    nextX = startRect.x
  } else if (hasW) {
    nextWidth = Math.max(limits.minWidth, Math.round(startRect.width - dx))
    nextX = right - nextWidth
  }

  let nextHeight = startRect.height
  let nextY = startRect.y
  if (hasS) {
    nextHeight = Math.max(effectiveMinHeight, Math.round(startRect.height + dy))
    nextY = startRect.y
  } else if (hasN) {
    nextHeight = Math.max(effectiveMinHeight, Math.round(startRect.height - dy))
    nextY = bottom - nextHeight
  }

  return {
    x: Math.round(nextX),
    y: Math.round(nextY),
    width: nextWidth,
    height: nextHeight,
  }
}

export function computeNumericResize(params: {
  node: NodeRecord
  requestedWidth: number
  requestedHeight: number
  changedAxis?: 'width' | 'height'
  minContentHeight?: number
  lockSquare?: boolean
}): { width: number; height: number } {
  const {
    node,
    requestedWidth,
    requestedHeight,
    changedAxis,
    minContentHeight,
    lockSquare = false,
  } = params
  const limits = getResizeLimits(node)
  const safeWidth = Number.isFinite(requestedWidth) ? requestedWidth : node.width
  const safeHeight = Number.isFinite(requestedHeight) ? requestedHeight : node.height

  if (limits.proportional || lockSquare) {
    const extraHeight = lockSquare ? 0 : (limits.fixedExtraHeight ?? 0)
    const minMediaHeight = Math.max(1, limits.minHeight - extraHeight)
    const aspectRatio = lockSquare
      ? 1
      : (limits.aspectRatio ??
        (node.height - extraHeight > 0 ? node.width / (node.height - extraHeight) : 1))
    const effectiveMinWidth = Math.max(limits.minWidth, Math.ceil(minMediaHeight * aspectRatio))
    const effectiveMinMediaHeight = Math.max(minMediaHeight, Math.ceil(effectiveMinWidth / aspectRatio))

    if (changedAxis === 'height') {
      const nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(safeHeight - extraHeight))
      const nextWidth = Math.max(effectiveMinWidth, Math.round(nextMediaHeight * aspectRatio))
      const syncedMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
      return { width: nextWidth, height: syncedMediaHeight + extraHeight }
    }

    const nextWidth = Math.max(effectiveMinWidth, Math.round(safeWidth))
    const nextMediaHeight = Math.max(effectiveMinMediaHeight, Math.round(nextWidth / aspectRatio))
    return { width: nextWidth, height: nextMediaHeight + extraHeight }
  }

  const effectiveMinHeight =
    limits.autoContentHeight && minContentHeight !== undefined
      ? Math.max(limits.minHeight, Math.ceil(minContentHeight))
      : limits.minHeight

  return {
    width: Math.max(limits.minWidth, Math.round(safeWidth)),
    height: Math.max(effectiveMinHeight, Math.round(safeHeight)),
  }
}
