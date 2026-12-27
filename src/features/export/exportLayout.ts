/**
 * C7 · M27/M28/M30 — Limites, dimensões e paginação da exportação visual.
 * Funções puras, em coordenadas do canvas (1 unidade = 1 px CSS a 100%).
 */

export type ExportRect = { x: number; y: number; width: number; height: number }

export const EXPORT_SCALES = [1, 2, 3] as const
export type ExportScale = (typeof EXPORT_SCALES)[number]

export const EXPORT_MARGINS = [0, 16, 32, 64] as const
export const DEFAULT_EXPORT_MARGIN = 32

/** Metas aprovadas para PNG em 23/12/2026. */
export const PNG_WARN_PIXELS = 40_000_000
export const PNG_MAX_SIDE = 16_384
export const PNG_MAX_PIXELS = 120_000_000

export type SizeStatus = 'ok' | 'warn' | 'blocked'

export function unionRects(rects: readonly ExportRect[]): ExportRect | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const rect of rects) {
    if (
      !Number.isFinite(rect.x) ||
      !Number.isFinite(rect.y) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height)
    ) {
      continue
    }
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }
  if (!Number.isFinite(minX)) return null
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Expande os limites do conteúdo pela margem e alinha a pixels inteiros do canvas. */
export function withMargin(bounds: ExportRect, margin: number): ExportRect {
  const x = Math.floor(bounds.x - margin)
  const y = Math.floor(bounds.y - margin)
  const right = Math.ceil(bounds.x + bounds.width + margin)
  const bottom = Math.ceil(bounds.y + bounds.height + margin)
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) }
}

export type PngLayout = {
  region: ExportRect
  scale: number
  width: number
  height: number
  pixels: number
  status: SizeStatus
  /** Maior escala da lista que respeita os bloqueios (ou null se nenhuma). */
  largestAllowedScale: ExportScale | null
}

export function classifyPngSize(width: number, height: number): SizeStatus {
  const pixels = width * height
  if (width > PNG_MAX_SIDE || height > PNG_MAX_SIDE || pixels > PNG_MAX_PIXELS) return 'blocked'
  if (pixels > PNG_WARN_PIXELS) return 'warn'
  return 'ok'
}

export function computePngLayout(region: ExportRect, scale: number): PngLayout {
  const width = Math.max(1, Math.round(region.width * scale))
  const height = Math.max(1, Math.round(region.height * scale))
  let largestAllowedScale: ExportScale | null = null
  for (const candidate of EXPORT_SCALES) {
    const w = Math.round(region.width * candidate)
    const h = Math.round(region.height * candidate)
    if (classifyPngSize(w, h) !== 'blocked') largestAllowedScale = candidate
  }
  return {
    region,
    scale,
    width,
    height,
    pixels: width * height,
    status: classifyPngSize(width, height),
    largestAllowedScale,
  }
}

// ===== PDF =====

export type PaperSize = 'A4' | 'A3'
export type PaperOrientation = 'portrait' | 'landscape'
export type PdfMode = 'fit' | 'scale'

export const PAPER_SIZES_MM: Record<PaperSize, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
}

export const PDF_MARGIN_MM = 10
export const PDF_DPI = 200
export const PDF_PRINT_SCALES = [0.5, 0.75, 1, 1.5] as const
/** 1 px CSS = 1/96 pol. */
export const MM_PER_CSS_PX = 25.4 / 96
export const PT_PER_MM = 72 / 25.4
export const PDF_WARN_PAGES = 30
export const PDF_MAX_PAGES = 500
/** Abaixo disso o texto de 14 px fica com menos de ~2 mm de altura. */
export const PDF_LEGIBLE_MIN_SCALE = 0.5

export type PdfPage = {
  index: number
  row: number
  column: number
  /** Região do canvas impressa nesta página. */
  region: ExportRect
  /** Posição da região na folha, em mm a partir do canto superior esquerdo. */
  placementMm: ExportRect
  pixelWidth: number
  pixelHeight: number
}

