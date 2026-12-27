import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
} from '@/core/domain/backup'
import {
  checkImageSpace,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  validateImage,
} from '@/core/domain/imageAsset'
import {
  getUtf8ByteLength,
  MAX_BACKUP_BYTES,
  packImages,
  unpackImages,
} from '@/core/domain/imageBackup'
import {
  assertBackupSizeLimit,
  inspectBackupJson,
  MAX_BACKUP_FILE_BYTES,
  readTextFile,
  triggerJsonDownload,
} from '@/features/dashboard/workspaceTransfer'

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]
const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]
const WEBP_BYTES = [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]

function createSampleV1Json(options: {
  assetId?: string
  assetIds?: string[]
  src?: string
  pixelWidth?: number
  pixelHeight?: number
  detailsVisible?: boolean
  workspaceName?: string
} = {}): string {
  const stamp = 1_700_000_000_000
  const nodes = []
  const ids = options.assetIds ?? (options.assetId !== undefined ? [options.assetId] : [])

  if (ids.length > 0) {
    ids.forEach((assetId, index) => {
      nodes.push({
        id: `node-img-${index + 1}`,
        canvasId: 'canvas-1',
        type: 'image',
        position: { x: 120 + index * 40, y: 80 },
        width: 320,
        height: 240,
        zIndex: index + 1,
        schemaVersion: 1,
        createdAt: stamp,
        updatedAt: stamp,
        data: {
          title: 'Mapa do cais',
          description: 'Registro fotográfico local',
          ...(options.src !== undefined ? { src: options.src } : {}),
          assetId,
          ...(options.pixelWidth !== undefined ? { pixelWidth: options.pixelWidth } : {}),
          ...(options.pixelHeight !== undefined ? { pixelHeight: options.pixelHeight } : {}),
          ...(options.detailsVisible !== undefined ? { detailsVisible: options.detailsVisible } : {}),
        },
      })
    })
  } else if (options.src !== undefined) {
    nodes.push({
      id: 'node-img-1',
      canvasId: 'canvas-1',
      type: 'image',
      position: { x: 120, y: 80 },
      width: 320,
      height: 240,
      zIndex: 1,
      schemaVersion: 1,
      createdAt: stamp,
      updatedAt: stamp,
      data: {
        title: 'Mapa do cais',
        description: 'Registro fotográfico local',
        src: options.src,
        ...(options.pixelWidth !== undefined ? { pixelWidth: options.pixelWidth } : {}),
        ...(options.pixelHeight !== undefined ? { pixelHeight: options.pixelHeight } : {}),
        ...(options.detailsVisible !== undefined ? { detailsVisible: options.detailsVisible } : {}),
      },
    })
  }

  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: stamp,
      workspace: {
        id: 'ws-1',
        name: options.workspaceName ?? 'Projeto Atlas',
        description: '',
        createdAt: stamp,
        updatedAt: stamp,
      },
      canvases: [
        {
          canvas: {
            id: 'canvas-1',
            workspaceId: 'ws-1',
            parentCanvasId: null,
            name: 'Início',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: stamp,
            updatedAt: stamp,
          },
          nodes,
          edges: [],
          groups: [],
        },
      ],
    },
    null,
    2,
  )
}

function createFakeImageBlob(bytes: number[] = PNG_BYTES, type = 'image/png'): Blob {
  return new Blob([new Uint8Array(bytes)], { type })
}

async function readBlobBytes(blob: Blob): Promise<number[]> {
  if (typeof blob.arrayBuffer === 'function') {
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  }
  return new Promise<number[]>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)))
    reader.onerror = () => reject(new Error('Falha ao ler blob no teste.'))
    reader.readAsArrayBuffer(blob)
  })
}

