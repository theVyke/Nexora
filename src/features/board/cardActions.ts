import type {
  CanvasSnapshot,
  NodeRecord,
  Position,
  RichText,
} from '../../core/domain/canvas'
import { demoIds } from '../../infrastructure/database/dexie/demo-data'
import { getTextDescriptionState, withTextDescriptionState } from './progressiveNotes'

export const DEFAULT_DUPLICATE_OFFSET: Position = { x: 32, y: 32 }

export const SUBCANVAS_DUPLICATE_NOTICE =
  'Subcanvases não podem ser duplicados pelo quadro. Use o painel de navegação para criar um novo canvas.'

export type DuplicableNodeRecord = Exclude<NodeRecord, { type: 'subcanvas' }>
export type DeletableNodeRecord = Exclude<NodeRecord, { type: 'subcanvas' }>

export type DuplicateCardOptions = {
  offset?: Position
  now?: number
  createId?: (node: DuplicableNodeRecord) => string
}

export type DuplicateCardResult = {
  snapshot: CanvasSnapshot
  duplicatedNode: DuplicableNodeRecord
}

export type DeleteCardResult = {
  snapshot: CanvasSnapshot
  removedNode: DeletableNodeRecord
  removedEdgeCount: number
  dissolvedGroupIds: string[]
}

export function isDemoSnapshot(snapshot: CanvasSnapshot): boolean {
  return snapshot.canvas.workspaceId === demoIds.workspace
}

export function canDuplicateNode(node: NodeRecord): node is DuplicableNodeRecord {
  return (
    node.type === 'text' ||
    node.type === 'image' ||
    node.type === 'reference' ||
    node.type === 'shape'
  )
}

export function canDeleteNode(node: NodeRecord): node is DeletableNodeRecord {
  return (
    node.type === 'text' ||
    node.type === 'image' ||
    node.type === 'reference' ||
    node.type === 'shape'
  )
}

function defaultIdPrefix(node: DuplicableNodeRecord): string {
  switch (node.type) {
    case 'text':
      return 'nota'
    case 'image':
      return 'imagem'
    case 'reference':
      return 'ref'
    case 'shape':
      return 'forma'
  }
}

function generateDefaultId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function generateUniqueId(
  node: DuplicableNodeRecord,
  existingIds: Set<string>,
  createId?: (node: DuplicableNodeRecord) => string,
): string {
  const prefix = defaultIdPrefix(node)
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate =
      attempt === 0 && createId ? createId(node) : generateDefaultId(prefix)
    if (candidate.trim().length > 0 && !existingIds.has(candidate)) {
      return candidate
    }
  }
  let counter = 1
  while (existingIds.has(`${node.id}-copia-${counter}`)) {
    counter += 1
  }
  return `${node.id}-copia-${counter}`
}

function cloneRichText(doc: RichText): RichText {
  const cloned: RichText = { type: doc.type }
  if (doc.text !== undefined) {
    cloned.text = doc.text
  }
  if (doc.attrs !== undefined) {
    cloned.attrs = { ...doc.attrs }
  }
  if (doc.marks !== undefined) {
    cloned.marks = doc.marks.map((mark) =>
      mark.attrs !== undefined
        ? { type: mark.type, attrs: { ...mark.attrs } }
        : { type: mark.type },
    )
  }
  if (doc.content !== undefined) {
    cloned.content = doc.content.map(cloneRichText)
  }
  return cloned
}

function cloneNodeWithNewIdentity(
  target: DuplicableNodeRecord,
  nextId: string,
  offset: Position,
  now: number,
): DuplicableNodeRecord {
  const base = {
    id: nextId,
    canvasId: target.canvasId,
    position: {
      x: Math.round(target.position.x + offset.x),
      y: Math.round(target.position.y + offset.y),
    },
    width: target.width,
    height: target.height,
    zIndex: target.zIndex,
    ...(target.style !== undefined ? { style: { ...target.style } } : {}),
    schemaVersion: target.schemaVersion,
    createdAt: now,
    updatedAt: now,
  }

  switch (target.type) {
    case 'text': {
      const clonedText = {
        ...base,
        type: 'text' as const,
        data: {
          ...target.data,
          title: target.data.title,
          content: cloneRichText(target.data.content),
          presentation: target.data.presentation,
        },
      }
      const descriptionState = getTextDescriptionState(target)
      return descriptionState !== undefined
        ? withTextDescriptionState(clonedText, descriptionState)
        : clonedText
    }
    case 'image':
      return {
        ...base,
        type: 'image',
        data: {
          ...target.data,
          ...(target.data.caption !== undefined ? { caption: cloneRichText(target.data.caption) } : {}),
          ...(target.data.crop !== undefined ? { crop: { ...target.data.crop } } : {}),
        },
      }
    case 'reference':
      return { ...base, type: 'reference', data: { ...target.data } }
    case 'shape':
      return {
        ...base,
        type: 'shape',
        data: {
          ...target.data,
          ...(target.data.content !== undefined ? { content: cloneRichText(target.data.content) } : {}),
          ...(target.data.titleMarks !== undefined ? { titleMarks: [...target.data.titleMarks] } : {}),
        },
      }
  }
}

