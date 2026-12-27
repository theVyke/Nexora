import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from '@/core/domain/backup'
import {
  canvasSnapshotSchema,
  imageCropSchema,
  nodeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type ImageCrop,
  type ImageNodeRecord,
  type RichText,
  type WorkspaceRecord,
} from '@/core/domain/canvas'
import { packImages, unpackImages } from '@/core/domain/imageBackup'
import { duplicateCardInSnapshot } from '@/features/board/cardActions'

const STAMP = 1_766_500_000_000
const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x10, 0x20, 0x30]

function makeWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-c4',
    name: 'Caderno C4',
    description: 'Projeto descartável para validação de mídia C4.',
    createdAt: STAMP,
    updatedAt: STAMP,
  }
}

function makeRichCaption(headingText = 'Cais Velho ao amanhecer'): RichText {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: headingText }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Registro ' },
          { type: 'text', text: 'importante', marks: [{ type: 'bold' }, { type: 'highlight' }] },
          { type: 'text', text: ' em ' },
          {
            type: 'text',
            text: 'diário de bordo',
            marks: [{ type: 'link', attrs: { href: 'https://exemplo.local/diario' } }],
          },
          { type: 'text', text: '.' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ângulo norte' }] }],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'referencia_cais', marks: [{ type: 'code' }] }],
              },
            ],
          },
        ],
      },
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Neblina densa na entrada.' }] }],
      },
    ],
  }
}

function makeImageNode(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'imagem-1',
    canvasId: 'canvas-raiz',
    type: 'image',
    position: { x: 100, y: 120 },
    width: 320,
    height: 240,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    data: {
      title: 'Cais Velho',
      description: 'Descrição simples de fallback',
      assetId: 'asset-cais',
      pixelWidth: 1200,
      pixelHeight: 800,
      detailsVisible: true,
    },
    ...overrides,
  }
}

function makeSnapshot(nodes: ImageNodeRecord[]): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-raiz',
      workspaceId: 'ws-c4',
      parentCanvasId: null,
      name: 'Quadro Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    nodes,
    edges: [],
    groups: [],
  }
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

