/**
 * C7 · M30 — Gerador mínimo de PDF rasterizado (sem dependências).
 *
 * Cada página recebe uma imagem RGB de 8 bits já comprimida (FlateDecode ou
 * DCTDecode). Apenas os pixels da região impressa entram no arquivo: nenhuma
 * foto original fica escondida atrás de máscara.
 */

export type PdfImage = {
  width: number
  height: number
  filter: 'FlateDecode' | 'DCTDecode'
  data: Uint8Array
}

export type PdfPageInput = {
  widthPt: number
  heightPt: number
  /** Posição da imagem em pt, a partir do canto superior esquerdo da folha. */
  placement: { x: number; y: number; width: number; height: number }
  image: PdfImage
  /** Cor de fundo da folha inteira (RGB 0–1). Ausente deixa a folha branca. */
  background?: { r: number; g: number; b: number } | undefined
}

const encoder = new TextEncoder()

function num(value: number): string {
  const rounded = Math.round(value * 1000) / 1000
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/0+$/, '')
}

function utf16Hex(value: string): string {
  let hex = 'FEFF'
  for (let i = 0; i < value.length; i += 1) {
    hex += value.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
  }
  return `<${hex}>`
}

function pdfDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `(D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z)`
}

export function buildPdf(
  pages: readonly PdfPageInput[],
  meta: { title: string; date?: Date },
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('O PDF precisa de pelo menos uma página.')
  }

  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0

  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
    chunks.push(bytes)
    length += bytes.length
  }

  // Objetos fixos: 1 catálogo, 2 árvore de páginas, 3 informações.
  const pageObjectIds: number[] = []
  let nextId = 4
  const plan = pages.map(() => {
    const pageId = nextId
    const contentId = nextId + 1
    const imageId = nextId + 2
    nextId += 3
    pageObjectIds.push(pageId)
    return { pageId, contentId, imageId }
  })
  const objectCount = nextId - 1

  const beginObject = (id: number) => {
    offsets[id] = length
    push(`${id} 0 obj\n`)
  }

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')

  beginObject(1)
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  beginObject(2)
  push(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] >>\nendobj\n`,
  )

  beginObject(3)
  push(
    `<< /Title ${utf16Hex(meta.title)} /Producer (Nexora) /Creator (Nexora) /CreationDate ${pdfDate(meta.date ?? new Date())} >>\nendobj\n`,
  )

  pages.forEach((page, index) => {
    const { pageId, contentId, imageId } = plan[index]!
    const { widthPt, heightPt, placement, image } = page
    const imageName = `/Im${index + 1}`

    beginObject(pageId)
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(widthPt)} ${num(heightPt)}] ` +
        `/Resources << /XObject << ${imageName} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    )

    const y = heightPt - placement.y - placement.height
    let content = ''
    if (page.background) {
      const { r, g, b } = page.background
      content += `${num(r)} ${num(g)} ${num(b)} rg 0 0 ${num(widthPt)} ${num(heightPt)} re f\n`
    }
    content += `q ${num(placement.width)} 0 0 ${num(placement.height)} ${num(placement.x)} ${num(y)} cm ${imageName} Do Q\n`
    const contentBytes = encoder.encode(content)
    beginObject(contentId)
    push(`<< /Length ${contentBytes.length} >>\nstream\n`)
    push(contentBytes)
    push('\nendstream\nendobj\n')

    beginObject(imageId)
    push(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${image.filter} /Length ${image.data.length} >>\nstream\n`,
    )
    push(image.data)
    push('\nendstream\nendobj\n')
  })

  const xrefOffset = length
  let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`
  for (let id = 1; id <= objectCount; id += 1) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  }
  push(xref)
  push(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  const output = new Uint8Array(length)
  let cursor = 0
  for (const chunk of chunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  return output
}

/** Converte RGBA (canvas) em RGB contíguo, descartando o alfa. */
export function rgbaToRgb(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const pixels = rgba.length / 4
  const rgb = new Uint8Array(pixels * 3)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i]!
    rgb[j + 1] = rgba[i + 1]!
    rgb[j + 2] = rgba[i + 2]!
  }
  return rgb
}

/** Compressão zlib (FlateDecode) pelo CompressionStream nativo do navegador. */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Este navegador não oferece compressão nativa para gerar o PDF.')
  }
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
  const buffer = await new Response(stream).arrayBuffer()
  return new Uint8Array(buffer)
}