export function duplicateCardInSnapshot(
  snapshot: CanvasSnapshot,
  nodeId: string,
  options: DuplicateCardOptions = {},
): DuplicateCardResult | null {
  const target = snapshot.nodes.find((node) => node.id === nodeId)
  if (!target || !canDuplicateNode(target)) {
    return null
  }

  const existingIds = new Set(snapshot.nodes.map((node) => node.id))
  const nextId = generateUniqueId(target, existingIds, options.createId)
  const offset = options.offset ?? DEFAULT_DUPLICATE_OFFSET
  const now = options.now ?? Date.now()

  const duplicatedNode = cloneNodeWithNewIdentity(target, nextId, offset, now)

  return {
    duplicatedNode,
    snapshot: {
      ...snapshot,
      nodes: [...snapshot.nodes, duplicatedNode],
    },
  }
}

export function deleteCardInSnapshot(
  snapshot: CanvasSnapshot,
  nodeId: string,
): DeleteCardResult | null {
  const target = snapshot.nodes.find((node) => node.id === nodeId)
  if (!target || !canDeleteNode(target)) {
    return null
  }

  const remainingNodes = snapshot.nodes.filter((node) => node.id !== nodeId)
  const nextEdges = snapshot.edges.filter(
    (edge) => edge.source !== nodeId && edge.target !== nodeId,
  )
  const removedEdgeCount = snapshot.edges.length - nextEdges.length

  const memberCounts = new Map<string, number>()
  for (const node of remainingNodes) {
    if (node.groupId) {
      memberCounts.set(node.groupId, (memberCounts.get(node.groupId) ?? 0) + 1)
    }
  }

  const dissolvedGroupIds: string[] = []
  const dissolvedSet = new Set<string>()
  const nextGroups = snapshot.groups.filter((group) => {
    const count = memberCounts.get(group.id) ?? 0
    if (count < 2) {
      dissolvedGroupIds.push(group.id)
      dissolvedSet.add(group.id)
      return false
    }
    return true
  })

  const nextNodes =
    dissolvedSet.size === 0
      ? remainingNodes
      : remainingNodes.map((node) => {
          if (!node.groupId || !dissolvedSet.has(node.groupId)) {
            return node
          }
          const { groupId: _removedGroupId, ...rest } = node
          return rest as NodeRecord
        })

  return {
    removedNode: target,
    removedEdgeCount,
    dissolvedGroupIds,
    snapshot: {
      ...snapshot,
      nodes: nextNodes,
      edges: nextEdges,
      groups: nextGroups,
    },
  }
}

export type LayerOrderAction = 'forward' | 'backward' | 'front' | 'back'

export type NodeLayerBounds = {
  index: number
  total: number
  isTop: boolean
  isBottom: boolean
}

/**
 * Ordena os cartões de forma estável por camada (zIndex crescente) usando
 * a ordem original do array como desempate determinístico.
 */
export function sortNodesByLayer<T extends NodeRecord>(nodes: readonly T[]): T[] {
  return nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => a.node.zIndex - b.node.zIndex || a.index - b.index)
    .map((entry) => entry.node)
}

export function getNodeLayerBounds(
  nodes: readonly NodeRecord[],
  nodeId: string,
): NodeLayerBounds | null {
  const ordered = sortNodesByLayer(nodes)
  const index = ordered.findIndex((node) => node.id === nodeId)
  if (index === -1) {
    return null
  }
  return {
    index,
    total: ordered.length,
    isTop: index >= ordered.length - 1,
    isBottom: index <= 0,
  }
}

/**
 * Reordena um cartão na pilha de camadas normalizando os zIndex em 0..n-1.
 * Retorna null quando o cartão não existe ou já está no extremo solicitado.
 */
export function reorderNodeLayerInSnapshot(
  snapshot: CanvasSnapshot,
  nodeId: string,
  action: LayerOrderAction,
  now: number = Date.now(),
): CanvasSnapshot | null {
  const ordered = sortNodesByLayer(snapshot.nodes)
  const currentIndex = ordered.findIndex((node) => node.id === nodeId)
  if (currentIndex === -1 || ordered.length <= 1) {
    return null
  }

  let targetIndex = currentIndex
  switch (action) {
    case 'front':
      targetIndex = ordered.length - 1
      break
    case 'back':
      targetIndex = 0
      break
    case 'forward':
      targetIndex = Math.min(ordered.length - 1, currentIndex + 1)
      break
    case 'backward':
      targetIndex = Math.max(0, currentIndex - 1)
      break
  }

  if (targetIndex === currentIndex) {
    return null
  }

  const reordered = [...ordered]
  const [moved] = reordered.splice(currentIndex, 1)
  if (!moved) {
    return null
  }
  reordered.splice(targetIndex, 0, moved)

  const nextZById = new Map<string, number>()
  reordered.forEach((node, idx) => {
    nextZById.set(node.id, idx)
  })

  const nextNodes = snapshot.nodes.map((node) => {
    const nextZ = nextZById.get(node.id)
    if (nextZ === undefined || nextZ === node.zIndex) {
      return node
    }
    return {
      ...node,
      zIndex: nextZ,
      updatedAt: now,
    }
  })

  return {
    ...snapshot,
    nodes: nextNodes,
  }
}
