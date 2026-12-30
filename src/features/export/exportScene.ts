import { Position as FlowPosition, getBezierPath } from '@xyflow/react'
import type {
  CanvasSnapshot,
  EdgeLayer,
  EdgeRecord,
  GroupRecord,
  ImageNodeRecord,
  NodeRecord,
  RichText,
  TextNodeRecord,
} from '../../core/domain/canvas'
import type { DataRepository } from '../../core/repositories/data-repository'
import { openNexoraRepository } from '../../infrastructure/database/dexie/dexie-repository'
import {
  THEME_BACKGROUNDS,
  computeTextNodeContrast,
  groupRecordToBackdropLayer,
  nodeRecordToBackdropLayer,
  type BackdropLayer,
  type TextContrastResult,
} from '../board/contrast'
import {
  normalizeEdgeAvoidObstacles,
  normalizeEdgeLayer,
  resolveAnchorGeometry,
} from '../board/edges/anchorGeometry'
import {
  DEFAULT_EDGE_COLOR,
  getEdgeLabelFontFamily,
  getEdgeMarkerSize,
  getEdgeStrokeDasharray,
  getEdgeStrokeLinecap,
  hasEndArrow,
  hasStartArrow,
  normalizeEdgeDirection,
  normalizeEdgeLabelTypography,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
  normalizeEdgeStrokePattern,
  normalizeEdgeStrokeWidth,
  resolveEdgeRenderPath,
  type EdgeDirection,
  type EdgeStrokeFinish,
  type EdgeStrokePattern,
} from '../board/edges/edgeStyle'
import {
  resolveRenderedEdgeLabelPoint,
  sampleSvgPath,
  type EdgeLabelPosition,
} from '../board/edges/labelGeometry'
import { routeAroundObstacles } from '../board/edges/obstacleRouting'
import {
  buildOrthogonalLayoutFromPoints,
  computeOrthogonalLayout,
  type FlowPoint,
} from '../board/edges/orthogonalGeometry'


type SideHandle = 'top' | 'right' | 'bottom' | 'left'
import {
  DEFAULT_NODE_BACKGROUND,
  normalizeHexColor,
  resolveNodeStyle,
} from '../board/nodeStyle'
import {
  TITLE_ONLY_DEFAULT_HEIGHT,
  isTextDescriptionCollapsed,
  isTextTitleOnly,
} from '../board/progressiveNotes'
import { isRichTextEmpty } from '../board/richText'
import { noteFontFamily } from '../../core/domain/noteFonts'
import {
  IMAGE_DETAILS_PREVIEW_MAX_HEIGHT,
  computeGroupBounds,
  computeImageMediaHeight,
  getImageEffectiveRatio,
  getImageExtendedData,
  normalizeImageCrop,
} from '../board/types'
import type { ResolvedTheme } from '../settings/editorPreferences'
import { unionRects, type ExportRect } from './exportLayout'
import type { ExportScope } from './exportScope'

export type ExportBackgroundMode = 'canvas' | 'solid' | 'transparent'

export type ExportBackground = {
  mode: ExportBackgroundMode
  solidColor: string
}

export type ExportedGroup = {
  record: GroupRecord
  rect: ExportRect
}

export type ExportedNode = {
  record: NodeRecord
  rect: ExportRect
  mediaHeight?: number
  detailsHeight?: number
  detailsTruncated?: boolean
  contrast?: TextContrastResult
}

export type ExportedEdge = {
  record: EdgeRecord
  path: string
  renderPath: string
  polyline: FlowPoint[]
  strokeColor: string
  strokeWidth: number
  strokeOpacity: number
  strokeFinish: EdgeStrokeFinish
  layer: EdgeLayer
  strokePattern: EdgeStrokePattern
  strokeDasharray: string | undefined
  strokeLinecap: 'butt' | 'round'
  direction: EdgeDirection
  showStartArrow: boolean
  showEndArrow: boolean
  markerSize: number
  label: string
  labelFontFamily: string
  labelFontSize: number
  labelMarks: Array<'bold' | 'italic' | 'strike'>
  labelPoint: { x: number; y: number } | null
  labelBox: ExportRect | null
}

