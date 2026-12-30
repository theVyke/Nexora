import type { Edge, Node } from '@xyflow/react'
import type {
  CanvasSnapshot,
  EdgeAnchor,
  EdgeRecord,
  GroupRecord,
  NodeRecord,
  NodeStyleDefaultsMap,
  NodeStylePreset,
  NodeTypeKey,
  Position,
  ReferenceCard,
  RichText,
  TextAlignment,
  TitleMark,
  Viewport,
} from '../../core/domain/canvas'
import type {
  LinkTargetOption,
  ProjectLinkTargetIndex,
  ResolvedCardLink,
  ResolvedReferenceTarget,
} from '../../core/domain/cardLinks'
import type { LinkTargetKind } from '../../core/domain/canvas'
import type { ResolvedMentionTarget } from './richText'
import type { JSONContent } from '@tiptap/react'
import type { TextDescriptionState } from './progressiveNotes'
import type { LayerOrderAction, NodeLayerBounds } from './cardActions'
import type { ResizeHandle } from './resize'

export type LocateRequest = {
  kind: 'node' | 'group'
  id: string
  seq: number
  revealDescription?: boolean
  query?: string
  viewport?: Viewport
}

export type BoardProps = {
  snapshot: CanvasSnapshot
  initialSelection: string | null
  locateRequest?: LocateRequest
  onBackup?: () => Promise<void>
  onCommit: (next: CanvasSnapshot) => void
  onViewport: (v: Viewport) => void
  onNavigate: (id: string, nodeId: string) => void
  onNavigateCardLink?: (
    sourceNodeId: string,
    targetCanvasId: string,
    targetId: string,
    targetKind?: LinkTargetKind,
  ) => void
  onInsert: (kind: 'subcanvas' | 'reference', point: Position) => void
  onSelect: (id: string | null) => void
  subcanvasNames: Record<string, string>
  onDeleteSubcanvas: (canvasId: string) => Promise<void>
  projectDefaultStyles?: NodeStyleDefaultsMap | undefined
  onSaveProjectDefaultStyle?: (
    nodeType: NodeTypeKey,
    preset: NodeStylePreset | null,
  ) => Promise<void> | void
  linkTargetIndex?: ProjectLinkTargetIndex | undefined
}

export type BoardEdgeStyle = {
  label: string
  description?: string
  path: 'rounded' | 'orthogonal' | 'straight' | 'bezier'
  color: string
  direction: EdgeRecord['direction']
  strokeWidth?: number
  strokePattern?: 'solid' | 'dashed' | 'dotted'
}

export type ConnectState = {
  sourceNodeId: string
  sourceHandle: string
  pointerFlow?: Position
  keyboardTargetId?: string
}

export type ImageCrop = {
  x: number
  y: number
  width: number
  height: number
}

export type ImageNodeExtendedData = Extract<NodeRecord, { type: 'image' }>['data'] & {
  caption?: RichText | undefined
  textExpanded?: boolean | undefined
  crop?: ImageCrop | undefined
}

export type ImageNodeUpdate = {
  title?: string
  description?: string
  caption?: RichText | undefined
  detailsVisible?: boolean
  textExpanded?: boolean
  crop?: ImageCrop | undefined
  detailsHeight?: number
  naturalRatio?: number
}

export const IMAGE_DETAILS_PREVIEW_MAX_HEIGHT = 144
export const IMAGE_MIN_MEDIA_HEIGHT = 56
const IMAGE_MIN_CROP_SIZE = 0.01
const IMAGE_FULL_CROP_EPSILON = 0.0005

export function getImageExtendedData(
  node: Extract<NodeRecord, { type: 'image' }>,
): ImageNodeExtendedData {
  return node.data as ImageNodeExtendedData
}

