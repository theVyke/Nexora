import { useCallback, useContext, useEffect, useRef, type ChangeEvent, type RefObject } from 'react'
import type { CanvasSnapshot, NodeRecord, Position } from '../../core/domain/canvas'
import { checkImageSpace, validateImage } from '../../core/domain/imageAsset'
import { ImageRepositoryContext } from './ImageRepository'

import { IMAGE_MIN_MEDIA_HEIGHT } from './types'

type ImageNodeRecord = Extract<NodeRecord, { type: 'image' }>

export const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp'

const DEFAULT_IMAGE_WIDTH = 320
const MIN_IMAGE_WIDTH = 160
const MIN_IMAGE_HEIGHT = IMAGE_MIN_MEDIA_HEIGHT
const MAX_IMAGE_HEIGHT = 480

function createImageNodeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imagem-${crypto.randomUUID()}`
  }
  return `imagem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function createImageAssetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function formatInitialImageTitle(filename: string): string {
  const withoutPath = filename.split(/[\\/]/).pop() ?? ''
  const withoutExtension = withoutPath.replace(/\.[^./\\]+$/, '')
  const trimmed = withoutExtension.trim()
  return trimmed.length > 0 ? trimmed : 'Imagem'
}

export function computeInitialImageSize(
  pixelWidth: number,
  pixelHeight: number,
): { width: number; height: number } {
  if (!Number.isFinite(pixelWidth) || !Number.isFinite(pixelHeight) || pixelWidth <= 0 || pixelHeight <= 0) {
    return { width: DEFAULT_IMAGE_WIDTH, height: 240 }
  }

  const ratio = pixelWidth / pixelHeight
  let width = Math.max(MIN_IMAGE_WIDTH, Math.min(DEFAULT_IMAGE_WIDTH, Math.round(pixelWidth)))
  let height = Math.round(width / ratio)

  if (height > MAX_IMAGE_HEIGHT) {
    height = MAX_IMAGE_HEIGHT
    width = Math.max(MIN_IMAGE_WIDTH, Math.round(height * ratio))
    height = Math.max(MIN_IMAGE_HEIGHT, Math.round(width / ratio))
  } else if (height < MIN_IMAGE_HEIGHT) {
    height = MIN_IMAGE_HEIGHT
    width = Math.min(DEFAULT_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, Math.round(height * ratio)))
  }

  return {
    width: Math.max(MIN_IMAGE_WIDTH, Math.round(width)),
    height: Math.max(MIN_IMAGE_HEIGHT, Math.round(height)),
  }
}

function getImageErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
  }
  return 'Não foi possível inserir a imagem selecionada.'
}

export interface UseImageInsertionOptions {
  snapshotRef: RefObject<CanvasSnapshot>
  onCommit: (next: CanvasSnapshot) => void
  onInserted: (nodeId: string) => void
  onError: (message: string) => void
}

export interface UseImageInsertionResult {
  inputRef: RefObject<HTMLInputElement | null>
  accept: string
  openImagePicker: (point: Position) => void
  cancelImagePicker: () => void
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => void
}

export function useImageInsertion({
  snapshotRef,
  onCommit,
  onInserted,
  onError,
}: UseImageInsertionOptions): UseImageInsertionResult {
  const repository = useContext(ImageRepositoryContext)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const pendingPointRef = useRef<Position | null>(null)
  const requestSeqRef = useRef(0)

  // Decoding can outlive the canvas that opened the file picker.
  useEffect(() => () => { requestSeqRef.current += 1 }, [])

  const openImagePicker = useCallback((point: Position) => {
    pendingPointRef.current = {
      x: Math.round(point.x),
      y: Math.round(point.y),
    }
    const input = inputRef.current
    if (!input) {
      return
    }
    input.value = ''
    input.click()
  }, [])

  const cancelImagePicker = useCallback(() => {
    pendingPointRef.current = null
    requestSeqRef.current += 1
  }, [])

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null
      event.target.value = ''

      const point = pendingPointRef.current
      pendingPointRef.current = null

      if (!file || !point) {
        return
      }

      const seq = ++requestSeqRef.current

      const processFile = async () => {
        try {
          const { width: pixelWidth, height: pixelHeight } = await validateImage(file)
          if (seq !== requestSeqRef.current) {
            return
          }

          await checkImageSpace(file.size)
          if (seq !== requestSeqRef.current) {
            return
          }

          const assetId = createImageAssetId()
          if (!repository?.stageImage) {
            throw new Error('Armazenamento local indisponível para salvar a imagem.')
          }
          repository.stageImage(assetId, file)

          const currentSnapshot = snapshotRef.current
          const { width, height } = computeInitialImageSize(pixelWidth, pixelHeight)
          const now = Date.now()
          const nextNode: ImageNodeRecord = {
            id: createImageNodeId(),
            canvasId: currentSnapshot.canvas.id,
            type: 'image',
            position: point,
            width,
            height,
            zIndex: 0,
            schemaVersion: 1,
            createdAt: now,
            updatedAt: now,
            data: {
              title: formatInitialImageTitle(file.name),
              description: '',
              assetId,
              pixelWidth,
              pixelHeight,
              detailsVisible: false,
            },
          }

          onCommit({
            ...currentSnapshot,
            nodes: [...currentSnapshot.nodes, nextNode],
          })
          onInserted(nextNode.id)
        } catch (error: unknown) {
          if (seq !== requestSeqRef.current) {
            return
          }
          onError(getImageErrorMessage(error))
        }
      }

      void processFile()
    },
    [onCommit, onError, onInserted, repository, snapshotRef],
  )

  return {
    inputRef,
    accept: ACCEPTED_IMAGE_TYPES,
    openImagePicker,
    cancelImagePicker,
    handleFileChange,
  }
}