export type ExportScene = {
  theme: ResolvedTheme
  background: ExportBackground
  effectiveBackgroundColor: string
  nodes: ExportedNode[]
  groups: ExportedGroup[]
  edges: ExportedEdge[]
  contentBounds: ExportRect | null
}

export type ExportAssets = {
  images: Map<string, HTMLImageElement>
  subcanvases: Map<string, CanvasSnapshot>
  missingAssets: Array<{ nodeId: string; title: string; reason: string }>
}

const DEFAULT_IMAGE_SRC = '/cais-velho.png'

export function resolveExportBackgroundColor(
  theme: ResolvedTheme,
  background: ExportBackground,
): string {
  if (background.mode === 'solid') {
    return normalizeHexColor(background.solidColor) ?? THEME_BACKGROUNDS[theme].canvas
  }
  return THEME_BACKGROUNDS[theme].canvas
}

function sideHandleToFlowPosition(side: SideHandle): FlowPosition {
  switch (side) {
    case 'left':
      return FlowPosition.Left
    case 'right':
      return FlowPosition.Right
    case 'top':
      return FlowPosition.Top
    case 'bottom':
    default:
      return FlowPosition.Bottom
  }
}

function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : 0.25 * 25 * Math.sqrt(-distance)
}

function automaticBezierControl(
  x: number,
  y: number,
  otherX: number,
  otherY: number,
  side: FlowPosition,
): FlowPoint {
  if (side === FlowPosition.Left) return { x: x - controlOffset(x - otherX), y }
  if (side === FlowPosition.Right) return { x: x + controlOffset(otherX - x), y }
  if (side === FlowPosition.Top) return { x, y: y - controlOffset(y - otherY) }
  return { x, y: y + controlOffset(otherY - y) }
}

function cubicMidpoint(a: number, b: number, c: number, d: number): number {
  return (a + 3 * b + 3 * c + d) / 8
}

export function estimatePlainTextHeight(text: string, width: number, size: number, lineHeight = 1.4): number {
  const charsPerLine = Math.max(1, Math.floor(width / (size * 0.56)))
  return text.split('\n').reduce((height, line) =>
    height + Math.max(1, Math.ceil(line.length / charsPerLine)) * size * lineHeight, 0)
}

export function estimateRichTextHeight(doc: RichText | undefined, width: number, fontSize = 14): number {
  if (!doc || isRichTextEmpty(doc)) return 0
  const charsPerLine = Math.max(1, Math.floor(width / (fontSize * 0.54)))
  const lineHeight = Math.round(fontSize * 1.5)

  const measureNode = (node: RichText): number => {
    if (node.type === 'doc') {
      return (node.content ?? []).reduce((sum, child) => sum + measureNode(child), 0)
    }
    if (node.type === 'bulletList' || node.type === 'orderedList') {
      return (node.content ?? []).reduce((sum, child) => sum + measureNode(child), 0) + 6
    }
    if (node.type === 'listItem') {
      return (node.content ?? []).reduce((sum, child) => sum + measureNode(child), 0)
    }
    if (node.type === 'blockquote') {
      return (node.content ?? []).reduce((sum, child) => sum + measureNode(child), 0) + 8
    }
    if (node.type === 'codeBlock') {
      const text = collectText(node)
      const lines = Math.max(1, text.split('\n').length)
      return lines * Math.round(fontSize * 1.4) + 16
    }
    const text = collectText(node)
    if (!text) return Math.round(lineHeight * 0.6)
    const lines = Math.max(1, Math.ceil(text.length / charsPerLine))
    const headingBoost = node.type === 'heading' ? 6 : 0
    return lines * lineHeight + 6 + headingBoost
  }

  return measureNode(doc)
}

function collectText(node: RichText): string {
  if (typeof node.text === 'string') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (!Array.isArray(node.content)) return ''
  return node.content.map(collectText).join('')
}

