import { z } from 'zod'
import { parseWorkspaceBackup, type WorkspaceBackup } from './backup'
import {
  assertImageSignatureMatchesMime,
  checkImageSpace,
  isSupportedImageMimeType,
  MAX_IMAGE_BYTES,
  validateImage,
} from './imageAsset'

export const MAX_BACKUP_BYTES = 100 * 1024 * 1024 // 100 MiB

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_INSPECTION_DEPTH = 64

export type ImageBackupLimits = {
  maxBackupBytes?: number
}

export const portableImageAssetSchema = z.object({
  id: z.string().min(1),
  mimeType: z.string().trim().min(1),
  size: z.number().int().positive().max(MAX_IMAGE_BYTES),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i, 'Hash SHA-256 inválido.'),
  data: z.string().min(1),
}).strict()

export type PortableImageAsset = z.infer<typeof portableImageAssetSchema>

export function getUtf8ByteLength(value: string): number {
  let bytes = 0
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x7f) {
      bytes += 1
    } else if (code <= 0x7ff) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 < value.length) {
        const next = value.charCodeAt(index + 1)
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4
          index += 1
          continue
        }
      }
      bytes += 3
    } else {
      bytes += 3
    }
  }
  return bytes
}

function estimateBase64Length(byteLength: number): number {
  return Math.ceil(byteLength / 3) * 4
}

function isValidAssetId(assetId: string): boolean {
  if (!assetId || assetId.trim() !== assetId) {
    return false
  }
  if (/[\0-\x1f\x7f]/.test(assetId)) {
    return false
  }
  return !FORBIDDEN_OBJECT_KEYS.has(assetId)
}

function hasForbiddenPrototypeKey(value: unknown, depth = 0): boolean {
  if (depth > MAX_INSPECTION_DEPTH || value === null || typeof value !== 'object') {
    return false
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (hasForbiddenPrototypeKey(value[index], depth + 1)) {
        return true
      }
    }
    return false
  }

  for (const key of Object.keys(value)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return true
    }
    if (hasForbiddenPrototypeKey((value as Record<string, unknown>)[key], depth + 1)) {
      return true
    }
  }

  return false
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof blob.arrayBuffer === 'function') {
    const buffer = await blob.arrayBuffer()
    return new Uint8Array(buffer)
  }
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result))
      } else {
        reject(new Error('Não foi possível ler os dados binários da imagem.'))
      }
    }
    reader.onerror = () => reject(new Error('Não foi possível ler os dados binários da imagem.'))
    reader.readAsArrayBuffer(blob)
  })
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle?.digest) {
    throw new Error('Verificação de integridade SHA-256 indisponível neste ambiente.')
  }
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer)
  const hashBytes = new Uint8Array(digest)
  let hex = ''
  for (let index = 0; index < hashBytes.length; index += 1) {
    hex += hashBytes[index].toString(16).padStart(2, '0')
  }
  return hex
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
    throw new Error('Os dados codificados de uma imagem no backup estão corrompidos.')
  }
  let binary: string
  try {
    binary = atob(base64)
  } catch {
    throw new Error('Os dados codificados de uma imagem no backup estão corrompidos.')
  }
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function collectReferencedAssetIds(backup: WorkspaceBackup): Set<string> {
  const referenced = new Set<string>()
  for (const snapshot of backup.canvases) {
    for (const node of snapshot.nodes) {
      if (node.type === 'image' && node.data.assetId !== undefined) {
        if (!isValidAssetId(node.data.assetId)) {
          throw new Error('Arquivo de backup inválido: referência de imagem inválida.')
        }
        referenced.add(node.data.assetId)
      }
    }
  }
  return referenced
}

export async function packImages(
  json: string,
  assets: Map<string, Blob>,
  options?: ImageBackupLimits,
): Promise<string> {
  const maxBackupBytes = options?.maxBackupBytes ?? MAX_BACKUP_BYTES
  const baseJsonBytes = getUtf8ByteLength(json)
  if (baseJsonBytes > maxBackupBytes) {
    throw new Error(
      'O backup excede o limite máximo de 100 MiB suportado na importação e não pode ser exportado como restaurável.',
    )
  }

  const backup = parseWorkspaceBackup(json)
  const referencedIds = collectReferencedAssetIds(backup)

  if (referencedIds.size === 0) {
    return json
  }

  const pendingBlobs: Array<{ assetId: string; blob: Blob; mimeType: string }> = []
  let estimatedBase64Bytes = 0

  for (const assetId of referencedIds) {
    const blob = assets.get(assetId)
    if (!blob) {
      throw new Error(`Não foi possível exportar o backup: imagem ausente (${assetId}).`)
    }

    if (blob.size <= 0) {
      throw new Error(`Não foi possível exportar o backup: imagem vazia (${assetId}).`)
    }

    if (blob.size > MAX_IMAGE_BYTES) {
      throw new Error(`Não foi possível exportar o backup: imagem excede 10 MiB (${assetId}).`)
    }

    const mimeType = blob.type.trim().toLowerCase()
    if (!isSupportedImageMimeType(mimeType)) {
      throw new Error(`Não foi possível exportar o backup: formato de imagem não suportado (${assetId}).`)
    }

    estimatedBase64Bytes += estimateBase64Length(blob.size)
    if (baseJsonBytes + estimatedBase64Bytes > maxBackupBytes) {
      throw new Error(
        'Não foi possível exportar o backup: o tamanho total com imagens excede o limite máximo de 100 MiB suportado na importação.',
      )
    }

    pendingBlobs.push({ assetId, blob, mimeType })
  }

  const images: PortableImageAsset[] = []
  let actualBase64Bytes = 0

  for (const { assetId, blob, mimeType } of pendingBlobs) {
    const bytes = await blobToUint8Array(blob)
    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(`Não foi possível exportar o backup: tamanho inválido de imagem (${assetId}).`)
    }

    assertImageSignatureMatchesMime(bytes, mimeType)

    actualBase64Bytes += estimateBase64Length(bytes.byteLength)
    if (baseJsonBytes + actualBase64Bytes > maxBackupBytes) {
      throw new Error(
        'Não foi possível exportar o backup: o tamanho total com imagens excede o limite máximo de 100 MiB suportado na importação.',
      )
    }

    const sha256 = await computeSha256Hex(bytes)
    const data = uint8ArrayToBase64(bytes)

    images.push({
      id: assetId,
      mimeType,
      size: bytes.byteLength,
      sha256,
      data,
    })
  }

  const packedJson = JSON.stringify({ ...backup, images }, null, 2)
  if (getUtf8ByteLength(packedJson) > maxBackupBytes) {
    throw new Error(
      'Não foi possível exportar o backup: o arquivo final excede o limite máximo de 100 MiB suportado na importação.',
    )
  }

  return packedJson
}

