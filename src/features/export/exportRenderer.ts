import type {
  CanvasSnapshot,
  ImageNodeRecord,
  ReferenceCard,
  RichText,
  ShapeNodeRecord,
  SubcanvasCard,
  TextNodeRecord,
  TitleMark,
} from '../../core/domain/canvas'
import { hexToRgb } from '../board/contrast'
import { getTriangleVertices } from '../board/edges/shapeGeometry'
import { clampFillOpacity, hexToRgba, normalizeHexColor, resolveEffectiveBorderRadius } from '../board/nodeStyle'
import { isTextDescriptionHidden } from '../board/progressiveNotes'
import { isRichTextEmpty } from '../board/richText'
import {
  IMAGE_DETAILS_PREVIEW_MAX_HEIGHT,
  getImageExtendedData,
  normalizeImageCrop,
} from '../board/types'
import {
  PT_PER_MM,
  classifyPngSize,
  computePngLayout,
  type ExportRect,
  type PdfLayout,
} from './exportLayout'
import {
  estimatePlainTextHeight,
  estimateRichTextHeight,
  getExportNodeColors,
  type ExportAssets,
  type ExportBackground,
  type ExportScene,
  type ExportedEdge,
  type ExportedGroup,
  type ExportedNode,
} from './exportScene'
import { buildPdf, deflate, rgbaToRgb, type PdfPageInput } from './pdfWriter'
import { noteFontFamily } from '../../core/domain/noteFonts'