function estimateNodeMetrics(
  node: NodeRecord,
  loadedNaturalRatio?: number,
): { height: number; mediaHeight?: number; detailsHeight?: number; detailsTruncated?: boolean } {
  if (node.type === 'text') {
    const titleSize = node.data.typography?.titleFontSize ?? 16
    const innerWidth = Math.max(80, node.width - 32)
    const titleLines = Math.max(1, Math.ceil(node.data.title.length / Math.max(1, Math.floor(innerWidth / (titleSize * 0.56)))))
    const titleHeight = Math.ceil(titleLines * titleSize * 1.4)
    if (isTextDescriptionCollapsed(node)) {
      return { height: Math.max(TITLE_ONLY_DEFAULT_HEIGHT, titleHeight + 24) }
    }
    if (isTextTitleOnly(node)) {
      return { height: Math.max(node.height, TITLE_ONLY_DEFAULT_HEIGHT, titleHeight + 24) }
    }
    const bodyHeight = estimateRichTextHeight(node.data.content, innerWidth, node.data.typography?.bodyFontSize ?? 14)
    const estimated = titleHeight + (bodyHeight > 0 ? bodyHeight + 28 : 16) + 24
    return { height: Math.max(node.height, estimated) }
  }

  if (node.type === 'image') {
    const effectiveRatio = getImageEffectiveRatio(node, loadedNaturalRatio)
    const mediaHeight = computeImageMediaHeight(node.width, effectiveRatio)
    if (node.data.detailsVisible === false) {
      return { height: mediaHeight, mediaHeight, detailsHeight: 0, detailsTruncated: false }
    }
    const imageData = getImageExtendedData(node)
    const innerWidth = Math.max(80, node.width - 28)
    const titleSize = imageData.typography?.titleFontSize ?? 16
    const bodySize = imageData.typography?.bodyFontSize ?? 14
    let textH = estimatePlainTextHeight(imageData.title, innerWidth, titleSize) + 6
    if (imageData.caption && !isRichTextEmpty(imageData.caption)) {
      textH += estimateRichTextHeight(imageData.caption, innerWidth, bodySize)
    } else if (imageData.description.trim()) {
      textH += estimatePlainTextHeight(imageData.description, innerWidth, bodySize, 1.5) + 4
    }
    const rawDetailsHeight = textH + 24
    const isExpanded = Boolean(imageData.textExpanded)
    const detailsTruncated = !isExpanded && rawDetailsHeight > IMAGE_DETAILS_PREVIEW_MAX_HEIGHT + 1
    const visibleDetailsHeight = detailsTruncated ? IMAGE_DETAILS_PREVIEW_MAX_HEIGHT : rawDetailsHeight
    return {
      height: mediaHeight + visibleDetailsHeight,
      mediaHeight,
      detailsHeight: visibleDetailsHeight,
      detailsTruncated,
    }
  }

  return { height: node.height }
}

function chooseFallbackSides(source: { rect: { x: number; y: number; width: number; height: number } }, target: { rect: { x: number; y: number; width: number; height: number } }): {
  sourceSide: SideHandle
  targetSide: SideHandle
} {
  const sx = source.rect.x + source.rect.width / 2
  const sy = source.rect.y + source.rect.height / 2
  const tx = target.rect.x + target.rect.width / 2
  const ty = target.rect.y + target.rect.height / 2
  const dx = tx - sx
  const dy = ty - sy
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceSide: 'right', targetSide: 'left' }
      : { sourceSide: 'left', targetSide: 'right' }
  }
  return dy >= 0
    ? { sourceSide: 'bottom', targetSide: 'top' }
    : { sourceSide: 'top', targetSide: 'bottom' }
}

function estimateLabelBox(label: string, point: { x: number; y: number }, fontSize = 12): ExportRect {
  const width = Math.max(36, Math.min(360, Math.round(label.length * fontSize * 0.6 + 20)))
  const height = Math.max(24, Math.round(fontSize * 1.8 + 4))
  return {
    x: point.x - width / 2,
    y: point.y - height / 2,
    width,
    height,
  }
}

