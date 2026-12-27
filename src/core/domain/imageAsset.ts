export const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export type SupportedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number]

const ALLOWED_IMAGE_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES)

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MiB
export const MAX_IMAGE_DIMENSION = 16_384
export const MAX_IMAGE_PIXELS = 67_108_864 // 8192 x 8192

const IMAGE_SIGNATURE_BYTE_LENGTH = 12

export type ImageDimensions = {
  width: number
  height: number
}

export function isSupportedImageMimeType(mimeType: string): boolean {
  return ALLOWED_IMAGE_MIME_SET.has(mimeType.trim().toLowerCase())
}

export function detectImageMimeFromBytes(bytes: Uint8Array): SupportedImageMimeType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }

  return null
}

export function assertImageSignatureMatchesMime(bytes: Uint8Array, declaredMimeType: string): void {
  const normalizedMime = declaredMimeType.trim().toLowerCase()
  if (!isSupportedImageMimeType(normalizedMime)) {
    throw new Error('Formato de imagem não suportado. Use PNG, JPEG ou WebP.')
  }

  const detectedMime = detectImageMimeFromBytes(bytes)
  if (!detectedMime) {
    throw new Error(
      'O conteúdo do arquivo não corresponde a uma assinatura válida de imagem PNG, JPEG ou WebP.',
    )
  }

  if (detectedMime !== normalizedMime) {
    throw new Error('O conteúdo real da imagem não corresponde ao formato MIME informado.')
  }
}

async function readBlobHeader(blob: Blob): Promise<Uint8Array> {
  const slice = typeof blob.slice === 'function' ? blob.slice(0, IMAGE_SIGNATURE_BYTE_LENGTH) : blob
  if (typeof slice.arrayBuffer === 'function') {
    const buffer = await slice.arrayBuffer()
    return new Uint8Array(buffer)
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result))
      } else {
        reject(new Error('Não foi possível ler os dados da imagem.'))
      }
    }
    reader.onerror = () => reject(new Error('Não foi possível ler os dados da imagem.'))
    reader.readAsArrayBuffer(slice)
  })
}

export async function validateImage(blob: Blob): Promise<ImageDimensions> {
  if (!blob || typeof blob.size !== 'number' || typeof blob.type !== 'string') {
    throw new Error('Arquivo de imagem inválido.')
  }

  if (blob.size <= 0) {
    throw new Error('O arquivo de imagem está vazio.')
  }

  if (blob.size > MAX_IMAGE_BYTES) {
    throw new Error('A imagem excede o limite máximo de 10 MiB.')
  }

  if (!isSupportedImageMimeType(blob.type)) {
    throw new Error('Formato de imagem não suportado. Use PNG, JPEG ou WebP.')
  }

  const headerBytes = await readBlobHeader(blob)
  assertImageSignatureMatchesMime(headerBytes, blob.type)

  if (typeof globalThis.createImageBitmap !== 'function') {
    throw new Error('Não foi possível decodificar a imagem neste navegador.')
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await globalThis.createImageBitmap(blob)
  } catch {
    throw new Error('Não foi possível decodificar a imagem. O arquivo pode estar corrompido.')
  }

  try {
    const { width, height } = bitmap
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      throw new Error('A imagem decodificada possui dimensões inválidas.')
    }

    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      throw new Error(
        `A imagem excede o limite máximo de ${MAX_IMAGE_DIMENSION} pixels em um dos lados.`,
      )
    }

    if (width * height > MAX_IMAGE_PIXELS) {
      throw new Error('A resolução total da imagem excede o limite suportado.')
    }

    return {
      width: Math.round(width),
      height: Math.round(height),
    }
  } finally {
    if (typeof bitmap.close === 'function') {
      bitmap.close()
    }
  }
}

export async function checkImageSpace(bytes: number): Promise<void> {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new Error('Tamanho de imagem inválido para verificação de espaço.')
  }

  if (bytes === 0) {
    return
  }

  const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined
  if (!storage || typeof storage.estimate !== 'function') {
    return
  }

  let estimate: StorageEstimate
  try {
    estimate = await storage.estimate()
  } catch {
    return
  }

  const quota = estimate?.quota
  if (typeof quota !== 'number' || !Number.isFinite(quota) || quota <= 0) {
    return
  }

  const rawUsage = estimate.usage ?? 0
  const usage =
    typeof rawUsage === 'number' && Number.isFinite(rawUsage) && rawUsage >= 0 ? rawUsage : 0
  const available = Math.max(0, quota - usage)

  if (bytes > available) {
    throw new Error(
      'Espaço insuficiente no navegador para salvar esta imagem. Libere espaço ou exporte e remova projetos antigos.',
    )
  }
}