const FONT_SANS = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif'
const FONT_MONO = '"Cascadia Code", Consolas, "Courier New", monospace'
const LINK_COLOR = '#EF4E03'

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function drawCanvasDots(
  ctx: CanvasRenderingContext2D,
  region: ExportRect,
  dotColor: string,
): void {
  const gap = 24
  const startX = Math.floor(region.x / gap) * gap
  const startY = Math.floor(region.y / gap) * gap
  const endX = region.x + region.width
  const endY = region.y + region.height

  ctx.save()
  ctx.fillStyle = dotColor
  for (let x = startX; x <= endX; x += gap) {
    for (let y = startY; y <= endY; y += gap) {
      ctx.beginPath()
      ctx.arc(x, y, 0.9, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

type TextRun = {
  text: string
  bold?: boolean
  italic?: boolean
  strike?: boolean
  underline?: boolean
  code?: boolean
  highlight?: string | boolean
  link?: boolean
}

function extractRuns(node: RichText, inherited: Omit<TextRun, 'text'> = {}): TextRun[] {
  const marks = node.marks ?? []
  const next: Omit<TextRun, 'text'> = { ...inherited }
  for (const mark of marks) {
    if (mark.type === 'bold') next.bold = true
    else if (mark.type === 'italic') next.italic = true
    else if (mark.type === 'strike') next.strike = true
    else if (mark.type === 'underline') next.underline = true
    else if (mark.type === 'code') next.code = true
    else if (mark.type === 'link') next.link = true
    else if (mark.type === 'highlight') {
      const colorAttr = mark.attrs?.color
      next.highlight = typeof colorAttr === 'string' && colorAttr.trim() ? colorAttr : true
    }
  }

  if (typeof node.text === 'string') {
    return [{ text: node.text, ...next }]
  }
  if (node.type === 'hardBreak') {
    return [{ text: '\n', ...next }]
  }
  if (!Array.isArray(node.content)) return []
  return node.content.flatMap((child) => extractRuns(child, next))
}

function makeFont(size: number, run: Omit<TextRun, 'text'>, baseWeight = 400, baseFamily = FONT_SANS): string {
  const style = run.italic ? 'italic ' : ''
  const weight = run.bold ? 700 : baseWeight
  const family = run.code ? FONT_MONO : baseFamily
  return `${style}${weight} ${size}px ${family}`
}

function drawWrappedPlainText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  font: string,
  color: string,
  align: CanvasTextAlign = 'left',
  strike = false,
): number {
  ctx.save()
  ctx.font = font
  ctx.fillStyle = color
  ctx.textBaseline = 'top'
  ctx.textAlign = align

  let cursorY = y
  const drawLine = (line: string) => {
    ctx.fillText(line, x, cursorY)
    if (strike) {
      const width = ctx.measureText(line).width
      const start = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x
      ctx.fillRect(start, cursorY + lineHeight * 0.45, width, Math.max(1, lineHeight / 18))
    }
    cursorY += lineHeight
  }
  const paragraphs = text.split('\n')
  for (const paragraph of paragraphs) {
    let line = ''
    for (const word of paragraph.split(/(\s+)/)) {
      if (line && ctx.measureText(line + word).width > maxWidth) {
        drawLine(line.trimEnd())
        line = ''
      }
      const nextWord = line ? word : word.trimStart()
      if (ctx.measureText(nextWord).width <= maxWidth) {
        line += nextWord
        continue
      }
      for (const character of nextWord) {
        if (line && ctx.measureText(line + character).width > maxWidth) {
          drawLine(line)
          line = ''
        }
        line += character
      }
    }
    if (line.length > 0 || paragraphs.length > 1) drawLine(line.trimEnd())
  }

  ctx.restore()
  return cursorY
}

function drawCardTitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; width: number },
  style: {
    size: number; family: string; color: string; weight: number
    marks?: TitleMark[] | undefined
    align?: 'left' | 'center' | 'right' | undefined
  },
): number {
  const { size, family, color, weight, marks, align = 'left' } = style
  const x = align === 'center' ? box.x + box.width / 2 : align === 'right' ? box.x + box.width : box.x
  return drawWrappedPlainText(
    ctx, text, x, box.y, box.width, size * 1.4,
    makeFont(size, { bold: marks?.includes('bold'), italic: marks?.includes('italic') }, weight, family),
    color, align, marks?.includes('strike'),
  )
}

function drawRichRuns(
  ctx: CanvasRenderingContext2D,
  runs: TextRun[],
  startX: number,
  startY: number,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  baseColor: string,
  isLight: boolean,
  baseWeight = 400,
  baseFamily = FONT_SANS,
  align: CanvasTextAlign = 'left',
): number {
  // Tokeniza mantendo espaços para quebra de linha fiel.
  type Token = TextRun & { width: number }
  const tokens: Token[] = []

  for (const run of runs) {
    const parts = run.text.split(/(\n|\s+)/)
    for (const part of parts) {
      if (!part) continue
      ctx.font = makeFont(fontSize, run, baseWeight, baseFamily)
      const width = part === '\n' ? 0 : ctx.measureText(part).width
      tokens.push({ ...run, text: part, width })
    }
  }

  const lines: Token[][] = [[]]
  let lineWidth = 0
  for (const token of tokens) {
    const space = /^\s+$/.test(token.text)
    const width = token.width + (token.code ? 6 : 0)
    if (token.text === '\n' || (!space && lineWidth > 0 && lineWidth + width > maxWidth)) {
      lines.push([])
      lineWidth = 0
    }
    if (token.text !== '\n' && (!space || lineWidth > 0)) {
      lines[lines.length - 1]!.push(token)
      lineWidth += width
    }
  }

  ctx.save()
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'

  let cursorY = startY
  for (const line of lines) {
    while (line.length && /^\s+$/.test(line[line.length - 1]!.text)) line.pop()
    const remaining = Math.max(0, maxWidth - line.reduce((width, token) =>
      width + token.width + (token.code ? 6 : 0), 0))
    let cursorX = startX + (align === 'center' ? remaining / 2 : align === 'right' ? remaining : 0)

    for (const token of line) {
      const isSpace = /^\s+$/.test(token.text)
      ctx.font = makeFont(fontSize, token, baseWeight, baseFamily)
      const padX = token.code ? 3 : 0

      if (token.highlight && !isSpace) {
        ctx.fillStyle =
          typeof token.highlight === 'string'
            ? token.highlight
            : isLight
              ? 'rgba(239, 178, 3, 0.35)'
              : 'rgba(239, 178, 3, 0.32)'
        ctx.fillRect(cursorX - 1, cursorY, token.width + 2, fontSize + 3)
      } else if (token.code && !isSpace) {
        ctx.fillStyle = isLight ? 'rgba(25, 25, 24, 0.08)' : 'rgba(255, 255, 255, 0.1)'
        drawRoundedRectPath(ctx, cursorX - 1, cursorY, token.width + padX * 2, fontSize + 3, 3)
        ctx.fill()
      }

      const fill = token.link ? LINK_COLOR : baseColor
      ctx.fillStyle = fill
      ctx.fillText(token.text, cursorX + padX, cursorY + 1)

      if ((token.underline || token.link) && !isSpace) {
        ctx.strokeStyle = fill
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(cursorX + padX, cursorY + fontSize + 2)
        ctx.lineTo(cursorX + padX + token.width, cursorY + fontSize + 2)
        ctx.stroke()
      }

      if (token.strike && !isSpace) {
        ctx.strokeStyle = fill
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(cursorX + padX, cursorY + fontSize * 0.58)
        ctx.lineTo(cursorX + padX + token.width, cursorY + fontSize * 0.58)
        ctx.stroke()
      }

      cursorX += token.width + padX * 2
    }
    cursorY += lineHeight
  }

  ctx.restore()
  return cursorY
}

function drawRichTextDocument(
  ctx: CanvasRenderingContext2D,
  doc: RichText,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  color: string,
  isLight: boolean,
  baseFamily = FONT_SANS,
  defaultAlignment: CanvasTextAlign = 'left',
): number {
  let cursorY = y
  const baseLineHeight = Math.round(fontSize * 1.48)

  const renderBlock = (block: RichText, bx: number, bw: number): void => {
    const declared = block.attrs?.textAlign
    const align = declared === 'center' || declared === 'right' || declared === 'left' ? declared : defaultAlignment
    switch (block.type) {
      case 'doc': {
        for (const child of block.content ?? []) {
          renderBlock(child, bx, bw)
        }
        break
      }
      case 'heading': {
        const level = typeof block.attrs?.level === 'number' ? block.attrs.level : 2
        const hSize = level === 1 ? fontSize + 4 : level === 2 ? fontSize + 2 : fontSize + 1
        const runs = extractRuns(block)
        cursorY = drawRichRuns(
          ctx,
          runs,
          bx,
          cursorY,
          bw,
          hSize,
          Math.round(hSize * 1.38),
          color,
          isLight,
          400,
          baseFamily,
          align,
        )
        cursorY += 4
        break
      }
      case 'paragraph': {
        const runs = extractRuns(block)
        if (runs.length === 0) {
          cursorY += Math.round(baseLineHeight * 0.5)
        } else {
          cursorY = drawRichRuns(ctx, runs, bx, cursorY, bw, fontSize, baseLineHeight, color, isLight, 400, baseFamily, align)
          cursorY += 4
        }
        break
      }
      case 'bulletList':
      case 'orderedList': {
        const ordered = block.type === 'orderedList'
        const items = block.content ?? []
        items.forEach((item, index) => {
          const marker = ordered ? `${index + 1}.` : '•'
          const indent = ordered ? 20 : 14
          ctx.save()
          ctx.font = `500 ${fontSize}px ${baseFamily}`
          ctx.fillStyle = color
          ctx.textBaseline = 'top'
          ctx.fillText(marker, bx + 2, cursorY + 1)
          ctx.restore()
          const itemChildren = item.content ?? []
          for (const child of itemChildren) {
            renderBlock(child, bx + indent, Math.max(40, bw - indent))
          }
        })
        cursorY += 2
        break
      }
      case 'blockquote': {
        const startY = cursorY
        for (const child of block.content ?? []) {
          renderBlock(child, bx + 12, Math.max(40, bw - 12))
        }
        ctx.save()
        ctx.fillStyle = isLight ? '#C9C6BC' : '#525250'
        ctx.fillRect(bx, startY + 2, 3, Math.max(12, cursorY - startY - 6))
        ctx.restore()
        cursorY += 4
        break
      }
      case 'codeBlock': {
        const runs = extractRuns(block, { code: true })
        const startY = cursorY
        const text = runs.map((r) => r.text).join('')
        const lines = text.split('\n')
        const blockH = lines.length * Math.round(fontSize * 1.4) + 12
        ctx.save()
        ctx.fillStyle = isLight ? 'rgba(25, 25, 24, 0.06)' : 'rgba(255, 255, 255, 0.07)'
        drawRoundedRectPath(ctx, bx, startY, bw, blockH, 5)
        ctx.fill()
        ctx.restore()
        drawWrappedPlainText(
          ctx,
          text,
          bx + 8,
          startY + 6,
          bw - 16,
          Math.round(fontSize * 1.4),
          `400 ${Math.max(11, fontSize - 1)}px ${FONT_MONO}`,
          color,
        )
        cursorY = startY + blockH + 6
        break
      }
      default: {
        const runs = extractRuns(block)
        if (runs.length > 0) {
          cursorY = drawRichRuns(ctx, runs, bx, cursorY, bw, fontSize, baseLineHeight, color, isLight, 400, baseFamily, align)
          cursorY += 4
        }
      }
    }
  }

  renderBlock(doc, x, maxWidth)
  return cursorY
}

function drawGroup(ctx: CanvasRenderingContext2D, group: ExportedGroup, isLight: boolean): void {
  const { record, rect } = group
  const customColor = record.color ? normalizeHexColor(record.color) : null
  const baseColor = customColor ?? (isLight ? '#6E6D68' : '#878783')
  const fillOpacity =
    record.fillOpacity !== undefined ? clampFillOpacity(record.fillOpacity) : isLight ? 0.06 : 0.07

  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 10)
  if (fillOpacity > 0) {
    ctx.fillStyle = hexToRgba(baseColor, fillOpacity)
    ctx.fill()
  }
  ctx.strokeStyle = hexToRgba(baseColor, customColor ? 0.8 : 0.45)
  ctx.lineWidth = 1.25
  ctx.stroke()

  // Cantos característicos da moldura de grupo
  const corner = 12
  ctx.strokeStyle = baseColor
  ctx.lineWidth = 2
  ctx.beginPath()
  // TL
  ctx.moveTo(rect.x, rect.y + corner)
  ctx.lineTo(rect.x, rect.y)
  ctx.lineTo(rect.x + corner, rect.y)
  // TR
  ctx.moveTo(rect.x + rect.width - corner, rect.y)
  ctx.lineTo(rect.x + rect.width, rect.y)
  ctx.lineTo(rect.x + rect.width, rect.y + corner)
  // BL
  ctx.moveTo(rect.x, rect.y + rect.height - corner)
  ctx.lineTo(rect.x, rect.y + rect.height)
  ctx.lineTo(rect.x + corner, rect.y + rect.height)
  // BR
  ctx.moveTo(rect.x + rect.width - corner, rect.y + rect.height)
  ctx.lineTo(rect.x + rect.width, rect.y + rect.height)
  ctx.lineTo(rect.x + rect.width, rect.y + rect.height - corner)
  ctx.stroke()

  // Etiqueta do nome do grupo
  ctx.font = `600 12px ${FONT_SANS}`
  const labelText = record.name.trim()
  if (labelText) {
    const textWidth = ctx.measureText(labelText).width
    const pillW = textWidth + 16
    const pillH = 22
    const pillX = rect.x + 14
    const pillY = rect.y - 11
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 6)
    ctx.fillStyle = isLight ? '#FFFFFF' : '#292929'
    ctx.fill()
    ctx.strokeStyle = baseColor
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.fillStyle = isLight ? '#191918' : '#FFFFFF'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillText(labelText, pillX + 8, pillY + pillH / 2)
  }

  ctx.restore()
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angle: number,
  size: number,
  color: string,
): void {
  // Replica exatamente o marker SVG: viewBox 0 0 10 10, refX 8.5, refY 5, M 1 1.5 L 8.5 5 L 1 8.5 z
  const length = size * 0.75
  const halfWidth = size * 0.35
  ctx.save()
  ctx.translate(tipX, tipY)
  ctx.rotate(angle)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(-length, -halfWidth)
  ctx.lineTo(-length, halfWidth)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawEdge(ctx: CanvasRenderingContext2D, edge: ExportedEdge, isLight: boolean): void {
  if (!edge.path) return

  ctx.save()
  ctx.globalAlpha = edge.strokeOpacity
  ctx.strokeStyle = edge.strokeColor
  ctx.lineWidth = edge.strokeWidth
  ctx.lineCap = edge.strokeLinecap
  ctx.lineJoin = 'round'
  if (edge.strokeDasharray) {
    const dashes = edge.strokeDasharray
      .split(/\s+/)
      .map((n) => Number.parseFloat(n))
      .filter((n) => Number.isFinite(n) && n >= 0)
    if (dashes.length > 0) {
      ctx.setLineDash(dashes)
    }
  }

  const path2d = new Path2D(edge.renderPath || edge.path)
  ctx.stroke(path2d)
  ctx.setLineDash([])

  const pts = edge.polyline
  if (pts.length >= 2) {
    if (edge.showEndArrow) {
      const last = pts[pts.length - 1]!
      let prev = pts[pts.length - 2]!
      for (let i = pts.length - 2; i >= 0; i -= 1) {
        const candidate = pts[i]!
        if (Math.hypot(last.x - candidate.x, last.y - candidate.y) > 0.5) {
          prev = candidate
          break
        }
      }
      const angle = Math.atan2(last.y - prev.y, last.x - prev.x)
      drawArrowHead(ctx, last.x, last.y, angle, edge.markerSize, edge.strokeColor)
    }

    if (edge.showStartArrow) {
      const first = pts[0]!
      let next = pts[1]!
      for (let i = 1; i < pts.length; i += 1) {
        const candidate = pts[i]!
        if (Math.hypot(candidate.x - first.x, candidate.y - first.y) > 0.5) {
          next = candidate
          break
        }
      }
      const angle = Math.atan2(first.y - next.y, first.x - next.x)
      drawArrowHead(ctx, first.x, first.y, angle, edge.markerSize, edge.strokeColor)
    }
  }

  ctx.globalAlpha = 1

  if (edge.label && edge.labelPoint) {
    const isBold = edge.labelMarks.includes('bold')
    const isItalic = edge.labelMarks.includes('italic')
    const isStrike = edge.labelMarks.includes('strike')
    const fontSize = edge.labelFontSize || 12
    const fontWeight = isBold ? 700 : 500
    const fontStyle = isItalic ? 'italic' : 'normal'
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${edge.labelFontFamily || FONT_SANS}`
    const textW = ctx.measureText(edge.label).width
    const pillW = Math.min(360, textW + 18)
    const pillH = Math.max(24, Math.round(fontSize * 1.8 + 4))
    const px = edge.labelPoint.x - pillW / 2
    const py = edge.labelPoint.y - pillH / 2

    drawRoundedRectPath(ctx, px, py, pillW, pillH, Math.min(12, pillH / 2))
    ctx.fillStyle = isLight ? '#FFFFFF' : '#262625'
    ctx.fill()
    ctx.strokeStyle = isLight ? '#D2CFC6' : '#3A3A39'
    ctx.lineWidth = 1
    ctx.stroke()

    ctx.fillStyle = isLight ? '#191918' : '#F2F2F0'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(edge.label, edge.labelPoint.x, edge.labelPoint.y + 0.5, pillW - 12)
    if (isStrike) {
      const drawnW = Math.min(textW, pillW - 12)
      ctx.beginPath()
      ctx.strokeStyle = ctx.fillStyle
      ctx.lineWidth = Math.max(1, fontSize / 12)
      ctx.moveTo(edge.labelPoint.x - drawnW / 2, edge.labelPoint.y)
      ctx.lineTo(edge.labelPoint.x + drawnW / 2, edge.labelPoint.y)
      ctx.stroke()
    }
  }

  ctx.restore()
}

function drawTextNode(ctx: CanvasRenderingContext2D, item: ExportedNode, isLight: boolean): void {
  const record = item.record as TextNodeRecord
  const { rect, contrast } = item
  const style = getExportNodeColors(record, isLight ? 'light' : 'dark')
  const isFree = record.data.presentation === 'free'
  const isHidden = isTextDescriptionHidden(record)

  const titleColor = style.isTitleColorManual
    ? style.titleColor
    : contrast?.titleColor ?? (isLight ? '#191918' : '#FFFFFF')
  const bodyColor = style.isBodyColorManual
    ? style.bodyColor
    : contrast?.bodyColor ?? (isLight ? '#2B2B29' : '#DCDBDB')

  const radius = resolveEffectiveBorderRadius(record, 8)
  ctx.save()
  const hasCardBg = style.fillOpacity > 0
  const hasFreeBorderOverride =
    record.style?.borderColor !== undefined || record.style?.borderOpacity !== undefined
  const hasCardBorder =
    style.borderOpacity > 0 && (!isFree || hasFreeBorderOverride)

  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  if (hasCardBg) {
    ctx.fillStyle = hexToRgba(style.backgroundColor, style.fillOpacity)
    ctx.fill()
  }
  if (hasCardBorder) {
    ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
    ctx.lineWidth = 1
    ctx.stroke()
  }

  const padX = isFree ? 10 : 16
  const padY = isFree ? 8 : 13
  const innerWidth = Math.max(40, rect.width - padX * 2)
  let cursorY = rect.y + padY

  const title = record.data.title.trim()
  const titleSize = record.data.typography?.titleFontSize ?? 15
  if (title.length > 0) {
    cursorY = drawCardTitle(ctx, title, { x: rect.x + padX, y: cursorY, width: innerWidth }, {
      size: titleSize,
      family: noteFontFamily(record.data.typography?.titleFontId),
      color: titleColor,
      weight: 600,
      marks: record.data.titleMarks,
      align: record.data.titleAlignment,
    })
  }

  if (!isHidden) {
    const hasBody = !isRichTextEmpty(record.data.content)
    if (!isFree && title.length > 0 && hasBody) {
      cursorY += 6
      ctx.strokeStyle = isLight ? 'rgba(25, 25, 24, 0.1)' : 'rgba(255, 255, 255, 0.1)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(rect.x + padX, cursorY)
      ctx.lineTo(rect.x + rect.width - padX, cursorY)
      ctx.stroke()
      cursorY += 10
    } else if (title.length > 0 && hasBody) {
      cursorY += 4
    }

    if (hasBody) {
      ctx.save()
      drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
      ctx.clip()
      drawRichTextDocument(
        ctx,
        record.data.content,
        rect.x + padX,
        cursorY,
        innerWidth,
        record.data.typography?.bodyFontSize ?? 14,
        bodyColor,
        isLight,
        noteFontFamily(record.data.typography?.bodyFontId),
      )
      ctx.restore()
    }
  }

  ctx.restore()
}

function drawShapeNode(ctx: CanvasRenderingContext2D, item: ExportedNode, isLight: boolean): void {
  const record = item.record as ShapeNodeRecord
  const { rect } = item
  const style = getExportNodeColors(record, isLight ? 'light' : 'dark')
  const titleColor = style.isTitleColorManual
    ? style.titleColor
    : isLight
      ? '#191918'
      : '#FFFFFF'

  ctx.save()
  ctx.fillStyle = hexToRgba(style.backgroundColor, style.fillOpacity)
  ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
  ctx.lineWidth = 1.5
  const shapeRadius = resolveEffectiveBorderRadius(record, 8)

  if (record.data.kind === 'circle') {
    ctx.beginPath()
    ctx.ellipse(
      rect.x + rect.width / 2,
      rect.y + rect.height / 2,
      Math.max(1, rect.width / 2),
      Math.max(1, rect.height / 2),
      0,
      0,
      Math.PI * 2,
    )
    if (style.fillOpacity > 0) ctx.fill()
    if (style.borderOpacity > 0) ctx.stroke()
  } else if (record.data.kind === 'triangle') {
    const [p1, p2, p3] = getTriangleVertices(rect)
    ctx.beginPath()
    ctx.moveTo(p1.x, p1.y)
    ctx.lineTo(p2.x, p2.y)
    ctx.lineTo(p3.x, p3.y)
    ctx.closePath()
    if (style.fillOpacity > 0) ctx.fill()
    if (style.borderOpacity > 0) ctx.stroke()
  } else {
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, shapeRadius)
    if (style.fillOpacity > 0) ctx.fill()
    if (style.borderOpacity > 0) ctx.stroke()
  }

  ctx.clip()
  const { kind, contentTitle, content, typography } = record.data
  const clearance = Math.min(rect.width * 0.02, 8)
  const insetX = kind === 'triangle' ? rect.width * 0.25 + clearance
    : kind === 'circle' ? rect.width * 0.15 + clearance : Math.min(rect.width * 0.05, 12)
  const insetTop = kind === 'triangle' ? rect.height * 0.5
    : kind === 'circle' ? rect.height * 0.15 + clearance : Math.min(rect.height * 0.08, 12)
  const insetBottom = kind === 'triangle' ? Math.min(rect.height * 0.05, 10) : insetTop
  const x = rect.x + insetX
  const width = Math.max(1, rect.width - insetX * 2)
  const height = Math.max(0, rect.height - insetTop - insetBottom)
  const titleSize = typography?.titleFontSize ?? Math.min(15, Math.max(11, width * 0.075))
  const bodySize = typography?.bodyFontSize ?? Math.min(14, Math.max(10, width * 0.065))
  const title = contentTitle?.trim()
  const hasBody = content && !isRichTextEmpty(content)
  const titleHeight = title ? estimatePlainTextHeight(title, width, titleSize) : 0
  const bodyHeight = hasBody ? estimateRichTextHeight(content, width, bodySize) : 0
  const gap = title && hasBody ? 5 : 0
  const top = rect.y + insetTop
  let cursorY = top + Math.max(0, (height - titleHeight - bodyHeight - gap) / 2)
  ctx.beginPath()
  ctx.rect(x, top, width, height)
  ctx.clip()
  if (title) {
    cursorY = drawCardTitle(ctx, title, { x, y: cursorY, width }, {
      size: titleSize, color: titleColor, weight: 500,
      family: typography ? noteFontFamily(typography.titleFontId) : FONT_SANS,
      marks: record.data.titleMarks,
      align: record.data.titleAlignment ?? 'center',
    })
  }
  if (hasBody) {
    drawRichTextDocument(
      ctx, content, x, cursorY + gap, width, bodySize,
      style.bodyColor, isLight, typography ? noteFontFamily(typography.bodyFontId) : FONT_SANS, 'center',
    )
  }

  ctx.restore()
}

function drawImageNode(
  ctx: CanvasRenderingContext2D,
  item: ExportedNode,
  assets: ExportAssets,
  isLight: boolean,
): void {
  const record = item.record as ImageNodeRecord
  const { rect } = item
  const imageData = getImageExtendedData(record)
  const style = getExportNodeColors(record, isLight ? 'light' : 'dark')
  const showDetails = imageData.detailsVisible !== false
  const mediaHeight = item.mediaHeight ?? rect.height
  const crop = normalizeImageCrop(imageData.crop)
  const img = assets.images.get(record.id)

  const radius = resolveEffectiveBorderRadius(record, 8)
  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  if (style.fillOpacity > 0) {
    ctx.fillStyle = hexToRgba(style.backgroundColor, style.fillOpacity)
    ctx.fill()
  }

  // Recorte rigoroso dentro do cartão
  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  ctx.clip()

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    // M18: desenha SOMENTE a região recortada, nunca o restante da imagem original.
    const sx = crop ? crop.x * img.naturalWidth : 0
    const sy = crop ? crop.y * img.naturalHeight : 0
    const sw = crop ? crop.width * img.naturalWidth : img.naturalWidth
    const sh = crop ? crop.height * img.naturalHeight : img.naturalHeight
    ctx.drawImage(img, sx, sy, sw, sh, rect.x, rect.y, rect.width, mediaHeight)
  } else {
    ctx.fillStyle = isLight ? '#E3E0D8' : '#242423'
    ctx.fillRect(rect.x, rect.y, rect.width, mediaHeight)
  }

  if (showDetails) {
    const detailsY = rect.y + mediaHeight
    const detailsH = rect.height - mediaHeight
    const padX = 14
    const innerWidth = Math.max(40, rect.width - padX * 2)
    const titleColor = style.isTitleColorManual
      ? style.titleColor
      : isLight
        ? '#191918'
        : '#FFFFFF'
    const bodyColor = style.isBodyColorManual
      ? style.bodyColor
      : isLight
        ? '#2B2B29'
        : '#DCDBDB'

    ctx.save()
    ctx.beginPath()
    ctx.rect(rect.x, detailsY, rect.width, Math.max(0, detailsH))
    ctx.clip()

    let cursorY = detailsY + 12
    const typography = imageData.typography
    const bodySize = typography?.bodyFontSize ?? 14
    const bodyFamily = typography ? noteFontFamily(typography.bodyFontId) : FONT_SANS
    cursorY = drawCardTitle(ctx, imageData.title, { x: rect.x + padX, y: cursorY, width: innerWidth }, {
      size: typography?.titleFontSize ?? 16,
      family: typography ? noteFontFamily(typography.titleFontId) : FONT_SANS,
      color: titleColor,
      weight: 400,
      marks: imageData.titleMarks,
    })
    cursorY += 6

    if (imageData.caption && !isRichTextEmpty(imageData.caption)) {
      drawRichTextDocument(ctx, imageData.caption, rect.x + padX, cursorY, innerWidth, bodySize, bodyColor, isLight, bodyFamily)
    } else if (imageData.description.trim().length > 0) {
      drawWrappedPlainText(ctx, imageData.description, rect.x + padX, cursorY, innerWidth,
        bodySize * 1.5, `400 ${bodySize}px ${bodyFamily}`, bodyColor)
    }

    // Indicação de continuação quando a prévia está truncada a 144 px (Decisão 2 / M16)
    if (item.detailsTruncated && detailsH >= IMAGE_DETAILS_PREVIEW_MAX_HEIGHT - 2) {
      const fadeH = 28
      const grad = ctx.createLinearGradient(0, detailsY + detailsH - fadeH, 0, detailsY + detailsH)
      const bgHex = style.backgroundColor
      grad.addColorStop(0, hexToRgba(bgHex, 0))
      grad.addColorStop(1, hexToRgba(bgHex, Math.max(0.85, style.fillOpacity)))
      ctx.fillStyle = grad
      ctx.fillRect(rect.x, detailsY + detailsH - fadeH, rect.width, fadeH)
    }

    ctx.restore()
  }

  ctx.restore()

  // Borda externa do cartão
  if (style.borderOpacity > 0) {
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
    ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
    ctx.lineWidth = 1
    ctx.stroke()
  }
  ctx.restore()
}

function drawSubcanvasMiniMap(
  ctx: CanvasRenderingContext2D,
  snap: CanvasSnapshot | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  isLight: boolean,
): void {
  ctx.save()
  ctx.fillStyle = isLight ? '#ECEAE4' : '#1E1E1D'
  ctx.fillRect(x, y, w, h)

  if (!snap || snap.nodes.length === 0) {
    ctx.font = `400 11px ${FONT_SANS}`
    ctx.fillStyle = isLight ? '#5F5E59' : '#878783'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('Subcanvas vazio', x + w / 2, y + h / 2)
    ctx.restore()
    return
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of snap.nodes) {
    minX = Math.min(minX, n.position.x)
    minY = Math.min(minY, n.position.y)
    maxX = Math.max(maxX, n.position.x + n.width)
    maxY = Math.max(maxY, n.position.y + n.height)
  }
  const pad = 12
  const spanW = Math.max(1, maxX - minX)
  const spanH = Math.max(1, maxY - minY)
  const scale = Math.min((w - pad * 2) / spanW, (h - pad * 2) / spanH)
  const offsetX = x + (w - spanW * scale) / 2 - minX * scale
  const offsetY = y + (h - spanH * scale) / 2 - minY * scale

  // Mini-arestas
  const byId = new Map(snap.nodes.map((n) => [n.id, n]))
  ctx.strokeStyle = isLight ? '#8E8D87' : '#6E6D68'
  ctx.lineWidth = 1
  for (const e of snap.edges) {
    const s = byId.get(e.source)
    const t = byId.get(e.target)
    if (!s || !t) continue
    ctx.beginPath()
    ctx.moveTo(offsetX + (s.position.x + s.width / 2) * scale, offsetY + (s.position.y + s.height / 2) * scale)
    ctx.lineTo(offsetX + (t.position.x + t.width / 2) * scale, offsetY + (t.position.y + t.height / 2) * scale)
    ctx.stroke()
  }

  // Mini-nós
  for (const n of snap.nodes) {
    const nx = offsetX + n.position.x * scale
    const ny = offsetY + n.position.y * scale
    const nw = Math.max(4, n.width * scale)
    const nh = Math.max(3, n.height * scale)
    ctx.fillStyle = n.style?.backgroundColor ?? (isLight ? '#FFFFFF' : '#3A3A39')
    const miniStroke = n.style?.borderColor ?? (isLight ? '#B8B5AC' : '#585856')
    const miniStrokeOpacity = n.style?.borderOpacity ?? 1
    ctx.strokeStyle = hexToRgba(miniStroke, miniStrokeOpacity)
    ctx.lineWidth = 0.75
    if (n.type === 'shape' && n.data.kind === 'circle') {
      ctx.beginPath()
      ctx.ellipse(nx + nw / 2, ny + nh / 2, nw / 2, nh / 2, 0, 0, Math.PI * 2)
      ctx.fill()
      if (miniStrokeOpacity > 0) ctx.stroke()
    } else if (n.type === 'shape' && n.data.kind === 'triangle') {
      ctx.beginPath()
      ctx.moveTo(nx + nw / 2, ny)
      ctx.lineTo(nx, ny + nh)
      ctx.lineTo(nx + nw, ny + nh)
      ctx.closePath()
      ctx.fill()
      if (miniStrokeOpacity > 0) ctx.stroke()
    } else {
      const miniRadius =
        n.style?.borderRadius !== undefined ? resolveEffectiveBorderRadius(n, 0) * scale : 0
      drawRoundedRectPath(ctx, nx, ny, nw, nh, miniRadius)
      ctx.fill()
      if (miniStrokeOpacity > 0) ctx.stroke()
    }
  }

  ctx.restore()
}

function drawSubcanvasNode(
  ctx: CanvasRenderingContext2D,
  item: ExportedNode,
  assets: ExportAssets,
  isLight: boolean,
): void {
  const record = item.record as SubcanvasCard
  const { rect } = item
  const style = getExportNodeColors(record, isLight ? 'light' : 'dark')
  const typography = record.data.typography
  const titleSize = typography?.titleFontSize ?? 16
  const footerH = Math.max(52, titleSize * 1.4 + 34)
  const previewH = Math.max(0, rect.height - footerH)

  const radius = resolveEffectiveBorderRadius(record, 8)
  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  ctx.fillStyle = hexToRgba(style.backgroundColor, style.fillOpacity)
  ctx.fill()

  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  ctx.clip()

  drawSubcanvasMiniMap(
    ctx,
    assets.subcanvases.get(record.data.targetCanvasId),
    rect.x,
    rect.y,
    rect.width,
    previewH,
    isLight,
  )

  // Linha divisória do rodapé
  ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
  ctx.lineWidth = 1
  if (style.borderOpacity > 0) {
    ctx.beginPath()
    ctx.moveTo(rect.x, rect.y + previewH)
    ctx.lineTo(rect.x + rect.width, rect.y + previewH)
    ctx.stroke()
  }

  const titleColor = style.isTitleColorManual
    ? style.titleColor
    : isLight
      ? '#191918'
      : '#FFFFFF'
  ctx.font = `500 ${titleSize}px ${typography ? noteFontFamily(typography.titleFontId) : FONT_SANS}`
  ctx.fillStyle = titleColor
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const maxWidth = Math.max(1, rect.width - 28)
  let title = record.data.title
  if (ctx.measureText(title).width > maxWidth) {
    const characters = [...title]
    while (characters.length && ctx.measureText(`${characters.join('')}…`).width > maxWidth) characters.pop()
    title = `${characters.join('')}…`
  }
  ctx.fillText(title, rect.x + 14, rect.y + previewH + 10)

  ctx.font = `500 11px ${FONT_SANS}`
  ctx.fillStyle = isLight ? '#5F5E59' : '#9B9A95'
  ctx.fillText('Subcanvas', rect.x + 14, rect.y + previewH + 12 + titleSize * 1.4)

  ctx.restore()

  if (style.borderOpacity > 0) {
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
    ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
    ctx.lineWidth = 1
    ctx.stroke()
  }
  ctx.restore()
}

function drawReferenceNode(ctx: CanvasRenderingContext2D, item: ExportedNode, isLight: boolean): void {
  const record = item.record as ReferenceCard
  const { rect } = item
  const style = getExportNodeColors(record, isLight ? 'light' : 'dark')
  const titleColor = style.isTitleColorManual
    ? style.titleColor
    : isLight
      ? '#191918'
      : '#FFFFFF'

  const radius = resolveEffectiveBorderRadius(record, 8)
  ctx.save()
  drawRoundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius)
  if (style.fillOpacity > 0) {
    ctx.fillStyle = hexToRgba(style.backgroundColor, style.fillOpacity)
    ctx.fill()
  }
  if (style.borderOpacity > 0) {
    ctx.setLineDash([6, 4])
    ctx.strokeStyle = hexToRgba(style.borderColor, style.borderOpacity)
    ctx.lineWidth = 1.25
    ctx.stroke()
    ctx.setLineDash([])
  }

  ctx.font = `500 11px ${FONT_SANS}`
  ctx.fillStyle = isLight ? '#5F5E59' : '#9B9A95'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText('Referência', rect.x + 14, rect.y + 12)

  ctx.clip()
  const typography = record.data.typography
  const innerWidth = Math.max(1, rect.width - 28)
  const cursorY = drawCardTitle(ctx, record.data.title, { x: rect.x + 14, y: rect.y + 30, width: innerWidth }, {
    size: typography?.titleFontSize ?? 16,
    family: typography ? noteFontFamily(typography.titleFontId) : FONT_SANS,
    color: titleColor,
    weight: 500,
  })

  if (record.data.description?.trim()) {
    const bodySize = typography?.bodyFontSize ?? 13.5
    const bodyFamily = typography ? noteFontFamily(typography.bodyFontId) : FONT_SANS
    drawWrappedPlainText(ctx, record.data.description, rect.x + 14, cursorY + 4, innerWidth,
      bodySize * 1.5, `400 ${bodySize}px ${bodyFamily}`, isLight ? '#5F5E59' : '#B5B4AF')
  }

  ctx.restore()
}

export function renderSceneRegion(
  ctx: CanvasRenderingContext2D,
  scene: ExportScene,
  assets: ExportAssets,
  region: ExportRect,
  pixelWidth: number,
  pixelHeight: number,
  background: ExportBackground,
): void {
  const isLight = scene.theme === 'light'
  const scaleX = pixelWidth / region.width
  const scaleY = pixelHeight / region.height

  ctx.save()
  ctx.clearRect(0, 0, pixelWidth, pixelHeight)

  if (background.mode === 'solid') {
    ctx.fillStyle = scene.effectiveBackgroundColor
    ctx.fillRect(0, 0, pixelWidth, pixelHeight)
  } else if (background.mode === 'canvas') {
    ctx.fillStyle = scene.effectiveBackgroundColor
    ctx.fillRect(0, 0, pixelWidth, pixelHeight)
  }

  ctx.scale(scaleX, scaleY)
  ctx.translate(-region.x, -region.y)

  if (background.mode === 'canvas') {
    drawCanvasDots(ctx, region, isLight ? '#C9C6BC' : '#3A3A38')
  }

  // 1. Grupos (atrás de tudo)
  for (const group of scene.groups) {
    drawGroup(ctx, group, isLight)
  }

  // 2. Relações atrás dos cartões (padrão)
  for (const edge of scene.edges) {
    if (edge.layer !== 'above') {
      drawEdge(ctx, edge, isLight)
    }
  }

  // 3. Nós ordenados por zIndex com desempate estável
  const sortedNodes = scene.nodes
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.record.zIndex - b.item.record.zIndex || a.index - b.index)
    .map((entry) => entry.item)
  for (const item of sortedNodes) {
    switch (item.record.type) {
      case 'text':
        drawTextNode(ctx, item, isLight)
        break
      case 'shape':
        drawShapeNode(ctx, item, isLight)
        break
      case 'image':
        drawImageNode(ctx, item, assets, isLight)
        break
      case 'subcanvas':
        drawSubcanvasNode(ctx, item, assets, isLight)
        break
      case 'reference':
        drawReferenceNode(ctx, item, isLight)
        break
    }
  }

  // 4. Relações explicitamente configuradas acima dos cartões
  for (const edge of scene.edges) {
    if (edge.layer === 'above') {
      drawEdge(ctx, edge, isLight)
    }
  }

  ctx.restore()
}

export function renderPreviewToCanvas(
  canvas: HTMLCanvasElement,
  scene: ExportScene,
  assets: ExportAssets,
  region: ExportRect,
  background: ExportBackground,
  pdfLayout?: PdfLayout | null,
): void {
  const maxW = 540
  const maxH = 340
  const ratio = Math.min(maxW / region.width, maxH / region.height, 2)
  const cssW = Math.max(80, Math.round(region.width * ratio))
  const cssH = Math.max(60, Math.round(region.height * ratio))
  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1

  canvas.width = Math.max(1, Math.round(cssW * dpr))
  canvas.height = Math.max(1, Math.round(cssH * dpr))
  canvas.style.width = `${cssW}px`
  canvas.style.height = `${cssH}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  renderSceneRegion(ctx, scene, assets, region, canvas.width, canvas.height, background)

  // Sobreposição das divisões de página na prévia de PDF paginado (M27/M30)
  if (pdfLayout && pdfLayout.pages.length > 1) {
    const scaleX = canvas.width / region.width
    const scaleY = canvas.height / region.height
    ctx.save()
    ctx.scale(scaleX, scaleY)
    ctx.translate(-region.x, -region.y)

    for (const page of pdfLayout.pages) {
      ctx.strokeStyle = '#EF4E03'
      ctx.lineWidth = Math.max(1, 1.5 / scaleX)
      ctx.setLineDash([6 / scaleX, 4 / scaleX])
      ctx.strokeRect(page.region.x, page.region.y, page.region.width, page.region.height)
      ctx.setLineDash([])

      const badgeSize = Math.max(18, 22 / scaleX)
      ctx.fillStyle = 'rgba(239, 78, 3, 0.9)'
      ctx.fillRect(page.region.x + 4 / scaleX, page.region.y + 4 / scaleY, badgeSize, badgeSize)
      ctx.fillStyle = '#FFFFFF'
      ctx.font = `700 ${Math.round(12 / scaleX)}px ${FONT_SANS}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(
        String(page.index + 1),
        page.region.x + 4 / scaleX + badgeSize / 2,
        page.region.y + 4 / scaleY + badgeSize / 2,
      )
    }

    ctx.restore()
  }
}

export async function generatePngBlob(params: {
  scene: ExportScene
  assets: ExportAssets
  region: ExportRect
  scale: number
  background: ExportBackground
}): Promise<{ blob: Blob; width: number; height: number }> {
  const { scene, assets, region, scale, background } = params
  if (assets.missingAssets.length > 0) {
    const first = assets.missingAssets[0]!
    throw new Error(
      `Não foi possível exportar PNG: ${first.reason} Verifique os arquivos de imagem antes de tentar novamente.`,
    )
  }

  const layout = computePngLayout(region, scale)
  if (classifyPngSize(layout.width, layout.height) === 'blocked') {
    throw new Error(
      `Dimensão final (${layout.width} × ${layout.height} px) excede o limite seguro do navegador. Reduza a escala ou use PDF paginado.`,
    )
  }

  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error(
      'Memória insuficiente para alocar a imagem PNG nesta escala. Reduza a escala ou use PDF paginado.',
    )
  }

  try {
    renderSceneRegion(ctx, scene, assets, region, layout.width, layout.height, background)
  } catch {
    throw new Error(
      'Falha ao renderizar o PNG (memória ou recurso indisponível). Tente reduzir a escala.',
    )
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((result) => resolve(result), 'image/png')
    } catch {
      resolve(null)
    }
  })

  canvas.width = 0
  canvas.height = 0

  if (!blob || blob.size === 0) {
    throw new Error(
      'O navegador não conseguiu gerar o arquivo PNG nesta dimensão. Reduza a escala ou use PDF paginado.',
    )
  }

  return { blob, width: layout.width, height: layout.height }
}

export async function generatePdfBlob(params: {
  scene: ExportScene
  assets: ExportAssets
  pdfLayout: PdfLayout
  background: ExportBackground
  title: string
}): Promise<{ blob: Blob; pageCount: number }> {
  const { scene, assets, pdfLayout, background, title } = params
  if (assets.missingAssets.length > 0) {
    const first = assets.missingAssets[0]!
    throw new Error(
      `Não foi possível exportar PDF: ${first.reason} Verifique os arquivos de imagem antes de tentar novamente.`,
    )
  }
  if (pdfLayout.status === 'blocked' || pdfLayout.pages.length === 0) {
    throw new Error(
      'O número de páginas do PDF excede o limite suportado. Ajuste a escala, o formato de papel ou use Ajustar em uma página.',
    )
  }

  // PDF não usa transparência de página; garante fundo opaco.
  const effectivePdfBg: ExportBackground =
    background.mode === 'transparent'
      ? { mode: 'solid', solidColor: scene.effectiveBackgroundColor }
      : background

  const bgRgb = hexToRgb(scene.effectiveBackgroundColor)
  const pdfBgColor = bgRgb
    ? { r: bgRgb.r / 255, g: bgRgb.g / 255, b: bgRgb.b / 255 }
    : undefined

  const pdfPages: PdfPageInput[] = []
  const workCanvas = document.createElement('canvas')

  try {
    for (const page of pdfLayout.pages) {
      workCanvas.width = page.pixelWidth
      workCanvas.height = page.pixelHeight
      const ctx = workCanvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) {
        throw new Error(
          'Memória insuficiente para renderizar uma página do PDF. Reduza a escala ou ajuste em menos páginas.',
        )
      }

      renderSceneRegion(
        ctx,
        scene,
        assets,
        page.region,
        page.pixelWidth,
        page.pixelHeight,
        effectivePdfBg,
      )

      const imageData = ctx.getImageData(0, 0, page.pixelWidth, page.pixelHeight)
      const rgb = rgbaToRgb(imageData.data)
      const compressed = await deflate(rgb)

      pdfPages.push({
        widthPt: pdfLayout.pageWidthMm * PT_PER_MM,
        heightPt: pdfLayout.pageHeightMm * PT_PER_MM,
        placement: {
          x: page.placementMm.x * PT_PER_MM,
          y: page.placementMm.y * PT_PER_MM,
          width: page.placementMm.width * PT_PER_MM,
          height: page.placementMm.height * PT_PER_MM,
        },
        image: {
          width: page.pixelWidth,
          height: page.pixelHeight,
          filter: 'FlateDecode',
          data: compressed,
        },
        background: pdfBgColor,
      })
    }
  } finally {
    workCanvas.width = 0
    workCanvas.height = 0
  }

  const bytes = buildPdf(pdfPages, { title })
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
  return { blob, pageCount: pdfPages.length }
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
