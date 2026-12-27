import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { deflateSync } from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { WorkspaceBackup } from '../../src/core/domain/backup'
import type { EdgeRecord, NodeRecord } from '../../src/core/domain/canvas'
import type { PortableImageAsset } from '../../src/core/domain/imageBackup'

test.use({ actionTimeout: 7_000 })

type PortableWorkspaceBackup = WorkspaceBackup & {
  images?: PortableImageAsset[]
}

const BASE_TIMESTAMP = 1_766_500_000_000

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return
    }
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`)
    }
  })
  return errors
}

async function blockExternalNetwork(page: Page) {
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (
      url.startsWith('http://127.0.0.1') ||
      url.startsWith('http://localhost') ||
      url.startsWith('blob:') ||
      url.startsWith('data:')
    ) {
      return route.continue()
    }
    return route.abort()
  })
}

// PNG sintético 240x180 com borda externa vermelha (#FF0000, 36 px) e miolo azul/verde.
// Permite comprovar M18 após restauração: nenhum recorte deve vazar pixels vermelhos no PNG/PDF.
function buildSyntheticCropTestPng(): Buffer {
  const width = 240
  const height = 180
  const raw = Buffer.alloc((width * 4 + 1) * height)

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1)
    raw[rowStart] = 0
    for (let x = 0; x < width; x += 1) {
      const idx = rowStart + 1 + x * 4
      const inOuterBorder = x < 36 || x >= width - 36 || y < 36 || y >= height - 36
      if (inOuterBorder) {
        raw[idx] = 255
        raw[idx + 1] = 0
        raw[idx + 2] = 0
        raw[idx + 3] = 255
      } else if (x < width / 2) {
        raw[idx] = 32
        raw[idx + 1] = 110
        raw[idx + 2] = 185
        raw[idx + 3] = 255
      } else {
        raw[idx] = 34
        raw[idx + 1] = 158
        raw[idx + 2] = 104
        raw[idx + 3] = 255
      }
    }
  }

  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    crcTable[n] = c >>> 0
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i += 1) {
      c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const typeBuf = Buffer.from(type, 'ascii')
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
    return Buffer.concat([len, typeBuf, data, crcBuf])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  expect(buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true)
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  }
}

function buildCombinedC8Fixture(pngBuf: Buffer): PortableWorkspaceBackup {
  const stamp = BASE_TIMESTAMP
  const sha256 = createHash('sha256').update(pngBuf).digest('hex')
  const assetId = 'img-c8-shared-photo'
  const workspaceId = 'ws-c8-restore'
  const rootId = 'cv-c8-root'
  const childId = 'cv-c8-child'
  const secondRootId = 'cv-c8-second-root'

  return {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: stamp + 1_000,
    workspace: {
      id: workspaceId,
      name: 'Cena Integrada C8',
      description: 'Projeto sintético com campos combinados C2–C6 para restauração offline.',
      tags: [
        { id: 'tag-c8-rotas', name: 'Rotas', color: '#3b82f6' },
        { id: 'tag-c8-midia', name: 'Mídia', color: '#10b981' },
      ],
      createdAt: stamp,
      updatedAt: stamp + 500,
    },
    canvases: [
      {
        canvas: {
          id: rootId,
          workspaceId,
          parentCanvasId: null,
          name: 'Quadro Principal C8',
          description: 'Quadro raiz com notas, formas, mídia compartilhada recortada e conexões C5–C6.',
          viewport: { x: 480, y: 280, zoom: 0.85 },
          tagIds: ['tag-c8-rotas', 'tag-c8-midia'],
          createdAt: stamp,
          updatedAt: stamp + 5_000,
        },
        groups: [
          {
            id: 'grp-c8-neg',
            canvasId: rootId,
            name: 'Grupo Negativo C8',
            color: '#4E8EF7',
            fillOpacity: 0.12,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 100,
          },
        ],
        nodes: [
          // C2: nota só de título (descriptionState: absent, fundo transparente)
          {
            id: 'n-c8-title-only',
            canvasId: rootId,
            groupId: 'grp-c8-neg',
            type: 'text',
            position: { x: -460, y: -240 },
            width: 220,
            height: 52,
            zIndex: 1,
            style: { titleColor: '#F8FAFC', fillOpacity: 0 },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 110,
            data: {
              title: 'Nota só de título C8',
              content: { type: 'doc', content: [{ type: 'paragraph' }] },
              presentation: 'note',
              descriptionState: 'absent',
            },
          },
          // C2: nota rica aberta com bodyColor manual e formatação Tiptap
          {
            id: 'n-c8-rich',
            canvasId: rootId,
            groupId: 'grp-c8-neg',
            type: 'text',
            position: { x: -180, y: -240 },
            width: 280,
            height: 175,
            zIndex: 2,
            style: {
              backgroundColor: '#1E293B',
              borderColor: '#38BDF8',
              titleColor: '#F8FAFC',
              bodyColor: '#E2E8F0',
              fillOpacity: 0.88,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 120,
            data: {
              title: 'Nota rica com acentuação',
              presentation: 'note',
              descriptionState: 'open',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Texto com ' },
                      { type: 'text', text: 'negrito', marks: [{ type: 'bold' }] },
                      { type: 'text', text: ', ' },
                      { type: 'text', text: 'destaque', marks: [{ type: 'highlight' }] },
                      { type: 'text', text: ' e ' },
                      {
                        type: 'text',
                        text: 'link local',
                        marks: [{ type: 'link', attrs: { href: 'https://nexora.local/c8' } }],
                      },
                      { type: 'text', text: '.' },
                    ],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [
                          { type: 'paragraph', content: [{ type: 'text', text: 'Acento preservado: ç, ã, ó' }] },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
          // C2: nota recolhida preservando conteúdo oculto
          {
            id: 'n-c8-collapsed',
            canvasId: rootId,
            type: 'text',
            position: { x: 160, y: -220 },
            width: 240,
            height: 52,
            zIndex: 3,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 130,
            data: {
              title: 'Nota recolhida C8',
              presentation: 'note',
              descriptionState: 'collapsed',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'CONTEUDO_RECOLHIDO_PRESERVADO_C8' }],
                  },
                ],
              },
            },
          },
          // C2: texto livre com cor de título e corpo
          {
            id: 'n-c8-free',
            canvasId: rootId,
            type: 'text',
            position: { x: 450, y: -220 },
            width: 240,
            height: 96,
            zIndex: 4,
            style: {
              titleColor: '#FDE047',
              bodyColor: '#FEF9C3',
              fillOpacity: 0,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 135,
            data: {
              title: 'Texto livre C8',
              presentation: 'free',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Anotação solta preservada após restauração.' }],
                  },
                ],
              },
            },
          },
          // C3: elipse livre (proporção não 1:1)
          {
            id: 'n-c8-ellipse',
            canvasId: rootId,
            type: 'shape',
            position: { x: -440, y: 60 },
            width: 220,
            height: 110,
            zIndex: 5,
            style: {
              backgroundColor: '#2E4057',
              borderColor: '#66A1FF',
              titleColor: '#FFFFFF',
              fillOpacity: 0.85,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 140,
            data: { kind: 'circle', title: 'Elipse Livre C8' },
          },
          // C3: triângulo
          {
            id: 'n-c8-triangle',
            canvasId: rootId,
            type: 'shape',
            position: { x: -140, y: 50 },
            width: 170,
            height: 140,
            zIndex: 6,
            style: {
              backgroundColor: '#4A314D',
              borderColor: '#D67AB1',
              titleColor: '#FFFFFF',
              fillOpacity: 0.8,
            },
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 145,
            data: { kind: 'triangle', title: 'Triângulo C8' },
          },
          // C4: três cópias da mesma foto compartilhada com recortes independentes e legendas
          {
            id: 'n-c8-img-landscape',
            canvasId: rootId,
            type: 'image',
            position: { x: 140, y: 40 },
            width: 260,
            height: 290,
            zIndex: 7,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 150,
            data: {
              title: 'Foto Paisagem C8',
              description: 'Descrição de fallback',
              caption: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Legenda rica: ' },
                      { type: 'text', text: 'negrito', marks: [{ type: 'bold' }] },
                      { type: 'text', text: ', ' },
                      { type: 'text', text: 'destaque', marks: [{ type: 'highlight' }] },
                      { type: 'text', text: ' e ' },
                      {
                        type: 'text',
                        text: 'link',
                        marks: [{ type: 'link', attrs: { href: 'https://nexora.local/foto-c8' } }],
                      },
                    ],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Coração e órgão' }] }],
                      },
                    ],
                  },
                ],
              },
              textExpanded: true,
              crop: { x: 0.2, y: 0.28, width: 0.6, height: 0.36 },
              assetId,
              pixelWidth: 240,
              pixelHeight: 180,
              detailsVisible: true,
            },
          },
          {
            id: 'n-c8-img-portrait',
            canvasId: rootId,
            type: 'image',
            position: { x: 460, y: 40 },
            width: 190,
            height: 310,
            zIndex: 8,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 155,
            data: {
              title: 'Foto Retrato Legada C8',
              description: 'Descrição simples legada sem legenda Tiptap.',
              crop: { x: 0.36, y: 0.25, width: 0.28, height: 0.5 },
              assetId,
              pixelWidth: 240,
              pixelHeight: 180,
              detailsVisible: true,
            },
          },
          {
            id: 'n-c8-img-square',
            canvasId: rootId,
            type: 'image',
            position: { x: 710, y: 40 },
            width: 180,
            height: 180,
            zIndex: 9,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 160,
            data: {
              title: 'Foto Quadrada C8',
              description: '',
              crop: { x: 0.32, y: 0.26, width: 0.36, height: 0.48 },
              assetId,
              pixelWidth: 240,
              pixelHeight: 180,
              detailsVisible: false,
            },
          },
          // Subcanvas filho e referência cruzada distante
          {
            id: 'n-c8-subcanvas',
            canvasId: rootId,
            type: 'subcanvas',
            position: { x: 1050, y: 260 },
            width: 260,
            height: 190,
            zIndex: 10,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 165,
            data: {
              title: 'Subcanvas Filho C8',
              targetCanvasId: childId,
              description: 'Quadro interno com miniatura.',
            },
          },
          {
            id: 'n-c8-reference',
            canvasId: rootId,
            type: 'reference',
            position: { x: 1480, y: 520 },
            width: 240,
            height: 110,
            zIndex: 11,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 170,
            data: {
              title: 'Segunda Raiz C8',
              targetCanvasId: secondRootId,
              description: 'Referência fora da câmera inicial.',
            },
          },
        ],
        edges: [
          // C5: reta contínua fina com setas nas duas pontas
          {
            id: 'e-c8-solid',
            canvasId: rootId,
            source: 'n-c8-title-only',
            target: 'n-c8-rich',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'Contínuo 1px',
            path: 'straight',
            direction: 'both',
            strokeWidth: 1,
            strokePattern: 'solid',
            color: '#66A1FF',
            createdAt: stamp,
            updatedAt: stamp + 180,
          },
          // C5 + C6: ortogonal tracejado grosso com múltiplas dobras manuais
          {
            id: 'e-c8-bends',
            canvasId: rootId,
            source: 'n-c8-ellipse',
            target: 'n-c8-img-landscape',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'Dobras manuais',
            description: 'Rota ortogonal com múltiplas dobras fixas.',
            path: 'orthogonal',
            direction: 'forward',
            strokeWidth: 5,
            strokePattern: 'dashed',
            color: '#22C55E',
            manualRoute: {
              axis: 'x',
              position: -190,
              bends: [{ axis: 'y', position: 260 }],
            },
            createdAt: stamp,
            updatedAt: stamp + 185,
          },
          // C5 + C6: Bézier pontilhado grosso com controles manuais e rótulo deslocado
          {
            id: 'e-c8-bezier',
            canvasId: rootId,
            source: 'n-c8-triangle',
            target: 'n-c8-subcanvas',
            sourceHandle: 'bottom',
            targetHandle: 'left',
            label: 'Bézier deslocado',
            path: 'bezier',
            direction: 'both',
            strokeWidth: 6,
            strokePattern: 'dotted',
            color: '#F59E0B',
            bezierControls: {
              source: { x: 120, y: 220 },
              target: { x: -160, y: 120 },
            },
            labelPosition: { t: 0.45, offset: -54 },
            createdAt: stamp,
            updatedAt: stamp + 190,
          },
          // Arredondado reverso até referência distante
          {
            id: 'e-c8-rounded',
            canvasId: rootId,
            source: 'n-c8-subcanvas',
            target: 'n-c8-reference',
            sourceHandle: 'right',
            targetHandle: 'top',
            label: 'Entre páginas',
            path: 'rounded',
            direction: 'reverse',
            strokeWidth: 2,
            strokePattern: 'solid',
            color: '#A78BFA',
            createdAt: stamp,
            updatedAt: stamp + 195,
          },
        ],
      },
      {
        canvas: {
          id: childId,
          workspaceId,
          parentCanvasId: rootId,
          name: 'Subcanvas Filho C8',
          description: 'Subcanvas com formas para prévia.',
          viewport: { x: 0, y: 0, zoom: 1 },
          tagIds: ['tag-c8-midia'],
          createdAt: stamp,
          updatedAt: stamp + 200,
        },
        groups: [],
        nodes: [
          {
            id: 'child-c8-rect',
            canvasId: childId,
            type: 'shape',
            position: { x: 40, y: 40 },
            width: 140,
            height: 90,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 205,
            data: { kind: 'rectangle', title: 'Interno A' },
          },
          {
            id: 'child-c8-tri',
            canvasId: childId,
            type: 'shape',
            position: { x: 240, y: 120 },
            width: 120,
            height: 100,
            zIndex: 2,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 210,
            data: { kind: 'triangle', title: 'Interno B' },
          },
        ],
        edges: [
          {
            id: 'child-c8-e1',
            canvasId: childId,
            source: 'child-c8-rect',
            target: 'child-c8-tri',
            label: '',
            path: 'straight',
            direction: 'forward',
            color: '#878783',
            createdAt: stamp,
            updatedAt: stamp + 215,
          },
        ],
      },
      {
        canvas: {
          id: secondRootId,
          workspaceId,
          parentCanvasId: null,
          name: 'Segunda Raiz C8',
          description: 'Segunda raiz para validar vínculo e árvore.',
          viewport: { x: 10, y: 20, zoom: 1 },
          tagIds: ['tag-c8-rotas'],
          createdAt: stamp,
          updatedAt: stamp + 220,
        },
        groups: [],
        nodes: [
          {
            id: 'second-c8-note',
            canvasId: secondRootId,
            type: 'text',
            position: { x: 160, y: 120 },
            width: 240,
            height: 100,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: stamp,
            updatedAt: stamp + 225,
            data: {
              title: 'Destino da referência C8',
              presentation: 'note',
              descriptionState: 'open',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Segunda raiz preservada após restauração offline.' }],
                  },
                ],
              },
            },
          },
        ],
        edges: [],
      },
    ],
    images: [
      {
        id: assetId,
        mimeType: 'image/png',
        size: pngBuf.length,
        sha256,
        data: pngBuf.toString('base64'),
      },
    ],
  }
}

function nodeSemanticKey(node: NodeRecord): string {
  switch (node.type) {
    case 'text':
      return `text:${node.data.presentation}:${node.data.title}`
    case 'image':
      return `image:${node.data.title}`
    case 'shape':
      return `shape:${node.data.kind}:${node.data.title}`
    case 'subcanvas':
      return `subcanvas:${node.data.title}`
    case 'reference':
      return `reference:${node.data.title}`
  }
}

function collectAllIds(backup: PortableWorkspaceBackup): Set<string> {
  const ids = new Set<string>([backup.workspace.id])
  for (const tag of backup.workspace.tags ?? []) {
    ids.add(tag.id)
  }
  for (const snapshot of backup.canvases) {
    ids.add(snapshot.canvas.id)
    for (const group of snapshot.groups) ids.add(group.id)
    for (const node of snapshot.nodes) ids.add(node.id)
    for (const edge of snapshot.edges) ids.add(edge.id)
  }
  for (const image of backup.images ?? []) {
    ids.add(image.id)
  }
  return ids
}

function assertRemappedIdentitiesAndIntegrity(
  exported: PortableWorkspaceBackup,
  previous: PortableWorkspaceBackup,
) {
  expect(exported.format).toBe('nexora-workspace-backup')
  expect(exported.schemaVersion).toBe(1)
  expect(Number.isInteger(exported.exportedAt)).toBe(true)
  expect(exported.exportedAt).toBeGreaterThanOrEqual(0)

  const previousIds = collectAllIds(previous)
  const exportedIds = collectAllIds(exported)

  expect(exported.workspace.id).not.toBe(previous.workspace.id)
  for (const exportedId of exportedIds) {
    expect(previousIds.has(exportedId)).toBe(false)
  }

  const workspaceTagIds = new Set((exported.workspace.tags ?? []).map((tag) => tag.id))
  const canvasById = new Map(exported.canvases.map((snapshot) => [snapshot.canvas.id, snapshot.canvas]))
  expect(canvasById.size).toBe(exported.canvases.length)

  const imageById = new Map((exported.images ?? []).map((image) => [image.id, image]))
  expect(imageById.size).toBe((exported.images ?? []).length)
  const referencedAssetIds = new Set<string>()

  for (const { canvas, groups, nodes, edges } of exported.canvases) {
    expect(canvas.workspaceId).toBe(exported.workspace.id)
    if (canvas.parentCanvasId !== null) {
      expect(canvasById.has(canvas.parentCanvasId)).toBe(true)
      expect(canvas.parentCanvasId).not.toBe(canvas.id)
    }
    for (const tagId of canvas.tagIds ?? []) {
      expect(workspaceTagIds.has(tagId)).toBe(true)
    }

    const groupIds = new Set(groups.map((group) => group.id))
    expect(groupIds.size).toBe(groups.length)
    for (const group of groups) {
      expect(group.canvasId).toBe(canvas.id)
    }

    const nodeIds = new Set(nodes.map((node) => node.id))
    expect(nodeIds.size).toBe(nodes.length)
    for (const node of nodes) {
      expect(node.canvasId).toBe(canvas.id)
      if (node.groupId !== undefined) {
        expect(groupIds.has(node.groupId)).toBe(true)
      }
      if (node.type === 'subcanvas') {
        const target = canvasById.get(node.data.targetCanvasId)
        expect(target).toBeDefined()
        expect(target?.parentCanvasId).toBe(canvas.id)
      } else if (node.type === 'reference') {
        const target = canvasById.get(node.data.targetCanvasId)
        expect(target).toBeDefined()
        expect(target?.id).not.toBe(canvas.id)
      } else if (node.type === 'image' && node.data.assetId !== undefined) {
        expect(imageById.has(node.data.assetId)).toBe(true)
        referencedAssetIds.add(node.data.assetId)
      }
    }

    const edgeIds = new Set(edges.map((edge) => edge.id))
    expect(edgeIds.size).toBe(edges.length)
    for (const edge of edges) {
      expect(edge.canvasId).toBe(canvas.id)
      expect(edge.source).not.toBe(edge.target)
      expect(nodeIds.has(edge.source)).toBe(true)
      expect(nodeIds.has(edge.target)).toBe(true)
    }
  }

  expect([...referencedAssetIds].sort()).toEqual([...imageById.keys()].sort())
}

function canonicalizeBackup(backup: PortableWorkspaceBackup) {
  const tagNameById = new Map((backup.workspace.tags ?? []).map((tag) => [tag.id, tag.name]))
  const canvasNameById = new Map(
    backup.canvases.map((snapshot) => [snapshot.canvas.id, snapshot.canvas.name]),
  )
  const imageById = new Map((backup.images ?? []).map((image) => [image.id, image]))

  const canvases = backup.canvases
    .map(({ canvas, groups, nodes, edges }) => {
      const groupNameById = new Map(groups.map((group) => [group.id, group.name]))
      const nodeKeyById = new Map(nodes.map((node) => [node.id, nodeSemanticKey(node)]))

      const canonicalGroups = groups
        .map((group) => ({
          name: group.name,
          color: group.color ?? null,
          fillOpacity: group.fillOpacity ?? null,
          schemaVersion: group.schemaVersion,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

      const canonicalNodes = nodes
        .map((node) => {
          const base = {
            key: nodeSemanticKey(node),
            type: node.type,
            groupName: node.groupId !== undefined ? (groupNameById.get(node.groupId) ?? null) : null,
            position: node.position,
            width: node.width,
            height: node.height,
            zIndex: node.zIndex,
            style: node.style ?? null,
            schemaVersion: node.schemaVersion,
          }

          if (node.type === 'text') {
            return {
              ...base,
              data: {
                title: node.data.title,
                content: node.data.content,
                presentation: node.data.presentation,
                descriptionState: node.data.descriptionState ?? null,
              },
            }
          }
          if (node.type === 'shape') {
            return { ...base, data: node.data }
          }
          if (node.type === 'subcanvas' || node.type === 'reference') {
            return {
              ...base,
              data: {
                title: node.data.title,
                description: node.data.description ?? null,
                targetCanvasName: canvasNameById.get(node.data.targetCanvasId) ?? null,
              },
            }
          }

          const asset = node.data.assetId ? imageById.get(node.data.assetId) : undefined
          return {
            ...base,
            data: {
              title: node.data.title,
              description: node.data.description,
              caption: node.data.caption ?? null,
              textExpanded: node.data.textExpanded ?? null,
              crop: node.data.crop ?? null,
              src: node.data.src ?? null,
              pixelWidth: node.data.pixelWidth ?? null,
              pixelHeight: node.data.pixelHeight ?? null,
              detailsVisible: node.data.detailsVisible ?? null,
              assetSha256: asset?.sha256 ?? null,
              assetMimeType: asset?.mimeType ?? null,
              assetSize: asset?.size ?? null,
            },
          }
        })
        .sort((a, b) => a.key.localeCompare(b.key, 'pt-BR'))

      const canonicalEdges = edges
        .map((edge: EdgeRecord) => ({
          sourceKey: nodeKeyById.get(edge.source) ?? null,
          targetKey: nodeKeyById.get(edge.target) ?? null,
          sourceHandle: edge.sourceHandle ?? null,
          targetHandle: edge.targetHandle ?? null,
          label: edge.label,
          description: edge.description ?? null,
          path: edge.path,
          direction: edge.direction,
          strokeWidth: edge.strokeWidth ?? null,
          strokePattern: edge.strokePattern ?? null,
          color: edge.color,
          manualRoute: edge.manualRoute ?? null,
          bezierControls: edge.bezierControls ?? null,
          labelPosition: edge.labelPosition ?? null,
        }))
        .sort((a, b) =>
          `${a.sourceKey}->${a.targetKey}:${a.label}`.localeCompare(
            `${b.sourceKey}->${b.targetKey}:${b.label}`,
            'pt-BR',
          ),
        )

      return {
        name: canvas.name,
        description: canvas.description,
        parentCanvasName:
          canvas.parentCanvasId !== null ? (canvasNameById.get(canvas.parentCanvasId) ?? null) : null,
        viewport: canvas.viewport,
        tagNames: (canvas.tagIds ?? [])
          .map((tagId) => tagNameById.get(tagId) ?? '')
          .sort((a, b) => a.localeCompare(b, 'pt-BR')),
        groups: canonicalGroups,
        nodes: canonicalNodes,
        edges: canonicalEdges,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

  const images = (backup.images ?? [])
    .map((image) => ({
      mimeType: image.mimeType,
      size: image.size,
      sha256: image.sha256,
      data: image.data,
    }))
    .sort((a, b) => a.sha256.localeCompare(b.sha256))

  return {
    format: backup.format,
    schemaVersion: backup.schemaVersion,
    workspace: {
      name: backup.workspace.name,
      description: backup.workspace.description,
      tags: (backup.workspace.tags ?? [])
        .map((tag) => ({ name: tag.name, color: tag.color }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    },
    canvases,
    images,
  }
}

async function importBackupFromDashboard(
  page: Page,
  fileName: string,
  backup: PortableWorkspaceBackup,
) {
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar projeto' }).click(),
  ])
  await fileChooser.setFiles({
    name: fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup, null, 2), 'utf-8'),
  })

  const dialog = page.getByRole('dialog', { name: 'Importar projeto como nova cópia' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(backup.workspace.name)
  await expect(dialog).toContainText(`${backup.canvases.length} canvases`)
  await dialog.getByRole('button', { name: 'Importar como cópia' }).click()
  await expect(dialog).toHaveCount(0)

  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `Projeto "${backup.workspace.name}" importado como nova cópia.` }),
  ).toBeVisible()
}

async function exportProjectFromDashboard(
  page: Page,
  projectName: string,
): Promise<PortableWorkspaceBackup> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: `Exportar projeto ${projectName}` }).click(),
  ])
  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const content = await readFile(downloadPath!, 'utf-8')
  return JSON.parse(content) as PortableWorkspaceBackup
}

async function expectImageDecoded(card: Locator, expectedWidth: number, expectedHeight: number) {
  const img = card.locator('img').first()
  await expect(img).toBeVisible({ timeout: 10_000 })
  await expect
    .poll(() =>
      img.evaluate((el) =>
        el instanceof HTMLImageElement && el.complete
          ? { width: el.naturalWidth, height: el.naturalHeight }
          : { width: 0, height: 0 },
      ),
    )
    .toEqual({ width: expectedWidth, height: expectedHeight })
}

async function inspectPngInViewer(
  page: Page,
  pngBytes: Buffer,
): Promise<{
  width: number
  height: number
  pureRedBorderPixels: number
  nonTransparentPixels: number
}> {
  const viewer = await page.context().newPage()
  viewer.setDefaultTimeout(7_000)
  try {
    const dataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`
    await viewer.setContent('<!doctype html><html><body><canvas id="c"></canvas></body></html>')
    return await viewer.evaluate(async (url) => {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Falha ao abrir PNG no visualizador local'))
        img.src = url
      })
      const canvas = document.getElementById('c') as HTMLCanvasElement
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let pureRedBorderPixels = 0
      let nonTransparentPixels = 0
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!
        const g = data[i + 1]!
        const b = data[i + 2]!
        const a = data[i + 3]!
        if (a > 0) {
          nonTransparentPixels += 1
        }
        if (a > 200 && r > 235 && g < 20 && b < 20) {
          pureRedBorderPixels += 1
        }
      }
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        pureRedBorderPixels,
        nonTransparentPixels,
      }
    }, dataUrl)
  } finally {
    await viewer.close()
  }
}