export async function unpackImages(
  json: string,
  options?: ImageBackupLimits,
): Promise<{ json: string; assets: Map<string, Blob> }> {
  const maxBackupBytes = options?.maxBackupBytes ?? MAX_BACKUP_BYTES
  if (getUtf8ByteLength(json) > maxBackupBytes) {
    throw new Error('O arquivo de backup excede o limite máximo permitido para importação.')
  }

  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('Arquivo de backup inválido: JSON malformado ou truncado.')
  }

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Arquivo de backup inválido: estrutura principal incorreta.')
  }

  if (hasForbiddenPrototypeKey(raw)) {
    throw new Error('Arquivo de backup inválido: propriedades reservadas não são permitidas.')
  }

  const { images: rawImages, ...v1Payload } = raw as Record<string, unknown>
  const backup = parseWorkspaceBackup(JSON.stringify(v1Payload))
  const v1Json = JSON.stringify(backup, null, 2)
  const referencedIds = collectReferencedAssetIds(backup)

  if (rawImages === undefined) {
    if (referencedIds.size > 0) {
      throw new Error('O backup referencia imagens que não estão incluídas no arquivo.')
    }
    return { json: v1Json, assets: new Map<string, Blob>() }
  }

  if (!Array.isArray(rawImages)) {
    throw new Error('Arquivo de backup inválido: a seção de imagens está malformada.')
  }

  const parsedEntries: PortableImageAsset[] = []
  const seenIds = new Set<string>()
  let totalBytes = 0

  for (const item of rawImages) {
    const parsed = portableImageAssetSchema.safeParse(item)
    if (!parsed.success) {
      throw new Error('Arquivo de backup inválido: metadados de imagem corrompidos ou incompatíveis.')
    }

    const entry = parsed.data
    if (!isValidAssetId(entry.id)) {
      throw new Error('Arquivo de backup inválido: identificador de imagem inválido.')
    }
    if (seenIds.has(entry.id)) {
      throw new Error(`Arquivo de backup inválido: imagem duplicada (${entry.id}).`)
    }
    if (!referencedIds.has(entry.id)) {
      throw new Error(`Arquivo de backup inválido: imagem não referenciada no projeto (${entry.id}).`)
    }
    seenIds.add(entry.id)

    if (!isSupportedImageMimeType(entry.mimeType)) {
      throw new Error(`Arquivo de backup inválido: formato de imagem não suportado (${entry.mimeType}).`)
    }

    if (entry.data.length !== estimateBase64Length(entry.size)) {
      throw new Error(`Arquivo de backup inválido: os dados codificados da imagem (${entry.id}) estão corrompidos.`)
    }

    totalBytes += entry.size
    parsedEntries.push(entry)
  }

  for (const assetId of referencedIds) {
    if (!seenIds.has(assetId)) {
      throw new Error(`Arquivo de backup inválido: imagem referenciada ausente (${assetId}).`)
    }
  }

  await checkImageSpace(totalBytes)

  const assets = new Map<string, Blob>()

  for (const entry of parsedEntries) {
    const bytes = base64ToUint8Array(entry.data)

    if (bytes.byteLength !== entry.size) {
      throw new Error(`Arquivo de backup inválido: tamanho divergente na imagem (${entry.id}).`)
    }

    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(`Arquivo de backup inválido: imagem excede o limite de 10 MiB (${entry.id}).`)
    }

    const actualSha256 = await computeSha256Hex(bytes)
    if (actualSha256 !== entry.sha256.toLowerCase()) {
      throw new Error(`Falha na verificação de integridade (SHA-256) da imagem (${entry.id}).`)
    }

    const normalizedMime = entry.mimeType.trim().toLowerCase()
    assertImageSignatureMatchesMime(bytes, normalizedMime)

    const blob = new Blob([bytes], { type: normalizedMime })
    await validateImage(blob)

    assets.set(entry.id, blob)
  }

  return { json: v1Json, assets }
}