describe('contrato C4 em domínio, duplicação e backup de imagens', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap
  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage')

  beforeEach(() => {
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1200,
      height: 800,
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

  it('mantém compatibilidade legada com cartões de imagem sem caption, textExpanded ou crop', async () => {
    const legacyBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        {
          canvas: {
            id: 'canvas-raiz',
            workspaceId: 'ws-c4',
            parentCanvasId: null,
            name: 'Quadro Legado',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: STAMP,
            updatedAt: STAMP,
          },
          nodes: [
            {
              id: 'img-legada-src',
              canvasId: 'canvas-raiz',
              type: 'image',
              position: { x: 40, y: 60 },
              width: 300,
              height: 220,
              zIndex: 1,
              schemaVersion: 1,
              createdAt: STAMP,
              updatedAt: STAMP,
              data: {
                title: 'Mapa antigo',
                description: 'Descrição simples preservada',
                src: '/cais-velho.png',
                detailsVisible: true,
              },
            },
            {
              id: 'img-legada-asset',
              canvasId: 'canvas-raiz',
              type: 'image',
              position: { x: 380, y: 60 },
              width: 300,
              height: 220,
              zIndex: 2,
              schemaVersion: 1,
              createdAt: STAMP,
              updatedAt: STAMP,
              data: {
                title: 'Foto anterior',
                description: 'Sem legenda rica',
                assetId: 'asset-legado',
                pixelWidth: 1200,
                pixelHeight: 800,
              },
            },
          ],
          edges: [],
          groups: [],
        },
      ],
    }

    const packed = await packImages(
      JSON.stringify(legacyBackup),
      new Map([['asset-legado', createFakeImageBlob()]]),
    )
    const { json, assets } = await unpackImages(packed)
    const parsed = parseWorkspaceBackup(json)
    const validatedSnapshot = canvasSnapshotSchema.parse(parsed.canvases[0])

    expect(assets.has('asset-legado')).toBe(true)
    const [legacySrc, legacyAsset] = validatedSnapshot.nodes
    expect(legacySrc.type).toBe('image')
    expect(legacyAsset.type).toBe('image')

    if (legacySrc.type === 'image') {
      expect(legacySrc.data.description).toBe('Descrição simples preservada')
      expect(legacySrc.data.caption).toBeUndefined()
      expect(legacySrc.data.textExpanded).toBeUndefined()
      expect(legacySrc.data.crop).toBeUndefined()
      expect('caption' in legacySrc.data).toBe(false)
      expect('textExpanded' in legacySrc.data).toBe(false)
      expect('crop' in legacySrc.data).toBe(false)
    }

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Caderno Legado Importado', () => `novo-${++seq}`)
    const remappedAssetNode = remapped.canvases[0].nodes[1]
    expect(remappedAssetNode.type).toBe('image')
    if (remappedAssetNode.type === 'image') {
      expect(remappedAssetNode.data.assetId).toBe('asset-legado')
      expect(remappedAssetNode.data.description).toBe('Sem legenda rica')
      expect(remappedAssetNode.data.caption).toBeUndefined()
      expect(remappedAssetNode.data.textExpanded).toBeUndefined()
      expect(remappedAssetNode.data.crop).toBeUndefined()
    }
  })

  it('preserva caption rica, textExpanded, crop normalizado, description e blob original na ida e volta', async () => {
    const richCaption = makeRichCaption()
    const crop: ImageCrop = { x: 0.15, y: 0.2, width: 0.6, height: 0.5 }
    const fullFrameCrop: ImageCrop = { x: 0, y: 0, width: 1, height: 1 }

    const nodeExpanded = makeImageNode({
      id: 'img-expandida',
      data: {
        title: 'Cais com recorte',
        description: 'Fallback em texto plano',
        caption: richCaption,
        textExpanded: true,
        crop,
        assetId: 'asset-original-1',
        pixelWidth: 1200,
        pixelHeight: 800,
        detailsVisible: true,
      },
    })

    const nodeCollapsed = makeImageNode({
      id: 'img-automatica',
      position: { x: 480, y: 120 },
      zIndex: 2,
      data: {
        title: 'Cais quadro inteiro',
        description: 'Fallback secundário',
        caption: richTextDocument('Legenda simples em documento Tiptap.'),
        textExpanded: false,
        crop: fullFrameCrop,
        assetId: 'asset-original-2',
        pixelWidth: 1200,
        pixelHeight: 800,
        detailsVisible: false,
      },
    })

    const bytes1 = [...PNG_BYTES, 1, 2, 3, 4]
    const bytes2 = [...PNG_BYTES, 5, 6, 7, 8]
    const v1Json = serializeWorkspaceBackup(
      makeWorkspace(),
      [makeSnapshot([nodeExpanded, nodeCollapsed])],
      STAMP,
    )
    const packed = await packImages(
      v1Json,
      new Map([
        ['asset-original-1', createFakeImageBlob(bytes1, 'image/png')],
        ['asset-original-2', createFakeImageBlob(bytes2, 'image/png')],
      ]),
    )

    const { json, assets } = await unpackImages(packed)
    const parsed = parseWorkspaceBackup(json)

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Caderno Restaurado', () => `id-${++seq}`)
    const [restoredExpanded, restoredCollapsed] = remapped.canvases[0].nodes

    expect(restoredExpanded.type).toBe('image')
    if (restoredExpanded.type === 'image') {
      expect(restoredExpanded.data.assetId).toBe('asset-original-1')
      expect(restoredExpanded.data.description).toBe('Fallback em texto plano')
      expect(restoredExpanded.data.caption).toEqual(richCaption)
      expect(restoredExpanded.data.textExpanded).toBe(true)
      expect(restoredExpanded.data.crop).toEqual(crop)
      expect(restoredExpanded.data.detailsVisible).toBe(true)
    }

    expect(restoredCollapsed.type).toBe('image')
    if (restoredCollapsed.type === 'image') {
      expect(restoredCollapsed.data.assetId).toBe('asset-original-2')
      expect(restoredCollapsed.data.textExpanded).toBe(false)
      expect(restoredCollapsed.data.crop).toEqual(fullFrameCrop)
      expect(restoredCollapsed.data.detailsVisible).toBe(false)
    }

    expect(await readBlobBytes(assets.get('asset-original-1')!)).toEqual(bytes1)
    expect(await readBlobBytes(assets.get('asset-original-2')!)).toEqual(bytes2)
  })

  it('compartilha o mesmo asset original entre cópias duplicadas com recortes e legendas independentes', async () => {
    const sharedAssetId = 'asset-compartilhado'
    const originalBytes = [...PNG_BYTES, 99, 88, 77, 66]
    const initialCaption = makeRichCaption('Primeira cópia')
    const initialCrop: ImageCrop = { x: 0, y: 0, width: 0.5, height: 0.5 }

    const baseSnapshot = makeSnapshot([
      makeImageNode({
        id: 'img-original',
        data: {
          title: 'Porto em dois detalhes',
          description: 'Descrição original',
          caption: initialCaption,
          textExpanded: true,
          crop: initialCrop,
          assetId: sharedAssetId,
          pixelWidth: 1200,
          pixelHeight: 800,
          detailsVisible: true,
        },
      }),
    ])

    const dupResult = duplicateCardInSnapshot(baseSnapshot, 'img-original', {
      createId: () => 'img-copia',
      now: STAMP + 100,
    })
    expect(dupResult).not.toBeNull()
    const duplicated = dupResult!.duplicatedNode
    expect(duplicated.type).toBe('image')

    // Verifica que a duplicação clona profundamente crop e caption e preserva assetId compartilhado
    if (duplicated.type === 'image') {
      expect(duplicated.data.assetId).toBe(sharedAssetId)
      expect(duplicated.data.textExpanded).toBe(true)
      expect(duplicated.data.crop).toEqual(initialCrop)
      expect(duplicated.data.crop).not.toBe(initialCrop)
      expect(duplicated.data.caption).toEqual(initialCaption)
      expect(duplicated.data.caption).not.toBe(initialCaption)

      // Altera o recorte, a legenda e o estado expandido apenas na cópia
      duplicated.data.crop = { x: 0.4, y: 0.3, width: 0.5, height: 0.6 }
      duplicated.data.textExpanded = false
      duplicated.data.caption = makeRichCaption('Segunda cópia recortada')
    }

    // O cartão original permanece intacto
    const originalInSnapshot = dupResult!.snapshot.nodes.find((n) => n.id === 'img-original')
    expect(originalInSnapshot?.type).toBe('image')
    if (originalInSnapshot?.type === 'image') {
      expect(originalInSnapshot.data.crop).toEqual(initialCrop)
      expect(originalInSnapshot.data.textExpanded).toBe(true)
      expect(originalInSnapshot.data.caption).toEqual(initialCaption)
    }

    const v1Json = serializeWorkspaceBackup(makeWorkspace(), [dupResult!.snapshot], STAMP)
    const packed = await packImages(
      v1Json,
      new Map([[sharedAssetId, createFakeImageBlob(originalBytes, 'image/png')]]),
    )

    // O pacote deve conter o binário original uma única vez, sem duplicação
    const portablePayload = JSON.parse(packed) as { images: Array<{ id: string }> }
    expect(portablePayload.images).toHaveLength(1)
    expect(portablePayload.images[0].id).toBe(sharedAssetId)

    const { json, assets } = await unpackImages(packed)
    expect(assets.size).toBe(1)
    expect(await readBlobBytes(assets.get(sharedAssetId)!)).toEqual(originalBytes)

    const parsed = parseWorkspaceBackup(json)
    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Cópias Compartilhadas', () => `remap-${++seq}`)
    const [remappedFirst, remappedSecond] = remapped.canvases[0].nodes

    expect(remappedFirst.type).toBe('image')
    expect(remappedSecond.type).toBe('image')
    if (remappedFirst.type === 'image' && remappedSecond.type === 'image') {
      expect(remappedFirst.data.assetId).toBe(sharedAssetId)
      expect(remappedSecond.data.assetId).toBe(sharedAssetId)
      expect(remappedFirst.data.crop).toEqual(initialCrop)
      expect(remappedSecond.data.crop).toEqual({ x: 0.4, y: 0.3, width: 0.5, height: 0.6 })
      expect(remappedFirst.data.textExpanded).toBe(true)
      expect(remappedSecond.data.textExpanded).toBe(false)
      expect(remappedFirst.data.caption).toEqual(initialCaption)
      expect(remappedSecond.data.caption).toEqual(makeRichCaption('Segunda cópia recortada'))
    }
  })

  it('rejeita recortes malformados ou fora dos limites 0..1 no domínio e no backup', () => {
    const invalidCrops: Array<Record<string, unknown>> = [
      { x: -0.1, y: 0, width: 0.5, height: 0.5 },
      { x: 0, y: -0.01, width: 0.5, height: 0.5 },
      { x: 1, y: 0, width: 0.1, height: 0.5 },
      { x: 0, y: 1, width: 0.5, height: 0.1 },
      { x: 0.2, y: 0.2, width: 0, height: 0.5 },
      { x: 0.2, y: 0.2, width: 0.5, height: 0 },
      { x: 0.2, y: 0.2, width: -0.2, height: 0.5 },
      { x: 0, y: 0, width: 1.2, height: 0.5 },
      { x: 0, y: 0, width: 0.5, height: 1.1 },
      { x: 0.6, y: 0, width: 0.5, height: 0.5 },
      { x: 0, y: 0.7, width: 0.5, height: 0.4 },
    ]

    for (const malformedCrop of invalidCrops) {
      expect(() => imageCropSchema.parse(malformedCrop)).toThrow()
      expect(() =>
        nodeSchema.parse(
          makeImageNode({
            data: {
              title: 'Recorte inválido',
              description: '',
              src: '/cais-velho.png',
              crop: malformedCrop as ImageCrop,
            },
          }),
        ),
      ).toThrow()

      const invalidBackup = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: STAMP,
        workspace: makeWorkspace(),
        canvases: [
          makeSnapshot([
            makeImageNode({
              data: {
                title: 'Recorte inválido no backup',
                description: '',
                src: '/cais-velho.png',
                crop: malformedCrop as ImageCrop,
              },
            }),
          ]),
        ],
      }
      expect(() => parseWorkspaceBackup(JSON.stringify(invalidBackup))).toThrow()
    }

    // Valores não finitos no domínio
    expect(() => imageCropSchema.parse({ x: Number.NaN, y: 0, width: 0.5, height: 0.5 })).toThrow()
    expect(() =>
      imageCropSchema.parse({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 0.5 }),
    ).toThrow()

    // Propriedade extra em crop no backup estrito
    const extraFieldBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeSnapshot([
          makeImageNode({
            data: {
              title: 'Recorte com campo extra',
              description: '',
              src: '/cais-velho.png',
              crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5, extra: true } as unknown as ImageCrop,
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(extraFieldBackup))).toThrow()
  })

  it('rejeita links inseguros, nós proibidos e documentos inválidos em caption no backup', () => {
    const unsafeHrefs = [
      'javascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
    ]

    for (const href of unsafeHrefs) {
      const backupWithUnsafeLink = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: STAMP,
        workspace: makeWorkspace(),
        canvases: [
          makeSnapshot([
            makeImageNode({
              data: {
                title: 'Legenda com link inseguro',
                description: '',
                src: '/cais-velho.png',
                caption: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        {
                          type: 'text',
                          text: 'Abrir',
                          marks: [{ type: 'link', attrs: { href } }],
                        },
                      ],
                    },
                  ],
                },
              },
            }),
          ]),
        ],
      }

      expect(() => parseWorkspaceBackup(JSON.stringify(backupWithUnsafeLink))).toThrow(
        'Link inseguro não é permitido no backup.',
      )
    }

    const backupWithForbiddenNode = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeSnapshot([
          makeImageNode({
            data: {
              title: 'Legenda com nó proibido',
              description: '',
              src: '/cais-velho.png',
              caption: {
                type: 'doc',
                content: [{ type: 'script' }],
              },
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(backupWithForbiddenNode))).toThrow(
      'Documento textual contém tipo de nó não permitido.',
    )

    const backupWithExternalMediaInCaption = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeSnapshot([
          makeImageNode({
            data: {
              title: 'Legenda com mídia externa',
              description: '',
              src: '/cais-velho.png',
              caption: {
                type: 'doc',
                content: [
                  {
                    type: 'image',
                    attrs: { src: 'https://externo.exemplo/foto.png' },
                  },
                ],
              },
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(backupWithExternalMediaInCaption))).toThrow(
      'Mídia externa ou caminho inseguro não é permitido no backup.',
    )

    const backupWithNonDocCaption = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeSnapshot([
          makeImageNode({
            data: {
              title: 'Legenda sem raiz doc',
              description: '',
              src: '/cais-velho.png',
              caption: {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Inválido' }],
              },
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(backupWithNonDocCaption))).toThrow()
  })
})