describe('imageAsset', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap
  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage')

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    globalThis.createImageBitmap = originalCreateImageBitmap
    if (originalStorageDescriptor) {
      Object.defineProperty(navigator, 'storage', originalStorageDescriptor)
    } else {
      Reflect.deleteProperty(navigator, 'storage')
    }
  })

  it('valida PNG, JPEG e WebP com assinaturas válidas, retorna dimensões e libera o ImageBitmap', async () => {
    const closeSpy = vi.fn()
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1280,
      height: 720,
      close: closeSpy,
    })) as unknown as typeof createImageBitmap

    const fixtures: Array<[string, number[]]> = [
      ['image/png', PNG_BYTES],
      ['image/jpeg', JPEG_BYTES],
      ['image/webp', WEBP_BYTES],
    ]

    for (const [mime, bytes] of fixtures) {
      const dims = await validateImage(createFakeImageBlob(bytes, mime))
      expect(dims).toEqual({ width: 1280, height: 720 })
    }

    expect(closeSpy).toHaveBeenCalledTimes(3)
  })

  it('rejeita formato não suportado, arquivo vazio e arquivo acima de 10 MiB', async () => {
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 100,
      height: 100,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap

    await expect(validateImage(createFakeImageBlob([1, 2], 'image/gif'))).rejects.toThrow(/não suportado/i)
    await expect(validateImage(new Blob([], { type: 'image/png' }))).rejects.toThrow(/vazio/i)

    const oversized = {
      size: MAX_IMAGE_BYTES + 1,
      type: 'image/png',
    } as Blob
    await expect(validateImage(oversized)).rejects.toThrow(/10 MiB/i)
  })

  it('rejeita imagem cuja assinatura real não corresponde ao MIME declarado', async () => {
    const decodeSpy = vi.fn(async () => ({
      width: 100,
      height: 100,
      close: vi.fn(),
    }))
    globalThis.createImageBitmap = decodeSpy as unknown as typeof createImageBitmap

    await expect(validateImage(createFakeImageBlob(PNG_BYTES, 'image/jpeg'))).rejects.toThrow(/MIME/i)
    await expect(validateImage(createFakeImageBlob([0x3c, 0x73, 0x76, 0x67, 0x3e], 'image/png'))).rejects.toThrow(
      /assinatura válida/i,
    )
    expect(decodeSpy).not.toHaveBeenCalled()
  })

  it('rejeita imagem corrompida quando a decodificação falha', async () => {
    globalThis.createImageBitmap = vi.fn(async () => {
      throw new Error('decode error')
    }) as unknown as typeof createImageBitmap

    await expect(validateImage(createFakeImageBlob())).rejects.toThrow(/decodificar/i)
  })

  it('rejeita dimensões acima do limite e ainda chama close no ImageBitmap', async () => {
    const closeSpy = vi.fn()
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: MAX_IMAGE_DIMENSION + 1,
      height: 100,
      close: closeSpy,
    })) as unknown as typeof createImageBitmap

    await expect(validateImage(createFakeImageBlob())).rejects.toThrow(/limite máximo/i)
    expect(closeSpy).toHaveBeenCalledTimes(1)
  })

  it('verifica espaço disponível e falha quando a cota é insuficiente', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn(async () => ({ quota: 1000, usage: 900 })),
      },
    })

    await expect(checkImageSpace(50)).resolves.toBeUndefined()
    await expect(checkImageSpace(200)).rejects.toThrow(/Espaço insuficiente/i)
  })
})