export type PdfLayout = {
  paper: PaperSize
  orientation: PaperOrientation
  pageWidthMm: number
  pageHeightMm: number
  marginMm: number
  mode: PdfMode
  /** Escala de impressão: 1 = 100% (1 px CSS = 0,2646 mm). */
  printScale: number
  columns: number
  rows: number
  pages: PdfPage[]
  status: SizeStatus
  legible: boolean
}

export function getPageSizeMm(
  paper: PaperSize,
  orientation: PaperOrientation,
): { width: number; height: number } {
  const base = PAPER_SIZES_MM[paper]
  return orientation === 'landscape'
    ? { width: base.height, height: base.width }
    : { width: base.width, height: base.height }
}

function toPixels(mm: number): number {
  return Math.max(1, Math.round((mm / 25.4) * PDF_DPI))
}

export function computePdfLayout(params: {
  region: ExportRect
  paper: PaperSize
  orientation: PaperOrientation
  mode: PdfMode
  printScale: number
  marginMm?: number
}): PdfLayout {
  const { region, paper, orientation, mode } = params
  const marginMm = params.marginMm ?? PDF_MARGIN_MM
  const page = getPageSizeMm(paper, orientation)
  const areaW = page.width - marginMm * 2
  const areaH = page.height - marginMm * 2

  if (mode === 'fit') {
    const mmPerPx = Math.min(areaW / region.width, areaH / region.height)
    const printScale = mmPerPx / MM_PER_CSS_PX
    const w = region.width * mmPerPx
    const h = region.height * mmPerPx
    const placementMm = {
      x: marginMm + (areaW - w) / 2,
      y: marginMm + (areaH - h) / 2,
      width: w,
      height: h,
    }
    return {
      paper,
      orientation,
      pageWidthMm: page.width,
      pageHeightMm: page.height,
      marginMm,
      mode,
      printScale,
      columns: 1,
      rows: 1,
      pages: [
        {
          index: 0,
          row: 0,
          column: 0,
          region: { ...region },
          placementMm,
          pixelWidth: toPixels(w),
          pixelHeight: toPixels(h),
        },
      ],
      status: 'ok',
      legible: printScale >= PDF_LEGIBLE_MIN_SCALE,
    }
  }

  const printScale = params.printScale > 0 ? params.printScale : 1
  const mmPerPx = printScale * MM_PER_CSS_PX
  const tileW = areaW / mmPerPx
  const tileH = areaH / mmPerPx
  // Pequena tolerância evita uma página extra por arredondamento.
  const columns = Math.max(1, Math.ceil(region.width / tileW - 1e-6))
  const rows = Math.max(1, Math.ceil(region.height / tileH - 1e-6))
  const total = columns * rows
  const status: SizeStatus =
    total > PDF_MAX_PAGES ? 'blocked' : total > PDF_WARN_PAGES ? 'warn' : 'ok'

  const pages: PdfPage[] = []
  if (status !== 'blocked') {
    // Ordem de leitura por linhas: esquerda → direita, cima → baixo.
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const x = region.x + column * tileW
        const y = region.y + row * tileH
        const width = Math.min(tileW, region.x + region.width - x)
        const height = Math.min(tileH, region.y + region.height - y)
        pages.push({
          index: row * columns + column,
          row,
          column,
          region: { x, y, width, height },
          placementMm: { x: marginMm, y: marginMm, width: width * mmPerPx, height: height * mmPerPx },
          pixelWidth: toPixels(width * mmPerPx),
          pixelHeight: toPixels(height * mmPerPx),
        })
      }
    }
  }

  return {
    paper,
    orientation,
    pageWidthMm: page.width,
    pageHeightMm: page.height,
    marginMm,
    mode,
    printScale,
    columns,
    rows,
    pages,
    status,
    legible: printScale >= PDF_LEGIBLE_MIN_SCALE,
  }
}

export function formatMegapixels(pixels: number): string {
  return (pixels / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
}

export function buildExportFileName(
  canvasName: string,
  scope: 'canvas' | 'selection',
  extension: 'png' | 'pdf',
  now: Date = new Date(),
): string {
  const base =
    canvasName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 60) || 'canvas'
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  return `nexora-${base}-${scope === 'canvas' ? 'canvas' : 'selecao'}-${stamp}.${extension}`
}