export function buildExportScene(params: {
  scope: ExportScope
  theme: ResolvedTheme
  background: ExportBackground
  naturalRatios?: Map<string, number>
}): ExportScene {
  const { scope, theme, background, naturalRatios } = params
  const effectiveBackgroundColor = resolveExportBackgroundColor(theme, background)
  const canvasColorOverride = background.mode === 'solid' ? effectiveBackgroundColor : null

  const heightsMap: Record<string, number> = {}
  const exportedNodes: ExportedNode[] = scope.nodes.map((record) => {
    const metrics = estimateNodeMetrics(record, naturalRatios?.get(record.id))
    heightsMap[record.id] = metrics.height
    return {
      record,
      rect: {
        x: record.position.x,
        y: record.position.y,
        width: record.width,
        height: metrics.height,
      },
      ...(metrics.mediaHeight !== undefined ? { mediaHeight: metrics.mediaHeight } : {}),
      ...(metrics.detailsHeight !== undefined ? { detailsHeight: metrics.detailsHeight } : {}),
      ...(metrics.detailsTruncated !== undefined ? { detailsTruncated: metrics.detailsTruncated } : {}),
    }
  })

  const exportedGroups: ExportedGroup[] = []
  for (const group of scope.groups) {
    const bounds = computeGroupBounds(group, scope.nodes, heightsMap)
    if (bounds) {
      exportedGroups.push({ record: group, rect: bounds })
    }
  }

  // Camadas para recalcular o contraste automático no fundo final (M28).
  const backdropLayers: BackdropLayer[] = []
  exportedGroups.forEach((group, idx) => {
    backdropLayers.push(groupRecordToBackdropLayer(group.record, group.rect, idx, theme))
  })
  exportedNodes.forEach((item, idx) => {
    const orderIndex = exportedGroups.length + idx
    backdropLayers.push(
      nodeRecordToBackdropLayer(
        item.record,
        orderIndex,
        theme,
        item.rect.width,
        item.rect.height,
        item.record.zIndex + 5,
      ),
    )
  })

  exportedNodes.forEach((item, idx) => {
    if (item.record.type === 'text') {
      const orderIndex = exportedGroups.length + idx
      item.contrast = computeTextNodeContrast({
        node: item.record as TextNodeRecord,
        rect: item.rect,
        zIndex: item.record.zIndex + 5,
        orderIndex,
        layers: backdropLayers,
        theme,
        canvasColor: canvasColorOverride,
      })
    }
  })

  const nodeById = new Map(exportedNodes.map((n) => [n.record.id, n]))
  const groupById = new Map(exportedGroups.map((g) => [g.record.id, g]))
  const allObstacles = exportedNodes.map((n) => ({
    id: n.record.id,
    x: n.rect.x,
    y: n.rect.y,
    width: n.rect.width,
    height: n.rect.height,
  }))

  const resolveExportEndpoint = (endpointId: string) => {
    const node = nodeById.get(endpointId)
    if (node) {
      return {
        id: node.record.id,
        rect: node.rect,
        kind: node.record.type === 'shape' ? node.record.data.kind : ('rectangle' as const),
      }
    }
    const group = groupById.get(endpointId)
    if (group) {
      return {
        id: group.record.id,
        rect: group.rect,
        kind: 'rectangle' as const,
      }
    }
    return null
  }

  const exportedEdges: ExportedEdge[] = []
  for (const edge of scope.edges) {
    const sourceNode = resolveExportEndpoint(edge.source)
    const targetNode = resolveExportEndpoint(edge.target)
    if (!sourceNode || !targetNode) continue

    const fallback = chooseFallbackSides(sourceNode, targetNode)
    const srcKind = sourceNode.kind
    const tgtKind = targetNode.kind
    const src = resolveAnchorGeometry({
      kind: srcKind,
      rect: sourceNode.rect,
      handleId: edge.sourceHandle,
      anchor: edge.sourceAnchor,
      fallbackSide: fallback.sourceSide,
      otherRect: targetNode.rect,
      isSource: true,
    })
    const tgt = resolveAnchorGeometry({
      kind: tgtKind,
      rect: targetNode.rect,
      handleId: edge.targetHandle,
      anchor: edge.targetAnchor,
      fallbackSide: fallback.targetSide,
      otherRect: sourceNode.rect,
      isSource: false,
    })
    const sourcePos = sideHandleToFlowPosition(src.side)
    const targetPos = sideHandleToFlowPosition(tgt.side)
    const avoidObstacles = normalizeEdgeAvoidObstacles(edge.avoidObstacles)
    const layer = normalizeEdgeLayer(edge.layer)

    let edgePath = ''
    let defaultLabelX = (src.point.x + tgt.point.x) / 2
    let defaultLabelY = (src.point.y + tgt.point.y) / 2

    if (edge.path === 'straight') {
      edgePath = `M ${src.point.x},${src.point.y} L ${tgt.point.x},${tgt.point.y}`
    } else if (edge.path === 'bezier') {
      const controls = edge.bezierControls
      const hasCustom = Boolean(controls?.source || controls?.target)
      if (hasCustom) {
        const autoSrc = automaticBezierControl(src.point.x, src.point.y, tgt.point.x, tgt.point.y, sourcePos)
        const autoTgt = automaticBezierControl(tgt.point.x, tgt.point.y, src.point.x, src.point.y, targetPos)
        const sc = controls?.source
          ? { x: src.point.x + controls.source.x, y: src.point.y + controls.source.y }
          : autoSrc
        const tc = controls?.target
          ? { x: tgt.point.x + controls.target.x, y: tgt.point.y + controls.target.y }
          : autoTgt
        edgePath = `M${src.point.x},${src.point.y} C${sc.x},${sc.y} ${tc.x},${tc.y} ${tgt.point.x},${tgt.point.y}`
        defaultLabelX = cubicMidpoint(src.point.x, sc.x, tc.x, tgt.point.x)
        defaultLabelY = cubicMidpoint(src.point.y, sc.y, tc.y, tgt.point.y)
      } else {
        const [p, lx, ly] = getBezierPath({
          sourceX: src.point.x,
          sourceY: src.point.y,
          sourcePosition: sourcePos,
          targetX: tgt.point.x,
          targetY: tgt.point.y,
          targetPosition: targetPos,
        })
        edgePath = p
        defaultLabelX = lx
        defaultLabelY = ly
      }
    } else {
      const rounded = edge.path === 'rounded'
      if (edge.manualRoute) {
        const layout = computeOrthogonalLayout({
          sourceX: src.point.x,
          sourceY: src.point.y,
          targetX: tgt.point.x,
          targetY: tgt.point.y,
          sourcePosition: sourcePos,
          targetPosition: targetPos,
          route: edge.manualRoute,
          rounded,
        })
        edgePath = layout.path
        defaultLabelX = layout.labelX
        defaultLabelY = layout.labelY
      } else {
        const obstacles = avoidObstacles
          ? allObstacles.filter((o) => o.id !== edge.source && o.id !== edge.target)
          : []
        const orthParams = {
          sourceX: src.point.x,
          sourceY: src.point.y,
          targetX: tgt.point.x,
          targetY: tgt.point.y,
          sourcePosition: sourcePos,
          targetPosition: targetPos,
          rounded,
        }
        const routed = obstacles.length > 0 ? routeAroundObstacles(orthParams, obstacles) : null
        if (routed && routed.points.length >= 2) {
          const layout = buildOrthogonalLayoutFromPoints(routed.points, orthParams)
          edgePath = layout.path
          defaultLabelX = layout.labelX
          defaultLabelY = layout.labelY
        } else {
          const layout = computeOrthogonalLayout(orthParams)
          edgePath = layout.path
          defaultLabelX = layout.labelX
          defaultLabelY = layout.labelY
        }
      }
    }

    const direction = normalizeEdgeDirection(edge.direction)
    const strokeWidth = normalizeEdgeStrokeWidth(edge.strokeWidth)
    const strokeOpacity = normalizeEdgeStrokeOpacity(edge.strokeOpacity)
    const strokeFinish = normalizeEdgeStrokeFinish(edge.strokeFinish)
    const strokePattern = normalizeEdgeStrokePattern(edge.strokePattern)
    const strokeDasharray = getEdgeStrokeDasharray(strokePattern, strokeWidth)
    const strokeLinecap = getEdgeStrokeLinecap(strokePattern)
    const markerSize = getEdgeMarkerSize(strokeWidth)
    const strokeColor = normalizeHexColor(edge.color) ?? DEFAULT_EDGE_COLOR
    const polyline = sampleSvgPath(edgePath, 32)
    const renderPath = resolveEdgeRenderPath(edge.id, edgePath, polyline, strokeFinish, strokeWidth)
    const normalizedLabelTypography = normalizeEdgeLabelTypography(edge.labelTypography)
    const labelFontFamily = getEdgeLabelFontFamily(edge.labelTypography)
    const label = edge.label.trim()
    let labelPoint: { x: number; y: number } | null = null
    let labelBox: ExportRect | null = null

    if (label.length > 0) {
      const resolved = resolveRenderedEdgeLabelPoint({
        points: polyline,
        defaultX: defaultLabelX,
        defaultY: defaultLabelY,
        position: edge.labelPosition as EdgeLabelPosition | undefined,
      })
      labelPoint = { x: resolved.x, y: resolved.y }
      labelBox = estimateLabelBox(label, labelPoint, normalizedLabelTypography.fontSize)
    }

    exportedEdges.push({
      record: edge,
      path: edgePath,
      renderPath,
      polyline,
      strokeColor,
      strokeWidth,
      strokeOpacity,
      strokeFinish,
      layer,
      strokePattern,
      strokeDasharray,
      strokeLinecap,
      direction,
      showStartArrow: hasStartArrow(direction),
      showEndArrow: hasEndArrow(direction),
      markerSize,
      label,
      labelFontFamily,
      labelFontSize: normalizedLabelTypography.fontSize,
      labelMarks: normalizedLabelTypography.marks,
      labelPoint,
      labelBox,
    })
  }

  // União de todos os limites visíveis: grupos, nós, trajetos de arestas (+ espessura/setas) e rótulos.
  const rects: ExportRect[] = []
  for (const group of exportedGroups) {
    // O título do grupo pode ficar ligeiramente acima da moldura
    rects.push({
      x: group.rect.x,
      y: group.rect.y - 12,
      width: group.rect.width,
      height: group.rect.height + 12,
    })
  }
  for (const node of exportedNodes) {
    rects.push(node.rect)
  }
  for (const edge of exportedEdges) {
    const pad = Math.max(edge.strokeWidth / 2, edge.direction !== 'none' ? edge.markerSize * 0.6 : 0) + 2
    for (const pt of edge.polyline) {
      rects.push({ x: pt.x - pad, y: pt.y - pad, width: pad * 2, height: pad * 2 })
    }
    if (edge.labelBox) {
      rects.push(edge.labelBox)
    }
  }

  return {
    theme,
    background,
    effectiveBackgroundColor,
    nodes: exportedNodes,
    groups: exportedGroups,
    edges: exportedEdges,
    contentBounds: unionRects(rects),
  }
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = async () => {
      try {
        if (typeof img.decode === 'function') {
          await img.decode()
        }
      } catch {
        // decode pode falhar em alguns SVGs mesmo após onload
      }
      resolve(img)
    }
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${src}`))
    img.src = src
  })
}

export async function loadExportAssets(
  scope: ExportScope,
  repository: DataRepository | null,
): Promise<{ assets: ExportAssets; naturalRatios: Map<string, number>; dispose: () => void }> {
  const images = new Map<string, HTMLImageElement>()
  const subcanvases = new Map<string, CanvasSnapshot>()
  const missingAssets: ExportAssets['missingAssets'] = []
  const naturalRatios = new Map<string, number>()
  const objectUrls: string[] = []

  let ownedRepository: DataRepository | null = null
  const repo = repository ?? (ownedRepository = await openNexoraRepository())

  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      const families = new Set([
        ...scope.nodes.flatMap(({ data }) =>
          data.typography
            ? [noteFontFamily(data.typography.titleFontId), noteFontFamily(data.typography.bodyFontId)]
            : [],
        ),
        ...scope.edges.flatMap((edge) =>
          edge.labelTypography?.fontId ? [noteFontFamily(edge.labelTypography.fontId)] : [],
        ),
      ])
      await Promise.all([...families].flatMap((family) =>
        ['400', '700', 'italic 400', 'italic 700'].map((style) => document.fonts.load(`${style} 14px ${family}`).catch(() => [])),
      ))
      await document.fonts.ready
    }

    const imageNodes = scope.nodes.filter((n): n is ImageNodeRecord => n.type === 'image')
    for (const node of imageNodes) {
      const assetId = node.data.assetId?.trim()
      const fallbackSrc = node.data.src?.trim()
      try {
        let srcToLoad: string | undefined
        if (assetId) {
          const blob = await repo.getImage?.(assetId)
          if (!blob) {
            missingAssets.push({
              nodeId: node.id,
              title: node.data.title,
              reason: `Arquivo de imagem "${node.data.title}" (${assetId}) não encontrado no armazenamento local.`,
            })
            continue
          }
          const url = URL.createObjectURL(blob)
          objectUrls.push(url)
          srcToLoad = url
        } else {
          srcToLoad = fallbackSrc && fallbackSrc.length > 0 ? fallbackSrc : DEFAULT_IMAGE_SRC
        }

        const img = await loadHtmlImage(srcToLoad)
        images.set(node.id, img)
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          naturalRatios.set(node.id, img.naturalWidth / img.naturalHeight)
        }
      } catch {
        missingAssets.push({
          nodeId: node.id,
          title: node.data.title,
          reason: `Não foi possível decodificar a imagem "${node.data.title}".`,
        })
      }
    }

    const subcanvasNodes = scope.nodes.filter((n) => n.type === 'subcanvas')
    for (const node of subcanvasNodes) {
      if (node.type !== 'subcanvas') continue
      try {
        const snap = await repo.getCanvas(node.data.targetCanvasId)
        if (snap) {
          subcanvases.set(node.data.targetCanvasId, snap)
        }
      } catch {
        // Subcanvas sem prévia disponível cai no estado de placeholder limpo
      }
    }
  } finally {
    if (ownedRepository) {
      ownedRepository.close()
    }
  }

  const dispose = () => {
    for (const url of objectUrls) {
      URL.revokeObjectURL(url)
    }
  }

  return {
    assets: { images, subcanvases, missingAssets },
    naturalRatios,
    dispose,
  }
}

export function getExportNodeDefaultSurface(theme: ResolvedTheme): string {
  return THEME_BACKGROUNDS[theme].surface || DEFAULT_NODE_BACKGROUND
}

export function getExportNodeColors(node: NodeRecord, theme: ResolvedTheme) {
  const resolved = resolveNodeStyle(node)
  const isLight = theme === 'light'
  const hasCustomBg = node.style?.backgroundColor !== undefined
  const hasCustomBorder = node.style?.borderColor !== undefined

  const backgroundColor = hasCustomBg
    ? resolved.backgroundColor
    : isLight
      ? '#FFFFFF'
      : resolved.backgroundColor
  const borderColor = hasCustomBorder
    ? resolved.borderColor
    : isLight
      ? '#D2CFC6'
      : resolved.borderColor

  return {
    ...resolved,
    backgroundColor,
    borderColor,
  }
}

export { normalizeImageCrop }
