import { useCallback, useContext, useEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react'
import type { CanvasSnapshot, NodeRecord, NodeStylePreset, Position } from '../../core/domain/canvas'
import { checkImageSpace, validateImage } from '../../core/domain/imageAsset'
import { ImageRepositoryContext } from './ImageRepository'
import { applyPresetToNewNode } from './nodeStyle'

import { IMAGE_MIN_MEDIA_HEIGHT } from './types'

type ImageNodeRecord = Extract<NodeRecord, { type: 'image' }>

export const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp'
export const IMAGE_BATCH_CONFIRM_THRESHOLD = 10
export const IMAGE_CASCADE_STEP = 28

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

function inferImageTitleFromUrl(url: string): string {
  if (url.startsWith('data:')) {
    return 'Imagem da web'
  }
  try {
    const parsed = new URL(url)
    const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() ?? ''
    if (!lastSegment) {
      return 'Imagem da web'
    }
    return formatInitialImageTitle(decodeURIComponent(lastSegment))
  } catch {
    return 'Imagem da web'
  }
}

function isSupportedRemoteImageUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) {
    return false
  }
  if (trimmed.startsWith('data:image/')) {
    return true
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    return true
  }
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], .ProseMirror, .nexora-note-editor, .nexora-image-editor, [role="dialog"], [role="alertdialog"]',
    ),
  )
}

export function extractImageFilesFromDataTransfer(dataTransfer: DataTransfer | null | undefined): File[] {
  if (!dataTransfer) {
    return []
  }

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    return Array.from(dataTransfer.files)
  }

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    const files: File[] = []
    for (const item of Array.from(dataTransfer.items)) {
      if (item.kind !== 'file') {
        continue
      }
      const file = item.getAsFile()
      if (file) {
        files.push(file)
      }
    }
    return files
  }

  return []
}

export function extractWebImageUrlsFromDataTransfer(
  dataTransfer: DataTransfer | null | undefined,
): string[] {
  if (!dataTransfer) {
    return []
  }

  const seen = new Set<string>()
  const urls: string[] = []
  const addUrl = (candidate: string) => {
    const normalized = candidate.trim()
    if (!normalized || seen.has(normalized) || !isSupportedRemoteImageUrl(normalized)) {
      return
    }
    seen.add(normalized)
    urls.push(normalized)
  }

  // 1) Extrai <img src="..."> de HTML arrastado da web
  const html = typeof dataTransfer.getData === 'function' ? dataTransfer.getData('text/html') : ''
  if (html) {
    const imgSrcRegex = /<img[^>]+src=["']([^"']+)["']/gi
    let match = imgSrcRegex.exec(html)
    while (match !== null) {
      const candidate = match[1]
      if (candidate) {
        addUrl(candidate.replace(/&amp;/g, '&'))
      }
      match = imgSrcRegex.exec(html)
    }
  }

  // 2) Fallback: text/uri-list (ignora comentários iniciados por '#')
  if (urls.length === 0) {
    const uriList =
      typeof dataTransfer.getData === 'function' ? dataTransfer.getData('text/uri-list') : ''
    if (uriList) {
      for (const line of uriList.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('#')) {
          continue
        }
        addUrl(trimmed)
      }
    }
  }

  return urls
}

export function hasPotentialWebImageDrag(dataTransfer: DataTransfer | null | undefined): boolean {
  if (!dataTransfer) {
    return false
  }
  const types = Array.from(dataTransfer.types ?? [])
  return types.includes('Files') || types.includes('text/html') || types.includes('text/uri-list')
}

async function fetchRemoteImageAsFile(url: string): Promise<File> {
  let response: Response
  try {
    response = await fetch(url, { mode: 'cors' })
  } catch {
    throw new Error(
      'Não foi possível baixar a imagem da web. O site pode bloquear o acesso por CORS ou estar offline. Use um arquivo local.',
    )
  }

  if (!response.ok) {
    throw new Error(
      `Não foi possível baixar a imagem da web (HTTP ${response.status}). Use um arquivo local.`,
    )
  }

  const blob = await response.blob()
  const contentTypeHeader = response.headers?.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? ''
  const resolvedType = (blob.type || contentTypeHeader).trim().toLowerCase()
  const title = inferImageTitleFromUrl(url)
  return new File([blob], title, { type: resolvedType })
}

export interface PendingImageBatch {
  count: number
  point: Position
  files: File[]
  urls: string[]
  source: 'local' | 'web'
}

export interface RemoteImageFailure {
  message: string
  point: Position
}

