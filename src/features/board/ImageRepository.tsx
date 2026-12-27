import { createContext, useContext, useEffect, useState } from 'react'
import type { NodeRecord } from '../../core/domain/canvas'
import type { DataRepository } from '../../core/repositories/data-repository'
import { openNexoraRepository } from '../../infrastructure/database/dexie/dexie-repository'

type ImageNodeData = Extract<NodeRecord, { type: 'image' }>['data']

export const ImageRepositoryContext = createContext<DataRepository | null>(null)

function normalizeFallbackSrc(src: string | undefined): string | undefined {
  if (typeof src !== 'string') {
    return undefined
  }
  const trimmed = src.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

export function useImageSource(data: ImageNodeData): string | undefined {
  const contextRepository = useContext(ImageRepositoryContext)
  const assetId = data.assetId?.trim() || undefined
  const fallbackSrc = normalizeFallbackSrc(data.src)
  const [objectUrl, setObjectUrl] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (!assetId) {
      setObjectUrl(undefined)
      return
    }

    let cancelled = false
    let createdUrl: string | undefined

    setObjectUrl(undefined)

    const loadImage = async () => {
      let ownedRepository: DataRepository | null = null
      try {
        const repository = contextRepository ?? (ownedRepository = await openNexoraRepository())
        if (cancelled) {
          return
        }
        const blob = await repository.getImage?.(assetId)
        if (cancelled || !blob) {
          return
        }
        createdUrl = URL.createObjectURL(blob)
        setObjectUrl(createdUrl)
      } catch {
        if (!cancelled) {
          setObjectUrl(undefined)
        }
      } finally {
        if (ownedRepository) {
          ownedRepository.close()
          ownedRepository = null
        }
      }
    }

    void loadImage()

    return () => {
      cancelled = true
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
        createdUrl = undefined
      }
    }
  }, [assetId, contextRepository])

  if (!assetId) {
    return fallbackSrc
  }

  return objectUrl ?? fallbackSrc
}
