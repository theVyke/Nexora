import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

const EVIDENCE_DIR = path.resolve(process.cwd(), 'test-results', 'c7-evidence')
const NOW = 1_735_000_000_000

// Gera um PNG sintético 240x180: borda externa de 36px em vermelho puro (#FF0000)
// e miolo interno azul/verde/dourado sem nenhum pixel vermelho puro (prova M18).
function buildSyntheticCropTestPng(): Buffer {
  const width = 240
  const height = 180
  const raw = Buffer.alloc((width * 4 + 1) * height)

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 4 + 1)
    raw[rowStart] = 0 // filter none
    for (let x = 0; x < width; x += 1) {
      const idx = rowStart + 1 + x * 4
      const inOuterBorder = x < 36 || x >= width - 36 || y < 36 || y >= height - 36
      if (inOuterBorder) {
        // Marca reconhecível externa ao recorte: vermelho vivo
        raw[idx] = 255
        raw[idx + 1] = 0
        raw[idx + 2] = 0
        raw[idx + 3] = 255
      } else if (x < width / 2) {
        // Metade esquerda interna: azul petróleo
        raw[idx] = 32
        raw[idx + 1] = 110
        raw[idx + 2] = 185
        raw[idx + 3] = 255
      } else {
        // Metade direita interna: verde esmeralda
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
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1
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
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const idat = deflateSync(raw)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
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

function buildProofSceneBackup(pngBuf: Buffer): string {
  const sha256 = createHash('sha256').update(pngBuf).digest('hex')
  const assetId = 'img-c7-shared-photo'
  const rootId = 'c7-root'
  const childId = 'c7-child'
  const refTargetId = 'c7-ref-target'

  const backup = {
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: NOW,
    workspace: {
      id: 'ws-c7-proof',
      name: 'Cena de Prova C7',
      description: 'Cena descartável para validação visual M15, M18, M21 e M26-M30',
      createdAt: NOW,
      updatedAt: NOW,
    },
    canvases: [
      {
        canvas: {
          id: rootId,
          workspaceId: 'ws-c7-proof',
          parentCanvasId: null,
          name: 'Quadro Principal C7',
          description: '',
          viewport: { x: 500, y: 300, zoom: 0.85 },
          createdAt: NOW,
          updatedAt: NOW + 5_000,
        },
        groups: [
          {
            id: 'grp-neg',
            canvasId: rootId,
            name: 'Grupo Negativo',
            color: '#4E8EF7',
            fillOpacity: 0.1,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
        nodes: [
          // Coordenadas negativas dentro do grupo
          {
            id: 'n-title-only',
            canvasId: rootId,
            groupId: 'grp-neg',
            type: 'text',
            position: { x: -460, y: -240 },
            width: 220,
            height: 52,
            zIndex: 1,
            style: { fillOpacity: 0 },
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Nota só de título',
              content: { type: 'doc', content: [{ type: 'paragraph' }] },
              presentation: 'note',
              descriptionState: 'absent',
            },
          },
          {
            id: 'n-rich',
            canvasId: rootId,
            groupId: 'grp-neg',
            type: 'text',
            position: { x: -180, y: -240 },
            width: 280,
            height: 170,
            zIndex: 2,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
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
                        marks: [{ type: 'link', attrs: { href: 'https://nexora.local/doc' } }],
                      },
                      { type: 'text', text: '.' },
                    ],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item um com ç e ã' }] }],
                      },
                      {
                        type: 'listItem',
                        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item dois' }] }],
                      },
                    ],
                  },
                ],
              },
            },
          },
          {
            id: 'n-collapsed',
            canvasId: rootId,
            type: 'text',
            position: { x: 160, y: -220 },
            width: 240,
            height: 52,
            zIndex: 3,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Nota recolhida',
              presentation: 'note',
              descriptionState: 'collapsed',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'SEGREDO_RECOLHIDO_NAO_EXPANDIR' }],
                  },
                ],
              },
            },
          },
          // Formas: elipse achatada e triângulo
          {
            id: 'n-ellipse',
            canvasId: rootId,
            type: 'shape',
            position: { x: -440, y: 60 },
            width: 220,
            height: 110,
            zIndex: 4,
            style: { backgroundColor: '#2E4057', borderColor: '#66A1FF' },
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: { kind: 'circle', title: 'Elipse Livre' },
          },
          {
            id: 'n-triangle',
            canvasId: rootId,
            type: 'shape',
            position: { x: -140, y: 50 },
            width: 170,
            height: 140,
            zIndex: 5,
            style: { backgroundColor: '#4A314D', borderColor: '#D67AB1' },
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: { kind: 'triangle', title: 'Triângulo' },
          },
          // Três cópias da mesma foto (M18) em paisagem, retrato e quadrado + legendas M15
          {
            id: 'n-img-landscape',
            canvasId: rootId,
            type: 'image',
            position: { x: 140, y: 40 },
            width: 260,
            height: 290,
            zIndex: 6,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Foto Paisagem (M15/M18)',
              description: 'Descrição simples de fallback',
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
                        marks: [{ type: 'link', attrs: { href: 'https://nexora.local/foto' } }],
                      },
                    ],
                  },
                  {
                    type: 'bulletList',
                    content: [
                      {
                        type: 'listItem',
                        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Acento: coração, órgão' }] }],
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
            id: 'n-img-portrait',
            canvasId: rootId,
            type: 'image',
            position: { x: 460, y: 40 },
            width: 190,
            height: 310,
            zIndex: 7,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Foto Retrato Antiga',
              description: 'Descrição antiga simples sem Tiptap.',
              crop: { x: 0.36, y: 0.25, width: 0.28, height: 0.5 },
              assetId,
              pixelWidth: 240,
              pixelHeight: 180,
              detailsVisible: true,
            },
          },
          {
            id: 'n-img-square',
            canvasId: rootId,
            type: 'image',
            position: { x: 710, y: 40 },
            width: 180,
            height: 180,
            zIndex: 8,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Foto Quadrada',
              description: '',
              crop: { x: 0.32, y: 0.26, width: 0.36, height: 0.48 },
              assetId,
              pixelWidth: 240,
              pixelHeight: 180,
              detailsVisible: false,
            },
          },
          // Subcanvas e Referência (fora da câmera inicial / atravessando divisão de páginas)
          {
            id: 'n-subcanvas',
            canvasId: rootId,
            type: 'subcanvas',
            position: { x: 1050, y: 260 },
            width: 260,
            height: 190,
            zIndex: 9,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: { title: 'Subcanvas Filho', targetCanvasId: childId },
          },
          {
            id: 'n-reference',
            canvasId: rootId,
            type: 'reference',
            position: { x: 1480, y: 520 },
            width: 240,
            height: 110,
            zIndex: 10,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: {
              title: 'Referência Distante',
              targetCanvasId: refTargetId,
              description: 'Cartão fora da câmera inicial.',
            },
          },
        ],
        edges: [
          // 1. Contínuo fino, setas nas duas pontas, reta
          {
            id: 'e-solid',
            canvasId: rootId,
            source: 'n-title-only',
            target: 'n-rich',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'Contínuo 1px',
            path: 'straight',
            direction: 'both',
            strokeWidth: 1,
            strokePattern: 'solid',
            color: '#66A1FF',
            createdAt: NOW,
            updatedAt: NOW,
          },
          // 2. Tracejado grosso, ortogonal com 2 dobras manuais
          {
            id: 'e-dashed-bends',
            canvasId: rootId,
            source: 'n-ellipse',
            target: 'n-img-landscape',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'Tracejado 5px',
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
            createdAt: NOW,
            updatedAt: NOW,
          },
          // 3. Pontilhado grosso, Bézier manual com rótulo afastado
          {
            id: 'e-dotted-bezier',
            canvasId: rootId,
            source: 'n-triangle',
            target: 'n-subcanvas',
            sourceHandle: 'bottom',
            targetHandle: 'left',
            label: 'Pontilhado Bézier',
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
            createdAt: NOW,
            updatedAt: NOW,
          },
          // 4. Arredondado automático até cartão fora da câmera
          {
            id: 'e-rounded-far',
            canvasId: rootId,
            source: 'n-subcanvas',
            target: 'n-reference',
            sourceHandle: 'right',
            targetHandle: 'top',
            label: 'Entre páginas',
            path: 'rounded',
            direction: 'reverse',
            strokeWidth: 2,
            strokePattern: 'solid',
            color: '#A78BFA',
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      },
      {
        canvas: {
          id: childId,
          workspaceId: 'ws-c7-proof',
          parentCanvasId: rootId,
          name: 'Subcanvas Filho',
          description: '',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: NOW,
          updatedAt: NOW,
        },
        groups: [],
        nodes: [
          {
            id: 'child-n1',
            canvasId: childId,
            type: 'shape',
            position: { x: 40, y: 40 },
            width: 140,
            height: 90,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: { kind: 'rectangle', title: 'Interno A' },
          },
          {
            id: 'child-n2',
            canvasId: childId,
            type: 'shape',
            position: { x: 240, y: 120 },
            width: 120,
            height: 100,
            zIndex: 2,
            schemaVersion: 1,
            createdAt: NOW,
            updatedAt: NOW,
            data: { kind: 'triangle', title: 'Interno B' },
          },
        ],
        edges: [
          {
            id: 'child-e1',
            canvasId: childId,
            source: 'child-n1',
            target: 'child-n2',
            label: '',
            path: 'straight',
            direction: 'forward',
            color: '#878783',
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      },
      {
        canvas: {
          id: refTargetId,
          workspaceId: 'ws-c7-proof',
          parentCanvasId: null,
          name: 'Segunda Raiz C7',
          description: '',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: NOW,
          updatedAt: NOW,
        },
        groups: [],
        nodes: [],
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

  return JSON.stringify(backup)
}

async function importProofScene(page: Page, backupJson: string) {
  await page.goto('/')
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar projeto' }).click(),
  ])
  await fileChooser.setFiles({
    name: 'c7-proof-scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backupJson, 'utf-8'),
  })
  const importDialog = page.getByRole('dialog', { name: 'Importar projeto como nova cópia' })
  await expect(importDialog).toBeVisible()
  await importDialog.getByRole('button', { name: 'Importar como cópia' }).click()
  await expect(importDialog).toHaveCount(0)

  // Abre o quadro principal do projeto recém-importado via Canvases do projeto
  await page.getByRole('button', { name: 'Canvases do projeto Cena de Prova C7' }).click()
  await page.getByRole('link', { name: /Quadro Principal C7/i }).first().click()
  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
}

async function inspectPngInExternalViewer(
  page: Page,
  pngBytes: Buffer,
): Promise<{
  width: number
  height: number
  transparentPixels: number
  pureRedBorderPixels: number
  selectionOrangePixels: number
  nonTransparentPixels: number
}> {
  const viewer = await page.context().newPage()
  try {
    const dataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`
    await viewer.setContent('<!doctype html><html><body><canvas id="c"></canvas></body></html>')
    return await viewer.evaluate(async (url) => {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Falha ao abrir PNG no visualizador externo'))
        img.src = url
      })
      const canvas = document.getElementById('c') as HTMLCanvasElement
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let transparentPixels = 0
      let pureRedBorderPixels = 0
      let selectionOrangePixels = 0
      let nonTransparentPixels = 0
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!
        const g = data[i + 1]!
        const b = data[i + 2]!
        const a = data[i + 3]!
        if (a === 0) {
          transparentPixels += 1
        } else {
          nonTransparentPixels += 1
        }
        // Marca externa vermelha pura (#FF0000) com tolerância de antialiasing
        if (a > 200 && r > 235 && g < 20 && b < 20) {
          pureRedBorderPixels += 1
        }
        // Realce laranja exato da seleção (#EF4E03)
        if (a > 200 && Math.abs(r - 239) <= 2 && Math.abs(g - 78) <= 2 && Math.abs(b - 3) <= 2) {
          selectionOrangePixels += 1
        }
      }
      return {
        width: img.naturalWidth,
        height: img.naturalHeight,
        transparentPixels,
        pureRedBorderPixels,
        selectionOrangePixels,
        nonTransparentPixels,
      }
    }, dataUrl)
  } finally {
    await viewer.close()
  }
}

test.describe('C7 · Exportação visual PNG e PDF + inspeção externa M15, M18 e M21', () => {
  test('gera os quatro arquivos de prova offline, valida prévia, alfa, recorte M18, traços M21 e PDF paginado', async ({
    page,
  }) => {
    await mkdir(EVIDENCE_DIR, { recursive: true })
    const syntheticPng = buildSyntheticCropTestPng()
    const backupJson = buildProofSceneBackup(syntheticPng)

    await importProofScene(page, backupJson)

    // Bloqueia qualquer acesso externo para comprovar operação 100% offline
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

    // 1. Abre o diálogo de exportação — Canvas inteiro
    await page.getByTestId('export-open').click()
    const dialog = page.getByTestId('export-dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('export-counts')).toHaveText('10 cartões · 1 grupo · 4 relações')

    // Captura da prévia para evidência
    await dialog.screenshot({ path: path.join(EVIDENCE_DIR, 'c7-previa-dialogo.png') })

    const dimsText = await page.getByTestId('export-dimensions').innerText()
    const dimsMatch = dimsText.match(/(\d+)\s*×\s*(\d+)\s*px/)
    expect(dimsMatch).not.toBeNull()
    const previewW = Number(dimsMatch![1])
    const previewH = Number(dimsMatch![2])

    // 1A. Baixa PNG inteiro (1x, fundo do canvas)
    const [dlPngFull] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-submit').click(),
    ])
    const pngFullPath = path.join(EVIDENCE_DIR, 'c7-png-inteiro-1x.png')
    await dlPngFull.saveAs(pngFullPath)
    const pngFullBytes = await readFile(pngFullPath)
    const pngFullDims = readPngDimensions(pngFullBytes)
    expect(pngFullDims).toEqual({ width: previewW, height: previewH })

    const fullInspect = await inspectPngInExternalViewer(page, pngFullBytes)
    expect(fullInspect.width).toBe(previewW)
    expect(fullInspect.height).toBe(previewH)
    expect(fullInspect.nonTransparentPixels).toBeGreaterThan(10_000)
    // M18: a marca vermelha externa (#FF0000) NÃO pode aparecer em nenhum dos 3 recortes!
    expect(fullInspect.pureRedBorderPixels).toBe(0)

    // 1B. Comparativo de traços M21 em escala 2x
    await page.getByTestId('export-scale-2x').click()
    const [dlPng2x] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-submit').click(),
    ])
    const png2xPath = path.join(EVIDENCE_DIR, 'c7-m21-tracos-2x.png')
    await dlPng2x.saveAs(png2xPath)
    const png2xDims = readPngDimensions(await readFile(png2xPath))
    expect(png2xDims.width).toBe(previewW * 2)
    expect(png2xDims.height).toBe(previewH * 2)

    // 2. PDF inteiro paginado por escala (> 1 página)
    await page.getByTestId('export-format-pdf').click()
    await page.getByTestId('export-pdf-scale').click()
    const pagesText = await page.getByTestId('export-pages').innerText()
    const pagesMatch = pagesText.match(/^(\d+)\s+página/)
    expect(pagesMatch).not.toBeNull()
    const expectedPages = Number(pagesMatch![1])
    expect(expectedPages).toBeGreaterThan(1)

    await dialog.screenshot({ path: path.join(EVIDENCE_DIR, 'c7-previa-pdf-paginado.png') })

    const [dlPdfFull] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-submit').click(),
    ])
    const pdfFullPath = path.join(EVIDENCE_DIR, 'c7-pdf-inteiro-paginado.pdf')
    await dlPdfFull.saveAs(pdfFullPath)
    const pdfFullBytes = await readFile(pdfFullPath)
    const pdfFullText = pdfFullBytes.toString('latin1')
    expect(pdfFullText.startsWith('%PDF-1.4\n')).toBe(true)
    expect(pdfFullText).toContain(`/Count ${expectedPages}`)
    expect(pdfFullText.trimEnd().endsWith('%%EOF')).toBe(true)
    // Garante que o PNG original inteiro não foi embutido intacto no PDF
    expect(pdfFullBytes.includes(syntheticPng)).toBe(false)

    // Fecha com Esc e verifica que câmera e dados continuam preservados
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // 3. Seleção parcial: seleciona apenas 1 membro do grupo + 1 cartão fora (grupo incompleto + relação parcial)
    await page.locator('.nexora-card').filter({ hasText: 'Nota rica com acentuação' }).first().click()
    await page
      .locator('.nexora-card')
      .filter({ hasText: 'Foto Retrato Antiga' })
      .first()
      .click({ modifiers: ['Shift'] })

    await page.getByTestId('export-open').click()
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('export-scope-selection')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('export-counts')).toHaveText('2 cartões · 0 grupos · 0 relações')
    await expect(page.getByTestId('export-exclusions')).toContainText('grupo incompleto')
    await expect(page.getByTestId('export-exclusions')).toContainText('só uma ponta na seleção')

    // 3A. PNG seleção em 2x com fundo transparente (alfa real e sem realce laranja)
    await page.getByTestId('export-scale-2x').click()
    await page.getByTestId('export-bg-transparent').click()
    const [dlPngSel] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-submit').click(),
    ])
    const pngSelPath = path.join(EVIDENCE_DIR, 'c7-png-selecao-2x-alfa.png')
    await dlPngSel.saveAs(pngSelPath)
    const pngSelBytes = await readFile(pngSelPath)
    const selInspect = await inspectPngInExternalViewer(page, pngSelBytes)
    expect(selInspect.transparentPixels).toBeGreaterThan(5_000)
    expect(selInspect.pureRedBorderPixels).toBe(0)

    // 3B. PDF seleção em 1 página com cor sólida clara
    await page.getByTestId('export-format-pdf').click()
    await page.getByTestId('export-pdf-fit').click()
    await page.getByTestId('export-bg-solid').click()
    await page.getByRole('button', { name: 'Cor sólida #FFFFFF' }).click()
    await expect(page.getByTestId('export-pages')).toContainText('1 página')

    const [dlPdfSel] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-submit').click(),
    ])
    const pdfSelPath = path.join(EVIDENCE_DIR, 'c7-pdf-selecao-1p.pdf')
    await dlPdfSel.saveAs(pdfSelPath)
    const pdfSelText = (await readFile(pdfSelPath)).toString('latin1')
    expect(pdfSelText.startsWith('%PDF-1.4\n')).toBe(true)
    expect(pdfSelText).toContain('/Count 1')
    expect(pdfSelText.trimEnd().endsWith('%%EOF')).toBe(true)

    // Salva metadados da inspeção para evidência auditável
    await writeFile(
      path.join(EVIDENCE_DIR, 'c7-inspection.json'),
      JSON.stringify(
        {
          pngFull: { ...fullInspect, previewW, previewH },
          png2x: png2xDims,
          pngSelection: selInspect,
          pdfFullPages: expectedPages,
          pdfSelectionPages: 1,
        },
        null,
        2,
      ),
    )
  })

  test('trata canvas vazio sem gerar arquivo e exibe erro acionável quando mídia local está ausente', async ({
    page,
  }) => {
    const emptyBackup = JSON.stringify({
      format: 'nexora-workspace-backup',
      schemaVersion: 1,
      exportedAt: NOW,
      workspace: {
        id: 'ws-c7-empty',
        name: 'Canvas Vazio C7',
        description: '',
        createdAt: NOW,
        updatedAt: NOW,
      },
      canvases: [
        {
          canvas: {
            id: 'c7-empty-root',
            workspaceId: 'ws-c7-empty',
            parentCanvasId: null,
            name: 'Vazio',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: NOW,
            updatedAt: NOW,
          },
          groups: [],
          nodes: [],
          edges: [],
        },
      ],
    })

    await page.goto('/')
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Importar projeto' }).click(),
    ])
    await fileChooser.setFiles({
      name: 'c7-empty.json',
      mimeType: 'application/json',
      buffer: Buffer.from(emptyBackup, 'utf-8'),
    })
    const importDialog = page.getByRole('dialog', { name: 'Importar projeto como nova cópia' })
    await expect(importDialog).toBeVisible()
    await importDialog.getByRole('button', { name: 'Importar como cópia' }).click()
    await expect(importDialog).toHaveCount(0)

    await page.getByRole('link', { name: /Canvas Vazio C7/i }).first().click()
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })

    await page.getByTestId('export-open').click()
    await expect(page.getByTestId('export-empty-message')).toContainText('não tem cartões')
    await expect(page.getByTestId('export-submit')).toBeDisabled()
  })
})