export interface UseImageInsertionOptions {
  snapshotRef: RefObject<CanvasSnapshot>
  onCommit: (next: CanvasSnapshot) => void
  onInserted: (nodeId: string, nodeIds: string[]) => void
  onError: (message: string) => void
  resolveImagePreset?: () => NodeStylePreset | null
}

export interface UseImageInsertionResult {
  inputRef: RefObject<HTMLInputElement | null>
  accept: string
  pendingBatch: PendingImageBatch | null
  remoteFailure: RemoteImageFailure | null
  openImagePicker: (point: Position) => void
  cancelImagePicker: () => void
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  importFiles: (files: File[], point: Position) => void
  importWebUrls: (urls: string[], point: Position) => void
  confirmPendingBatch: () => void
  cancelPendingBatch: () => void
  dismissRemoteFailure: () => void
  chooseLocalFileAfterRemoteFailure: () => void
}

type ValidatedImageEntry = {
  file: File
  title: string
  pixelWidth: number
  pixelHeight: number
}

export function useImageInsertion({
  snapshotRef,
  onCommit,
  onInserted,
  onError,
  resolveImagePreset,
}: UseImageInsertionOptions): UseImageInsertionResult {
  const repository = useContext(ImageRepositoryContext)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const pendingPointRef = useRef<Position | null>(null)
  const requestSeqRef = useRef(0)

  const [pendingBatch, setPendingBatch] = useState<PendingImageBatch | null>(null)
  const [remoteFailure, setRemoteFailure] = useState<RemoteImageFailure | null>(null)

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

  const commitValidatedEntries = useCallback(
    async (
      entries: ValidatedImageEntry[],
      point: Position,
      seq: number,
      errors: string[],
      fromWeb: boolean,
    ) => {
      if (seq !== requestSeqRef.current) {
        return
      }

      if (entries.length === 0) {
        const message =
          errors[0] ??
          (fromWeb
            ? 'Não foi possível importar a imagem da web. Use um arquivo local.'
            : 'Nenhuma imagem válida foi encontrada.')
        if (fromWeb) {
          setRemoteFailure({ message, point })
        } else {
          onError(message)
        }
        return
      }

      const totalBytes = entries.reduce((sum, entry) => sum + entry.file.size, 0)
      await checkImageSpace(totalBytes)
      if (seq !== requestSeqRef.current) {
        return
      }

      if (!repository?.stageImage) {
        throw new Error('Armazenamento local indisponível para salvar a imagem.')
      }

      const currentSnapshot = snapshotRef.current
      const imagePreset = resolveImagePreset?.() ?? null
      const now = Date.now()
      const createdNodes: ImageNodeRecord[] = []

      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]!
        const assetId = createImageAssetId()
        repository.stageImage(assetId, entry.file)

        const { width, height } = computeInitialImageSize(entry.pixelWidth, entry.pixelHeight)
        const baseNode: ImageNodeRecord = {
          id: createImageNodeId(),
          canvasId: currentSnapshot.canvas.id,
          type: 'image',
          position: {
            x: Math.round(point.x + index * IMAGE_CASCADE_STEP),
            y: Math.round(point.y + index * IMAGE_CASCADE_STEP),
          },
          width,
          height,
          zIndex: 0,
          schemaVersion: 1,
          createdAt: now,
          updatedAt: now,
          data: {
            title: entry.title,
            description: '',
            assetId,
            pixelWidth: entry.pixelWidth,
            pixelHeight: entry.pixelHeight,
            detailsVisible: false,
          },
        }
        createdNodes.push(applyPresetToNewNode(baseNode, imagePreset))
      }

      onCommit({
        ...currentSnapshot,
        nodes: [...currentSnapshot.nodes, ...createdNodes],
      })

      const lastNode = createdNodes[createdNodes.length - 1]!
      onInserted(
        lastNode.id,
        createdNodes.map((node) => node.id),
      )

      if (errors.length > 0) {
        const suffix =
          errors.length === 1
            ? `1 item foi ignorado: ${errors[0]}`
            : `${errors.length} itens foram ignorados: ${errors[0]}`
        if (fromWeb) {
          setRemoteFailure({ message: suffix, point })
        } else {
          onError(suffix)
        }
      }
    },
    [onCommit, onError, onInserted, repository, snapshotRef],
  )

  const runImportFiles = useCallback(
    (files: File[], point: Position) => {
      if (files.length === 0) {
        return
      }
      const seq = ++requestSeqRef.current
      const normalizedPoint = { x: Math.round(point.x), y: Math.round(point.y) }

      const process = async () => {
        try {
          const validEntries: ValidatedImageEntry[] = []
          const errors: string[] = []

          for (const file of files) {
            try {
              const { width: pixelWidth, height: pixelHeight } = await validateImage(file)
              if (seq !== requestSeqRef.current) {
                return
              }
              validEntries.push({
                file,
                title: formatInitialImageTitle(file.name),
                pixelWidth,
                pixelHeight,
              })
            } catch (error: unknown) {
              errors.push(getImageErrorMessage(error))
            }
          }

          await commitValidatedEntries(validEntries, normalizedPoint, seq, errors, false)
        } catch (error: unknown) {
          if (seq !== requestSeqRef.current) {
            return
          }
          onError(getImageErrorMessage(error))
        }
      }

      void process()
    },
    [commitValidatedEntries, onError],
  )

  const runImportWebUrls = useCallback(
    (urls: string[], point: Position) => {
      if (urls.length === 0) {
        return
      }
      const seq = ++requestSeqRef.current
      const normalizedPoint = { x: Math.round(point.x), y: Math.round(point.y) }

      const process = async () => {
        try {
          const validEntries: ValidatedImageEntry[] = []
          const errors: string[] = []

          for (const url of urls) {
            try {
              const file = await fetchRemoteImageAsFile(url)
              if (seq !== requestSeqRef.current) {
                return
              }
              const { width: pixelWidth, height: pixelHeight } = await validateImage(file)
              if (seq !== requestSeqRef.current) {
                return
              }
              validEntries.push({
                file,
                title: inferImageTitleFromUrl(url),
                pixelWidth,
                pixelHeight,
              })
            } catch (error: unknown) {
              errors.push(getImageErrorMessage(error))
            }
          }

          await commitValidatedEntries(validEntries, normalizedPoint, seq, errors, true)
        } catch (error: unknown) {
          if (seq !== requestSeqRef.current) {
            return
          }
          setRemoteFailure({
            message: getImageErrorMessage(error),
            point: normalizedPoint,
          })
        }
      }

      void process()
    },
    [commitValidatedEntries],
  )

  const importFiles = useCallback(
    (files: File[], point: Position) => {
      if (files.length === 0) {
        return
      }
      const normalizedPoint = { x: Math.round(point.x), y: Math.round(point.y) }
      if (files.length >= IMAGE_BATCH_CONFIRM_THRESHOLD) {
        setPendingBatch({
          count: files.length,
          point: normalizedPoint,
          files,
          urls: [],
          source: 'local',
        })
        return
      }
      runImportFiles(files, normalizedPoint)
    },
    [runImportFiles],
  )

  const importWebUrls = useCallback(
    (urls: string[], point: Position) => {
      if (urls.length === 0) {
        return
      }
      const normalizedPoint = { x: Math.round(point.x), y: Math.round(point.y) }
      if (urls.length >= IMAGE_BATCH_CONFIRM_THRESHOLD) {
        setPendingBatch({
          count: urls.length,
          point: normalizedPoint,
          files: [],
          urls,
          source: 'web',
        })
        return
      }
      runImportWebUrls(urls, normalizedPoint)
    },
    [runImportWebUrls],
  )

  const confirmPendingBatch = useCallback(() => {
    setPendingBatch((current) => {
      if (!current) {
        return null
      }
      if (current.source === 'web') {
        runImportWebUrls(current.urls, current.point)
      } else {
        runImportFiles(current.files, current.point)
      }
      return null
    })
  }, [runImportFiles, runImportWebUrls])

  const cancelPendingBatch = useCallback(() => {
    requestSeqRef.current += 1
    setPendingBatch(null)
  }, [])

  const dismissRemoteFailure = useCallback(() => {
    setRemoteFailure(null)
  }, [])

  const chooseLocalFileAfterRemoteFailure = useCallback(() => {
    setRemoteFailure((current) => {
      if (current) {
        openImagePicker(current.point)
      }
      return null
    })
  }, [openImagePicker])

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files ? Array.from(event.target.files) : []
      event.target.value = ''

      const point = pendingPointRef.current
      pendingPointRef.current = null

      if (files.length === 0 || !point) {
        return
      }

      importFiles(files, point)
    },
    [importFiles],
  )

  return {
    inputRef,
    accept: ACCEPTED_IMAGE_TYPES,
    pendingBatch,
    remoteFailure,
    openImagePicker,
    cancelImagePicker,
    handleFileChange,
    importFiles,
    importWebUrls,
    confirmPendingBatch,
    cancelPendingBatch,
    dismissRemoteFailure,
    chooseLocalFileAfterRemoteFailure,
  }
}