describe('imageBackup', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap
  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage')

  beforeEach(() => {
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 640,
      height: 480,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap

    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn(async () => ({ quota: 50 * 1024 * 1024, usage: 1024 })),
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    globalThis.createImageBitmap = originalCreateImageBitmap
    if (originalStorageDescriptor) {
      Object.defineProperty(navigator, 'storage', originalStorageDescriptor)
    } else {
      Reflect.deleteProperty(navigator, 'storage')
    }
  })

  it('mantém compatibilidade v1 sem imagens', async () => {
    const v1Json = createSampleV1Json({ src: '/images/cais-velho.jpg' })
    const packed = await packImages(v1Json, new Map())
    expect(JSON.parse(packed)).not.toHaveProperty('images')

    const unpacked = await unpackImages(packed)
    expect(unpacked.assets.size).toBe(0)
    expect(() => parseWorkspaceBackup(unpacked.json)).not.toThrow()
  })

  it('empacota e desempacota imagens com integridade SHA-256 e metadados preservados', async () => {
    const assetId = 'asset-1'
    const originalBytes = [...PNG_BYTES, 10, 20, 30, 40, 50]
    const v1Json = createSampleV1Json({
      assetId,
      pixelWidth: 640,
      pixelHeight: 480,
      detailsVisible: true,
    })

    const packed = await packImages(v1Json, new Map([[assetId, createFakeImageBlob(originalBytes, 'image/png')]]))
    const parsedPortable = JSON.parse(packed) as Record<string, unknown>
    expect(Array.isArray(parsedPortable.images)).toBe(true)

    const preview = inspectBackupJson(packed)
    expect(preview).toEqual({
      workspaceName: 'Projeto Atlas',
      canvasCount: 1,
      schemaVersion: 1,
      validJson: true,
      imageCount: 1,
    })

    const { json, assets } = await unpackImages(packed)
    expect(JSON.parse(json)).not.toHaveProperty('images')
    const parsedV1 = parseWorkspaceBackup(json)
    const imageNode = parsedV1.canvases[0].nodes[0]
    expect(imageNode.type).toBe('image')
    if (imageNode.type === 'image') {
      expect(imageNode.data.assetId).toBe(assetId)
      expect(imageNode.data.pixelWidth).toBe(640)
      expect(imageNode.data.pixelHeight).toBe(480)
      expect(imageNode.data.detailsVisible).toBe(true)
    }

    const restoredBlob = assets.get(assetId)
    expect(restoredBlob).toBeDefined()
    expect(restoredBlob?.type).toBe('image/png')
    const restoredBytes = await readBlobBytes(restoredBlob!)
    expect(restoredBytes).toEqual(originalBytes)
  })

  it('falha ao empacotar ou desempacotar quando uma imagem referenciada está ausente', async () => {
    const v1Json = createSampleV1Json({ assetId: 'asset-faltando' })

    await expect(packImages(v1Json, new Map())).rejects.toThrow(/ausente/i)
    await expect(unpackImages(v1Json)).rejects.toThrow(/não estão incluídas/i)

    const withEmptyImages = JSON.stringify({ ...JSON.parse(v1Json), images: [] })
    await expect(unpackImages(withEmptyImages)).rejects.toThrow(/ausente/i)
  })

  it('rejeita imagens duplicadas no pacote de transporte', async () => {
    const assetId = 'asset-dup'
    const v1Json = createSampleV1Json({ assetId })
    const packed = await packImages(v1Json, new Map([[assetId, createFakeImageBlob()]]))
    const payload = JSON.parse(packed) as { images: unknown[] }
    payload.images.push(payload.images[0])

    await expect(unpackImages(JSON.stringify(payload))).rejects.toThrow(/duplicada/i)
  })

  it('rejeita imagem com SHA-256 adulterado, base64 corrompido ou falha de decodificação', async () => {
    const assetId = 'asset-corrupt'
    const v1Json = createSampleV1Json({ assetId })
    const packed = await packImages(v1Json, new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/png')]]))

    const wrongHash = JSON.parse(packed) as { images: Array<{ sha256: string; data: string }> }
    wrongHash.images[0].sha256 = '0'.repeat(64)
    await expect(unpackImages(JSON.stringify(wrongHash))).rejects.toThrow(/SHA-256/i)

    const brokenBase64 = JSON.parse(packed) as { images: Array<{ data: string }> }
    brokenBase64.images[0].data = '@@@invalido@@@'
    await expect(unpackImages(JSON.stringify(brokenBase64))).rejects.toThrow(/corrompidos/i)

    globalThis.createImageBitmap = vi.fn(async () => {
      throw new Error('corrupt image')
    }) as unknown as typeof createImageBitmap
    await expect(unpackImages(packed)).rejects.toThrow(/decodificar/i)
  })

  it('rejeita na exportação e na importação imagem com assinatura incompatível com o MIME declarado', async () => {
    const assetId = 'asset-spoof'
    const v1Json = createSampleV1Json({ assetId })

    await expect(
      packImages(v1Json, new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/jpeg')]])),
    ).rejects.toThrow(/MIME/i)

    const validPacked = await packImages(
      v1Json,
      new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/png')]]),
    )
    const spoofedPayload = JSON.parse(validPacked) as { images: Array<{ mimeType: string }> }
    spoofedPayload.images[0].mimeType = 'image/webp'
    await expect(unpackImages(JSON.stringify(spoofedPayload))).rejects.toThrow(/MIME/i)
  })

  it('bloqueia exportação antes de gerar base64 quando o volume agregado de imagens excede 100 MiB', async () => {
    const assetIds = Array.from({ length: 9 }, (_, index) => `asset-big-${index + 1}`)
    const v1Json = createSampleV1Json({ assetIds })
    const arrayBufferSpy = vi.fn(async () => new Uint8Array(PNG_BYTES).buffer)
    const assets = new Map<string, Blob>()

    for (const id of assetIds) {
      assets.set(id, {
        size: 9 * 1024 * 1024,
        type: 'image/png',
        arrayBuffer: arrayBufferSpy,
      } as unknown as Blob)
    }

    await expect(packImages(v1Json, assets)).rejects.toThrow(/100 MiB/i)
    expect(arrayBufferSpy).not.toHaveBeenCalled()
  })

  it('mantém simetria de tamanho UTF-8 entre exportação, download e importação sem alocar fixtures gigantes', async () => {
    const assetId = 'asset-limit'
    const v1Json = createSampleV1Json({
      assetId,
      workspaceName: 'Projeto Ação Épica',
    })
    const packed = await packImages(
      v1Json,
      new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/png')]]),
    )
    const packedBytes = getUtf8ByteLength(packed)
    expect(packedBytes).toBeGreaterThan(packed.length)

    await expect(
      packImages(v1Json, new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/png')]]), {
        maxBackupBytes: packedBytes - 1,
      }),
    ).rejects.toThrow(/100 MiB/i)

    await expect(
      unpackImages(packed, { maxBackupBytes: packedBytes - 1 }),
    ).rejects.toThrow(/limite máximo/i)

    expect(() => assertBackupSizeLimit(packed, packedBytes - 1)).toThrow(/100 MiB/i)
    expect(assertBackupSizeLimit(packed, packedBytes)).toBe(packedBytes)

    const createObjectURL = vi.fn()
    vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL })
    try {
      expect(() => triggerJsonDownload('backup.json', packed, packedBytes - 1)).toThrow(/100 MiB/i)
      expect(createObjectURL).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(MAX_BACKUP_FILE_BYTES).toBe(MAX_BACKUP_BYTES)
  })

  it('rejeita poluição de protótipo e referências de imagem inválidas ou órfãs', async () => {
    const v1Json = createSampleV1Json({ assetId: 'asset-ok' })
    const packed = await packImages(
      v1Json,
      new Map([['asset-ok', createFakeImageBlob(PNG_BYTES, 'image/png')]]),
    )

    const withProto = `{"__proto__":{"polluted":true},${packed.slice(1)}`
    await expect(unpackImages(withProto)).rejects.toThrow(/propriedades reservadas/i)

    const parsed = JSON.parse(packed) as { images: Array<Record<string, unknown>> }
    parsed.images.push({ ...parsed.images[0], id: 'asset-orfao' })
    await expect(unpackImages(JSON.stringify(parsed))).rejects.toThrow(/não referenciada/i)

    const invalidRefJson = createSampleV1Json({ assetId: '   ' })
    await expect(packImages(invalidRefJson, new Map())).rejects.toThrow(/referência de imagem inválida/i)
    await expect(unpackImages(invalidRefJson)).rejects.toThrow(/referência de imagem inválida/i)
  })

  it('rejeita desempacotamento quando a cota de armazenamento é insuficiente', async () => {
    const assetId = 'asset-quota'
    const v1Json = createSampleV1Json({ assetId })
    const packed = await packImages(v1Json, new Map([[assetId, createFakeImageBlob(PNG_BYTES, 'image/png')]]))

    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        estimate: vi.fn(async () => ({ quota: 100, usage: 99 })),
      },
    })

    await expect(unpackImages(packed)).rejects.toThrow(/Espaço insuficiente/i)
  })

  it('preserva checagem de tamanho máximo ao ler arquivo de backup na transferência', async () => {
    const oversizedFile = {
      size: MAX_BACKUP_FILE_BYTES + 1,
    } as File

    await expect(readTextFile(oversizedFile)).rejects.toThrow(/limite máximo/i)
  })
})