function clampUnit(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundCropUnit(value: number): number {
  return Math.round(value * 10000) / 10000
}

export function normalizeImageCrop(crop: ImageCrop | undefined): ImageCrop | undefined {
  if (
    !crop ||
    !Number.isFinite(crop.x) ||
    !Number.isFinite(crop.y) ||
    !Number.isFinite(crop.width) ||
    !Number.isFinite(crop.height)
  ) {
    return undefined
  }
  const x = roundCropUnit(clampUnit(crop.x, 0, 1 - IMAGE_MIN_CROP_SIZE))
  const y = roundCropUnit(clampUnit(crop.y, 0, 1 - IMAGE_MIN_CROP_SIZE))
  const width = roundCropUnit(clampUnit(crop.width, IMAGE_MIN_CROP_SIZE, 1 - x))
  const height = roundCropUnit(clampUnit(crop.height, IMAGE_MIN_CROP_SIZE, 1 - y))
  if (
    x <= IMAGE_FULL_CROP_EPSILON &&
    y <= IMAGE_FULL_CROP_EPSILON &&
    width >= 1 - IMAGE_FULL_CROP_EPSILON &&
    height >= 1 - IMAGE_FULL_CROP_EPSILON
  ) {
    return undefined
  }
  return { x, y, width, height }
}

export function areImageCropsEqual(
  a: ImageCrop | undefined,
  b: ImageCrop | undefined,
): boolean {
  const normA = normalizeImageCrop(a)
  const normB = normalizeImageCrop(b)
  if (normA === normB) {
    return true
  }
  if (!normA || !normB) {
    return false
  }
  return (
    normA.x === normB.x &&
    normA.y === normB.y &&
    normA.width === normB.width &&
    normA.height === normB.height
  )
}

export function getImageNaturalRatio(
  node: Extract<NodeRecord, { type: 'image' }>,
  fallbackNaturalRatio?: number,
): number {
  const { pixelWidth, pixelHeight, detailsVisible } = node.data
  if (
    typeof pixelWidth === 'number' &&
    pixelWidth > 0 &&
    typeof pixelHeight === 'number' &&
    pixelHeight > 0
  ) {
    return pixelWidth / pixelHeight
  }
  if (
    typeof fallbackNaturalRatio === 'number' &&
    Number.isFinite(fallbackNaturalRatio) &&
    fallbackNaturalRatio > 0
  ) {
    return fallbackNaturalRatio
  }
  if (detailsVisible === false && node.height > 0 && node.width > 0) {
    return node.width / node.height
  }
  return 16 / 9
}

export function getImageEffectiveRatio(
  node: Extract<NodeRecord, { type: 'image' }>,
  fallbackNaturalRatio?: number,
): number {
  const naturalRatio = getImageNaturalRatio(node, fallbackNaturalRatio)
  const crop = normalizeImageCrop(getImageExtendedData(node).crop)
  const raw = crop ? naturalRatio * (crop.width / crop.height) : naturalRatio
  if (!Number.isFinite(raw) || raw <= 0) {
    return 16 / 9
  }
  return Math.max(0.1, Math.min(20, raw))
}

export function computeImageMediaHeight(width: number, effectiveRatio: number): number {
  const safeRatio =
    Number.isFinite(effectiveRatio) && effectiveRatio > 0 ? effectiveRatio : 16 / 9
  return Math.max(IMAGE_MIN_MEDIA_HEIGHT, Math.round(width / safeRatio))
}

export type NodeInteractionCallbacks = {
  isConnecting: boolean
  connectSourceId: string | null
  connectKeyboardTargetId: string | null
  editingNodeId: string | null
  editingInitialFocus?: 'title' | 'body'
  editingDescriptionState?: TextDescriptionState
  revealedSearchMatch?: { nodeId: string; query: string } | null
  singleSelectedNodeId: string | null
  resizingNodeId: string | null
  resizingHandle: ResizeHandle | null
  propertiesOpenNodeId: string | null
  hasCopiedStyle?: boolean
  copiedStyleType?: NodeRecord['type'] | null
  styleBrushActive?: boolean
  borderPreviewNodeId?: string | null
  borderPreviewColor?: string | null
  onStartEdit: (nodeId: string) => void
  onCopyNodeStyle?: (nodeId: string) => void
  onPasteNodeStyle?: (nodeId: string) => void
  onToggleStyleBrush?: (nodeId: string) => void
  onReorderNodeLayer?: (nodeId: string, action: LayerOrderAction) => void
  getNodeLayerBounds?: (nodeId: string) => NodeLayerBounds | null
  onAddDescription?: (nodeId: string) => void
  onToggleDescriptionCollapsed?: (nodeId: string) => void
  onConfirmEdit: (nodeId: string, title: string, content: JSONContent, titleAlignment?: TextAlignment, titleMarks?: TitleMark[], typography?: import('../../core/domain/noteFonts').CardTypography) => void
  onCancelEdit: (nodeId: string) => void
  onTogglePresentation: (nodeId: string) => void
  onToggleProperties: (nodeId: string) => void
  onCloseProperties: () => void
  onUpdateImage: (nodeId: string, changes: ImageNodeUpdate) => void
  onNavigateTarget: (targetCanvasId: string, nodeId: string) => void
  onNavigateCardLink?: (
    sourceNodeId: string,
    targetCanvasId: string,
    targetId: string,
    targetKind?: LinkTargetKind,
  ) => void
  resolveNodeLinks?: (node: NodeRecord) => ResolvedCardLink[]
  resolveReferenceTarget?: (node: ReferenceCard) => ResolvedReferenceTarget
  getMentionTargetOptions?: (excludeNodeId: string) => LinkTargetOption[]
  resolveMentionTarget?: (
    targetKind: LinkTargetKind,
    targetId: string,
    targetCanvasId: string,
    fallbackLabel?: string,
  ) => ResolvedMentionTarget
  onToggleTaskItem?: (nodeId: string, taskIndex: number, nextChecked: boolean) => void
  onRequestRemoveReference: (nodeId: string) => void
  onDuplicateNode: (nodeId: string) => void
  onDeleteNode: (nodeId: string) => void
  onStartConnectFromNode: (nodeId: string) => void
  onHandleConnectClick: (nodeId: string, handleId: string) => void
  onStartResize: (
    nodeId: string,
    handle: ResizeHandle,
    event: React.PointerEvent<HTMLElement>,
  ) => void
  onApplyNumericResize: (
    nodeId: string,
    width: number,
    height: number,
    changedAxis?: 'width' | 'height',
  ) => void
  onNotify: (message: string) => void
}

export type TextNodeData = {
  record: Extract<NodeRecord, { type: 'text' }>
  callbacks: NodeInteractionCallbacks
  isDraft?: boolean
}

export type ImageNodeData = {
  record: Extract<NodeRecord, { type: 'image' }>
  callbacks: NodeInteractionCallbacks
}

export type ShapeNodeData = {
  record: Extract<NodeRecord, { type: 'shape' }>
  callbacks: NodeInteractionCallbacks
}

export type SubcanvasNodeData = {
  record: Extract<NodeRecord, { type: 'subcanvas' }>
  callbacks: NodeInteractionCallbacks
}

export type ReferenceNodeData = {
  record: Extract<NodeRecord, { type: 'reference' }>
  callbacks: NodeInteractionCallbacks
}

export type GroupNodeData = {
  record: GroupRecord
  width: number
  height: number
  isSelected: boolean
  isDragging: boolean
  isResizing?: boolean
  dropPreview?: 'enter' | 'exit' | 'dissolve' | null
  callbacks?: NodeInteractionCallbacks
  onSelectGroup: (groupId: string) => void
  onStartGroupDrag: (groupId: string, event: React.PointerEvent<HTMLElement>) => void
  onStartGroupResize?: (
    groupId: string,
    handle: ResizeHandle,
    event: React.PointerEvent<HTMLElement>,
  ) => void
}

export type BoardNode =
  | Node<TextNodeData, 'text'>
  | Node<ImageNodeData, 'image'>
  | Node<ShapeNodeData, 'shape'>
  | Node<SubcanvasNodeData, 'subcanvas'>
  | Node<ReferenceNodeData, 'reference'>
  | Node<GroupNodeData, 'group'>

export type BoardEdgeData = {
  onBezierChange?: (id: string, controls: EdgeRecord['bezierControls']) => void
  obstacles?: Array<{ id: string; x: number; y: number; width: number; height: number }>
  onLabelPositionChange?: (id: string, position: EdgeRecord['labelPosition']) => void
  record: EdgeRecord
  onReconnect: (id: string, end: 'source' | 'target', nodeId: string, handle: string, anchor?: EdgeAnchor) => void
  onRoute: (id: string, route: EdgeRecord['manualRoute']) => void
}

export type BoardEdge = Edge<BoardEdgeData, 'nexora'>

export const DEFAULT_GROUP_PADDING = {
  top: 50,
  right: 26,
  bottom: 48,
  left: 26,
} as const

export const MIN_GROUP_PADDING = {
  top: 20,
  right: 8,
  bottom: 8,
  left: 8,
} as const

export function resolveGroupPadding(group: Pick<GroupRecord, 'padding'>): {
  top: number
  right: number
  bottom: number
  left: number
} {
  if (!group.padding) {
    return { ...DEFAULT_GROUP_PADDING }
  }
  return {
    top: Math.max(0, group.padding.top),
    right: Math.max(0, group.padding.right),
    bottom: Math.max(0, group.padding.bottom),
    left: Math.max(0, group.padding.left),
  }
}

export function computeGroupMemberBounds(
  groupId: string,
  nodes: NodeRecord[],
  heights: Record<string, number> = {},
  excludeNodeId?: string,
): { x: number; y: number; width: number; height: number } | null {
  const members = nodes.filter(
    (node) => node.groupId === groupId && (excludeNodeId === undefined || node.id !== excludeNodeId),
  )
  if (members.length === 0) {
    return null
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const member of members) {
    minX = Math.min(minX, member.position.x)
    minY = Math.min(minY, member.position.y)
    maxX = Math.max(maxX, member.position.x + member.width)
    maxY = Math.max(maxY, member.position.y + (heights[member.id] ?? member.height))
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  }
}

export function computeGroupBounds(
  group: GroupRecord,
  nodes: NodeRecord[],
  heights: Record<string, number> = {},
  excludeNodeId?: string,
): { x: number; y: number; width: number; height: number } | null {
  const memberBounds = computeGroupMemberBounds(group.id, nodes, heights, excludeNodeId)
  if (!memberBounds) {
    return null
  }

  const padding = resolveGroupPadding(group)

  return {
    x: memberBounds.x - padding.left,
    y: memberBounds.y - padding.top,
    width: memberBounds.width + padding.left + padding.right,
    height: memberBounds.height + padding.top + padding.bottom,
  }
}

export function richTextToJsonContent(doc: RichText): JSONContent {
  const result: JSONContent = { type: doc.type }
  if (doc.text !== undefined) {
    result.text = doc.text
  }
  if (doc.attrs !== undefined) {
    result.attrs = doc.attrs
  }
  if (doc.marks !== undefined) {
    result.marks = doc.marks.map((mark) =>
      mark.attrs !== undefined ? { type: mark.type, attrs: mark.attrs } : { type: mark.type },
    )
  }
  if (doc.content !== undefined) {
    result.content = doc.content.map(richTextToJsonContent)
  }
  return result
}

export function jsonContentToRichText(doc: JSONContent): RichText {
  const type = typeof doc.type === 'string' && doc.type.trim().length > 0 ? doc.type : 'doc'
  const result: RichText = { type }
  if (typeof doc.text === 'string') {
    result.text = doc.text
  }
  if (doc.attrs && typeof doc.attrs === 'object') {
    result.attrs = doc.attrs
  }
  if (Array.isArray(doc.marks)) {
    const marks = doc.marks
      .filter((mark): mark is { type: string; attrs?: Record<string, unknown> } => typeof mark.type === 'string')
      .map((mark) =>
        mark.attrs !== undefined ? { type: mark.type, attrs: mark.attrs } : { type: mark.type },
      )
    if (marks.length > 0) {
      result.marks = marks
    }
  }
  if (Array.isArray(doc.content)) {
    result.content = doc.content.map(jsonContentToRichText)
  }
  return result
}

export function getNodeLabel(node: NodeRecord): string {
  switch (node.type) {
    case 'text': {
      const title = node.data.title.trim()
      return title.length > 0 ? title : 'Nota sem título'
    }
    case 'shape': {
      const title = node.data.title.trim()
      if (title.length > 0) {
        return title
      }
      switch (node.data.kind) {
        case 'circle':
          return 'Círculo/elipse'
        case 'triangle':
          return 'Triângulo'
        case 'rectangle':
        default:
          return 'Retângulo'
      }
    }
    case 'image':
    case 'subcanvas':
    case 'reference':
      return node.data.title
  }
}

export function chooseHandlesBetween(
  source: NodeRecord,
  target: NodeRecord,
): { sourceHandle: string; targetHandle: string } {
  const sx = source.position.x + source.width / 2
  const sy = source.position.y + source.height / 2
  const tx = target.position.x + target.width / 2
  const ty = target.position.y + target.height / 2

  const dx = tx - sx
  const dy = ty - sy

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: 'right', targetHandle: 'left' }
      : { sourceHandle: 'left', targetHandle: 'right' }
  }

  return dy >= 0
    ? { sourceHandle: 'bottom', targetHandle: 'top' }
    : { sourceHandle: 'top', targetHandle: 'bottom' }
}

export function getHandleAnchorPosition(node: NodeRecord, handleId: string): Position {
  switch (handleId) {
    case 'top':
      return { x: node.position.x + node.width / 2, y: node.position.y }
    case 'bottom':
      return { x: node.position.x + node.width / 2, y: node.position.y + node.height }
    case 'left':
      return { x: node.position.x, y: node.position.y + node.height / 2 }
    case 'right':
    default:
      return { x: node.position.x + node.width, y: node.position.y + node.height / 2 }
  }
}

export function isGroupNodeId(id: string): boolean {
  return id.startsWith('__group__:')
}

export function toGroupFlowId(groupId: string): string {
  return `__group__:${groupId}`
}

export function fromGroupFlowId(flowId: string): string | null {
  return isGroupNodeId(flowId) ? flowId.slice('__group__:'.length) : null
}