test.describe('C8 · Restauração JSON offline entre dois contextos limpos e reexportação visual', () => {
  test('exporta JSON C2–C6 no contexto 1, restaura offline no contexto 2, valida semântica remapeada e reexporta PNG e PDF', async ({
    browser,
  }) => {
    test.setTimeout(120_000)

    const syntheticPng = buildSyntheticCropTestPng()
    const fixture = buildCombinedC8Fixture(syntheticPng)

    // Contexto 1 (limpo, offline): importa cena combinada C2–C6 e gera o JSON portátil de saída.
    let exportedFromContext1: PortableWorkspaceBackup
    const context1 = await browser.newContext({ acceptDownloads: true })
    try {
      const page1 = await context1.newPage()
      page1.setDefaultTimeout(7_000)
      const errors1 = trackRuntimeErrors(page1)
      await page1.emulateMedia({ reducedMotion: 'reduce' })
      await blockExternalNetwork(page1)

      await page1.goto('/')
      await expect(page1.getByText('Crie seu primeiro projeto')).toBeVisible()

      await importBackupFromDashboard(page1, 'c8-cena-origem.json', fixture)
      await page1.reload()
      await expect(page1.getByRole('link', { name: 'Cena Integrada C8', exact: true })).toBeVisible()

      exportedFromContext1 = await exportProjectFromDashboard(page1, 'Cena Integrada C8')
      assertRemappedIdentitiesAndIntegrity(exportedFromContext1, fixture)
      expect(canonicalizeBackup(exportedFromContext1)).toEqual(canonicalizeBackup(fixture))
      expect(errors1).toEqual([])
    } finally {
      await context1.close()
    }

    // Contexto 2 (limpo, offline, sem acesso aos arquivos originais): restaura o JSON do contexto 1,
    // reexporta JSON para provar equivalência semântica remapeada e reexporta PNG e PDF.
    const context2 = await browser.newContext({ acceptDownloads: true })
    try {
      const page2 = await context2.newPage()
      page2.setDefaultTimeout(7_000)
      const errors2 = trackRuntimeErrors(page2)
      await page2.emulateMedia({ reducedMotion: 'reduce' })
      await blockExternalNetwork(page2)

      await page2.goto('/')
      await expect(page2.getByText('Crie seu primeiro projeto')).toBeVisible()
      await expect(page2.getByRole('link', { name: 'Mar de Vidro', exact: true })).toHaveCount(0)

      await importBackupFromDashboard(page2, 'c8-cena-restaurada.json', exportedFromContext1)
      await page2.reload()
      await expect(page2.getByRole('link', { name: 'Cena Integrada C8', exact: true })).toBeVisible()
      await expect(page2.getByRole('link', { name: 'Mar de Vidro', exact: true })).toHaveCount(0)

      // 1. Reexporta JSON no contexto 2 e valida remapeamento de IDs e semântica completa C2–C6.
      const reexportedFromContext2 = await exportProjectFromDashboard(page2, 'Cena Integrada C8')
      assertRemappedIdentitiesAndIntegrity(reexportedFromContext2, exportedFromContext1)
      assertRemappedIdentitiesAndIntegrity(reexportedFromContext2, fixture)
      expect(canonicalizeBackup(reexportedFromContext2)).toEqual(canonicalizeBackup(exportedFromContext1))
      expect(canonicalizeBackup(reexportedFromContext2)).toEqual(canonicalizeBackup(fixture))

      // Comprova compartilhamento de ativo único entre os 3 cartões de imagem com recortes distintos.
      expect(reexportedFromContext2.images).toHaveLength(1)
      const restoredRoot = reexportedFromContext2.canvases.find(
        (snapshot) => snapshot.canvas.name === 'Quadro Principal C8',
      )
      expect(restoredRoot).toBeDefined()
      const restoredImageNodes = restoredRoot!.nodes.filter(
        (node): node is Extract<NodeRecord, { type: 'image' }> => node.type === 'image',
      )
      expect(restoredImageNodes).toHaveLength(3)
      const sharedAssetIds = new Set(restoredImageNodes.map((node) => node.data.assetId))
      expect(sharedAssetIds.size).toBe(1)
      expect(sharedAssetIds.has(reexportedFromContext2.images![0]!.id)).toBe(true)

      // 2. Abre o quadro principal restaurado e valida elementos essenciais na interface.
      await page2.getByRole('button', { name: 'Canvases do projeto Cena Integrada C8' }).click()
      await page2.getByRole('link', { name: /Quadro Principal C8/i }).first().click()
      await expect(page2.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })

      await expect(page2.locator('.nexora-group-frame').filter({ hasText: 'Grupo Negativo C8' })).toBeVisible()
      await expect(page2.locator('.nexora-note-card').filter({ hasText: 'Nota rica com acentuação' })).toBeVisible()
      await expect(page2.locator('.nexora-shape-card[aria-label="Elipse Livre C8"]')).toHaveAttribute(
        'data-shape-kind',
        'circle',
      )
      await expect(page2.locator('.nexora-shape-card[aria-label="Triângulo C8"]')).toHaveAttribute(
        'data-shape-kind',
        'triangle',
      )

      const restoredImageCard = page2.locator('.nexora-image-card').filter({ hasText: 'Foto Paisagem C8' })
      await expect(restoredImageCard).toBeVisible()
      await expectImageDecoded(restoredImageCard, 240, 180)

      // 3. Reexporta PNG inteiro offline após restauração e valida dimensões e recorte M18.
      await page2.getByTestId('export-open').click()
      const dialog = page2.getByTestId('export-dialog')
      await expect(dialog).toBeVisible()
      await expect(page2.getByTestId('export-counts')).toHaveText('11 cartões · 1 grupo · 4 relações')

      const dimsText = await page2.getByTestId('export-dimensions').innerText()
      const dimsMatch = dimsText.match(/(\d+)\s*×\s*(\d+)\s*px/)
      expect(dimsMatch).not.toBeNull()
      const previewW = Number(dimsMatch![1])
      const previewH = Number(dimsMatch![2])

      const [dlPng] = await Promise.all([
        page2.waitForEvent('download'),
        page2.getByTestId('export-submit').click(),
      ])
      const pngPath = await dlPng.path()
      expect(pngPath).toBeTruthy()
      const pngBytes = await readFile(pngPath!)
      expect(readPngDimensions(pngBytes)).toEqual({ width: previewW, height: previewH })

      const pngInspection = await inspectPngInViewer(page2, pngBytes)
      expect(pngInspection.width).toBe(previewW)
      expect(pngInspection.height).toBe(previewH)
      expect(pngInspection.nonTransparentPixels).toBeGreaterThan(10_000)
      expect(pngInspection.pureRedBorderPixels).toBe(0)

      // 4. Reexporta PDF inteiro paginado offline após restauração e valida estrutura e recorte.
      await page2.getByTestId('export-format-pdf').click()
      await page2.getByTestId('export-pdf-scale').click()
      const pagesText = await page2.getByTestId('export-pages').innerText()
      const pagesMatch = pagesText.match(/^(\d+)\s+página/)
      expect(pagesMatch).not.toBeNull()
      const expectedPages = Number(pagesMatch![1])
      expect(expectedPages).toBeGreaterThan(1)

      const [dlPdf] = await Promise.all([
        page2.waitForEvent('download'),
        page2.getByTestId('export-submit').click(),
      ])
      const pdfPath = await dlPdf.path()
      expect(pdfPath).toBeTruthy()
      const pdfBytes = await readFile(pdfPath!)
      const pdfText = pdfBytes.toString('latin1')
      expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true)
      expect(pdfText).toContain(`/Count ${expectedPages}`)
      expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true)
      expect(pdfBytes.includes(syntheticPng)).toBe(false)

      await page2.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      expect(errors2).toEqual([])
    } finally {
      await context2.close()
    }
  })
})
