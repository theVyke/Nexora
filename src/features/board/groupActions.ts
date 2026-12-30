import type {
  CanvasSnapshot,
  GroupPadding,
  GroupRecord,
  NodeRecord,
  Position,
} from '../../core/domain/canvas'
import { preserveCardLinksOnDeletedEdges } from '../../core/domain/cardLinks'
import { getResizeLimits, type NodeRect, type ResizeHandle } from './resize'
import {
  computeGroupBounds,
  computeGroupMemberBounds,
  MIN_GROUP_PADDING,
  resolveGroupPadding,
} from './types'

const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i

export type GroupPatch = Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity' | 'padding'>>

export type GroupDragMembershipMode = 'manual' | 'enter' | 'enter-exit'

export type GroupDragMembershipResolution =
  | {
      action: 'enter'
      nodeId: string
      targetGroupId: string
    }
  | {
      action: 'exit'
      nodeId: string
      sourceGroupId: string
      willDissolve: boolean
    }
  | {
      action: 'transfer'
      nodeId: string
      sourceGroupId: string
      targetGroupId: string
      sourceWillDissolve: boolean
    }

function generateGroupId(existingIds: Set<string>): string {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const candidate =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `grupo-${crypto.randomUUID().slice(0, 8)}`
        : `grupo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    if (!existingIds.has(candidate)) {
      return candidate
    }
  }
  let counter = 1
  while (existingIds.has(`grupo-${counter}`)) {
    counter += 1
  }
  return `grupo-${counter}`
}

function validateGroupName(name: string): string {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new Error('O nome do grupo não pode ficar vazio.')
  }
  return name.trim()
}

function validateGroupColor(color: string): string {
  if (typeof color !== 'string') {
    throw new Error('A cor da moldura do grupo deve estar no formato hexadecimal #RRGGBB.')
  }
  const trimmed = color.trim()
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    throw new Error('A cor da moldura do grupo deve estar no formato hexadecimal #RRGGBB.')
  }
  return trimmed.toUpperCase()
}

function validateFillOpacity(fillOpacity: number): number {
  if (
    typeof fillOpacity !== 'number' ||
    !Number.isFinite(fillOpacity) ||
    fillOpacity < 0 ||
    fillOpacity > 1
  ) {
    throw new Error('A opacidade do preenchimento do grupo deve estar entre 0 e 1.')
  }
  return fillOpacity
}

function withoutGroupId(node: NodeRecord, updatedAt: number): NodeRecord {
  if (node.groupId === undefined) {
    return node
  }
  const { groupId: _removedGroupId, ...rest } = node
  return {
    ...rest,
    updatedAt,
  } as NodeRecord
}

function findGroupOrThrow(snapshot: CanvasSnapshot, id: string): GroupRecord {
  const group = snapshot.groups.find((item) => item.id === id)
  if (!group) {
    throw new Error('Grupo não encontrado neste canvas.')
  }
  return group
}

export function createGroup(
  snapshot: CanvasSnapshot,
  ids: string[],
  name: string,
  color: string,
  fillOpacity: number,
): CanvasSnapshot {
  const uniqueIds = Array.from(new Set(ids))
  if (uniqueIds.length < 2) {
    throw new Error('Selecione pelo menos dois cartões para criar um grupo.')
  }

  const normalizedName = validateGroupName(name)
  const normalizedColor = validateGroupColor(color)
  const normalizedOpacity = validateFillOpacity(fillOpacity)

  const nodesById = new Map(snapshot.nodes.map((node) => [node.id, node]))
  for (const nodeId of uniqueIds) {
    const node = nodesById.get(nodeId)
    if (!node || node.canvasId !== snapshot.canvas.id) {
      throw new Error('Um ou mais cartões selecionados não existem neste canvas.')
    }
    if (node.groupId !== undefined) {
      throw new Error(
        'Cada cartão pode integrar apenas um grupo por vez. Remova os cartões já agrupados antes de criar um novo grupo.',
      )
    }
  }

  const now = Date.now()
  const existingGroupIds = new Set(snapshot.groups.map((group) => group.id))
  const groupId = generateGroupId(existingGroupIds)

  const newGroup: GroupRecord = {
    id: groupId,
    canvasId: snapshot.canvas.id,
    name: normalizedName,
    color: normalizedColor,
    fillOpacity: normalizedOpacity,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
  }

  const selectedSet = new Set(uniqueIds)
  const nextNodes = snapshot.nodes.map((node) =>
    selectedSet.has(node.id)
      ? ({
          ...node,
          groupId,
          updatedAt: now,
        } as NodeRecord)
      : node,
  )

  return {
    ...snapshot,
    nodes: nextNodes,
    groups: [...snapshot.groups, newGroup],
  }
}

function arePaddingsEqual(a: GroupPadding | undefined, b: GroupPadding | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left
}

function validateGroupPadding(padding: GroupPadding): GroupPadding {
  const fields: Array<keyof GroupPadding> = ['top', 'right', 'bottom', 'left']
  for (const field of fields) {
    const value = padding[field]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error('As margens da moldura do grupo devem ser números finitos não negativos.')
    }
  }
  return {
    top: Math.round(padding.top),
    right: Math.round(padding.right),
    bottom: Math.round(padding.bottom),
    left: Math.round(padding.left),
  }
}

export function updateGroup(
  snapshot: CanvasSnapshot,
  id: string,
  patch: GroupPatch,
): CanvasSnapshot {
  const target = findGroupOrThrow(snapshot, id)

  let nextName = target.name
  if ('name' in patch) {
    if (patch.name === undefined) {
      throw new Error('O nome do grupo não pode ficar vazio.')
    }
    nextName = validateGroupName(patch.name)
  }

  let nextColor = target.color
  if ('color' in patch) {
    nextColor = patch.color === undefined ? undefined : validateGroupColor(patch.color)
  }

  let nextFillOpacity = target.fillOpacity
  if ('fillOpacity' in patch) {
    nextFillOpacity =
      patch.fillOpacity === undefined ? undefined : validateFillOpacity(patch.fillOpacity)
  }

  let nextPadding = target.padding
  if ('padding' in patch) {
    nextPadding = patch.padding === undefined ? undefined : validateGroupPadding(patch.padding)
  }

  if (
    nextName === target.name &&
    nextColor === target.color &&
    nextFillOpacity === target.fillOpacity &&
    arePaddingsEqual(nextPadding, target.padding)
  ) {
    return snapshot
  }

  const now = Date.now()
  const updatedGroup: GroupRecord = {
    id: target.id,
    canvasId: target.canvasId,
    name: nextName,
    ...(nextColor !== undefined ? { color: nextColor } : {}),
    ...(nextFillOpacity !== undefined ? { fillOpacity: nextFillOpacity } : {}),
    ...(nextPadding !== undefined ? { padding: nextPadding } : {}),
    schemaVersion: target.schemaVersion,
    createdAt: target.createdAt,
    updatedAt: now,
  }

  return {
    ...snapshot,
    groups: snapshot.groups.map((group) => (group.id === id ? updatedGroup : group)),
  }
}

export function addMembers(
  snapshot: CanvasSnapshot,
  id: string,
  ids: string[],
): CanvasSnapshot {
  findGroupOrThrow(snapshot, id)

  const uniqueIds = Array.from(new Set(ids))
  if (uniqueIds.length === 0) {
    throw new Error('Selecione pelo menos um cartão para adicionar ao grupo.')
  }

  const nodesById = new Map(snapshot.nodes.map((node) => [node.id, node]))
  for (const nodeId of uniqueIds) {
    const node = nodesById.get(nodeId)
    if (!node || node.canvasId !== snapshot.canvas.id) {
      throw new Error('Um ou mais cartões selecionados não existem neste canvas.')
    }
    if (node.groupId !== undefined && node.groupId !== id) {
      throw new Error(
        'Cada cartão pode integrar apenas um grupo por vez. Remova o cartão do grupo atual antes de adicioná-lo a outro.',
      )
    }
  }

  const now = Date.now()
  const targetIds = new Set(uniqueIds)
  let changed = false

  const nextNodes = snapshot.nodes.map((node) => {
    if (!targetIds.has(node.id) || node.groupId === id) {
      return node
    }
    changed = true
    return {
      ...node,
      groupId: id,
      updatedAt: now,
    } as NodeRecord
  })

  if (!changed) {
    return snapshot
  }

  return {
    ...snapshot,
    nodes: nextNodes,
    groups: snapshot.groups.map((group) =>
      group.id === id ? { ...group, updatedAt: now } : group,
    ),
  }
}

export function removeMember(snapshot: CanvasSnapshot, nodeId: string): CanvasSnapshot {
  const target = snapshot.nodes.find((node) => node.id === nodeId)
  if (!target) {
    throw new Error('Cartão não encontrado neste canvas.')
  }
  if (!target.groupId) {
    throw new Error('Este cartão não pertence a nenhum grupo.')
  }

  const groupId = target.groupId
  findGroupOrThrow(snapshot, groupId)

  const remainingMemberCount = snapshot.nodes.reduce(
    (count, node) => (node.id !== nodeId && node.groupId === groupId ? count + 1 : count),
    0,
  )

  const now = Date.now()
  const shouldDissolve = remainingMemberCount < 2

  const rawNextNodes = snapshot.nodes.map((node) => {
    if (node.id === nodeId) {
      return withoutGroupId(node, now)
    }
    if (shouldDissolve && node.groupId === groupId) {
      return withoutGroupId(node, now)
    }
    return node
  })

  const deletedEdgeIds = shouldDissolve
    ? new Set(
        snapshot.edges
          .filter((edge) => edge.source === groupId || edge.target === groupId)
          .map((edge) => edge.id),
      )
    : new Set<string>()

  const nextNodes =
    deletedEdgeIds.size > 0
      ? preserveCardLinksOnDeletedEdges(rawNextNodes, deletedEdgeIds)
      : rawNextNodes

  const nextEdges =
    deletedEdgeIds.size > 0
      ? snapshot.edges.filter((edge) => !deletedEdgeIds.has(edge.id))
      : snapshot.edges

  const nextGroups = shouldDissolve
    ? snapshot.groups.filter((group) => group.id !== groupId)
    : snapshot.groups.map((group) => (group.id === groupId ? { ...group, updatedAt: now } : group))

  return {
    ...snapshot,
    nodes: nextNodes,
    edges: nextEdges,
    groups: nextGroups,
  }
}

export function ungroup(snapshot: CanvasSnapshot, id: string): CanvasSnapshot {
  findGroupOrThrow(snapshot, id)

  const now = Date.now()
  const rawNextNodes = snapshot.nodes.map((node) =>
    node.groupId === id ? withoutGroupId(node, now) : node,
  )
  const deletedEdgeIds = new Set(
    snapshot.edges
      .filter((edge) => edge.source === id || edge.target === id)
      .map((edge) => edge.id),
  )
  const nextNodes =
    deletedEdgeIds.size > 0
      ? preserveCardLinksOnDeletedEdges(rawNextNodes, deletedEdgeIds)
      : rawNextNodes
  const nextEdges =
    deletedEdgeIds.size > 0
      ? snapshot.edges.filter((edge) => !deletedEdgeIds.has(edge.id))
      : snapshot.edges
  const nextGroups = snapshot.groups.filter((group) => group.id !== id)

  return {
    ...snapshot,
    nodes: nextNodes,
    edges: nextEdges,
    groups: nextGroups,
  }
}

export function moveGroup(
  snapshot: CanvasSnapshot,
  id: string,
  delta: { x: number; y: number },
): CanvasSnapshot {
  findGroupOrThrow(snapshot, id)

  if (
    !delta ||
    typeof delta.x !== 'number' ||
    typeof delta.y !== 'number' ||
    !Number.isFinite(delta.x) ||
    !Number.isFinite(delta.y)
  ) {
    throw new Error('O deslocamento do grupo deve conter coordenadas numéricas válidas.')
  }

  const hasMembers = snapshot.nodes.some((node) => node.groupId === id)
  if (!hasMembers) {
    throw new Error('O grupo não possui cartões para mover.')
  }

  const now = Date.now()
  const nextNodes = snapshot.nodes.map((node) => {
    if (node.groupId !== id) {
      return node
    }
    return {
      ...node,
      position: {
        x: node.position.x + delta.x,
        y: node.position.y + delta.y,
      },
      updatedAt: now,
    } as NodeRecord
  })

  return {
    ...snapshot,
    nodes: nextNodes,
    groups: snapshot.groups.map((group) =>
      group.id === id ? { ...group, updatedAt: now } : group,
    ),
  }
}

export function computeGroupResizePadding(params: {
  startPadding: GroupPadding
  handle: ResizeHandle
  dx: number
  dy: number
}): GroupPadding {
  const { startPadding, handle, dx, dy } = params
  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')

  return {
    left: hasW
      ? Math.max(MIN_GROUP_PADDING.left, Math.round(startPadding.left - dx))
      : Math.round(startPadding.left),
    right: hasE
      ? Math.max(MIN_GROUP_PADDING.right, Math.round(startPadding.right + dx))
      : Math.round(startPadding.right),
    top: hasN
      ? Math.max(MIN_GROUP_PADDING.top, Math.round(startPadding.top - dy))
      : Math.round(startPadding.top),
    bottom: hasS
      ? Math.max(MIN_GROUP_PADDING.bottom, Math.round(startPadding.bottom + dy))
      : Math.round(startPadding.bottom),
  }
}

export type ScaledGroupResult = {
  scale: number
  members: Record<string, NodeRect>
  padding: GroupPadding
}

/**
 * Calcula escala proporcional para um grupo a partir da alça arrastada.
 * Mantém a âncora oposta fixa e aplica o mesmo fator de escala às posições
 * relativas e dimensões de cada membro, respeitando os limites mínimos de
 * todos os membros. Não altera conteúdo nem tipografia.
 */
export function computeProportionalGroupScale(params: {
  group: GroupRecord
  members: NodeRecord[]
  heights?: Record<string, number>
  startBounds: NodeRect
  handle: ResizeHandle
  dx: number
  dy: number
}): ScaledGroupResult {
  const { group, members, heights = {}, startBounds, handle, dx, dy } = params
  const startPadding = resolveGroupPadding(group)

  if (members.length === 0 || startBounds.width <= 0 || startBounds.height <= 0) {
    return { scale: 1, members: {}, padding: startPadding }
  }

  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')

  const rawWidth = hasE
    ? startBounds.width + dx
    : hasW
      ? startBounds.width - dx
      : startBounds.width
  const rawHeight = hasS
    ? startBounds.height + dy
    : hasN
      ? startBounds.height - dy
      : startBounds.height

  const scaleX = rawWidth / startBounds.width
  const scaleY = rawHeight / startBounds.height

  let desiredScale = 1
  if ((hasE || hasW) && !(hasN || hasS)) {
    desiredScale = scaleX
  } else if ((hasN || hasS) && !(hasE || hasW)) {
    desiredScale = scaleY
  } else {
    const diffX = Math.abs(scaleX - 1)
    const diffY = Math.abs(scaleY - 1)
    desiredScale = diffX >= diffY ? scaleX : scaleY
  }

  if (!Number.isFinite(desiredScale)) {
    desiredScale = 1
  }

  let minScale = 0
  for (const member of members) {
    const limits = getResizeLimits(member)
    const memberHeight = heights[member.id] ?? member.height
    const reqW = member.width > 0 ? limits.minWidth / member.width : 1
    const reqH = memberHeight > 0 ? limits.minHeight / memberHeight : 1
    minScale = Math.max(minScale, reqW, reqH)
  }

  const scale = Math.max(minScale, desiredScale)

  const anchorX = hasW
    ? startBounds.x + startBounds.width
    : hasE
      ? startBounds.x
      : startBounds.x + startBounds.width / 2
  const anchorY = hasN
    ? startBounds.y + startBounds.height
    : hasS
      ? startBounds.y
      : startBounds.y + startBounds.height / 2

  const scaledMembers: Record<string, NodeRect> = {}
  for (const member of members) {
    const memberHeight = heights[member.id] ?? member.height
    const limits = getResizeLimits(member)
    const nextWidth = Math.max(limits.minWidth, Math.round(member.width * scale))
    const nextHeight = Math.max(limits.minHeight, Math.round(memberHeight * scale))
    const nextX = Math.round(anchorX + (member.position.x - anchorX) * scale)
    const nextY = Math.round(anchorY + (member.position.y - anchorY) * scale)
    scaledMembers[member.id] = {
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
    }
  }

  const scaledPadding: GroupPadding = {
    top: Math.max(MIN_GROUP_PADDING.top, Math.round(startPadding.top * scale)),
    right: Math.max(MIN_GROUP_PADDING.right, Math.round(startPadding.right * scale)),
    bottom: Math.max(MIN_GROUP_PADDING.bottom, Math.round(startPadding.bottom * scale)),
    left: Math.max(MIN_GROUP_PADDING.left, Math.round(startPadding.left * scale)),
  }

  return {
    scale,
    members: scaledMembers,
    padding: scaledPadding,
  }
}

export function resizeGroupFrame(
  snapshot: CanvasSnapshot,
  id: string,
  padding: GroupPadding,
): CanvasSnapshot {
  return updateGroup(snapshot, id, { padding })
}

export function scaleGroup(
  snapshot: CanvasSnapshot,
  id: string,
  scaledMembers: Record<string, NodeRect>,
  padding?: GroupPadding,
): CanvasSnapshot {
  const target = findGroupOrThrow(snapshot, id)
  const now = Date.now()
  let nodesChanged = false

  const nextNodes = snapshot.nodes.map((node) => {
    if (node.groupId !== id) {
      return node
    }
    const nextRect = scaledMembers[node.id]
    if (!nextRect) {
      return node
    }
    if (
      nextRect.x === node.position.x &&
      nextRect.y === node.position.y &&
      nextRect.width === node.width &&
      nextRect.height === node.height
    ) {
      return node
    }
    nodesChanged = true
    return {
      ...node,
      position: { x: nextRect.x, y: nextRect.y },
      width: nextRect.width,
      height: nextRect.height,
      updatedAt: now,
    } as NodeRecord
  })

  const nextPadding = padding !== undefined ? validateGroupPadding(padding) : target.padding
  const paddingChanged = !arePaddingsEqual(nextPadding, target.padding)

  if (!nodesChanged && !paddingChanged) {
    return snapshot
  }

  const updatedGroup: GroupRecord = {
    ...target,
    ...(nextPadding !== undefined ? { padding: nextPadding } : {}),
    updatedAt: now,
  }

  return {
    ...snapshot,
    nodes: nextNodes,
    groups: snapshot.groups.map((group) => (group.id === id ? updatedGroup : group)),
  }
}

function pointInRect(x: number, y: number, rect: NodeRect): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height
}

/**
 * Resolve de forma determinística a associação de um cartão ao arrastá-lo.
 * Desempate em sobreposição: menor área -> updatedAt mais recente -> id lexicográfico.
 * Nunca cria grupos aninhados nem dupla associação.
 */
export function resolveGroupDragMembership(params: {
  snapshot: CanvasSnapshot
  nodeId: string
  position: Position
  mode: GroupDragMembershipMode
  heights?: Record<string, number>
}): GroupDragMembershipResolution | null {
  const { snapshot, nodeId, position, mode, heights = {} } = params
  if (mode === 'manual') {
    return null
  }

  const node = snapshot.nodes.find((item) => item.id === nodeId)
  if (!node) {
    return null
  }

  const nodeHeight = heights[node.id] ?? node.height
  const centerX = position.x + node.width / 2
  const centerY = position.y + nodeHeight / 2

  const candidates: Array<{ group: GroupRecord; area: number }> = []
  for (const group of snapshot.groups) {
    if (group.id === node.groupId) {
      continue
    }
    const bounds = computeGroupBounds(group, snapshot.nodes, heights)
    if (!bounds) {
      continue
    }
    if (pointInRect(centerX, centerY, bounds)) {
      candidates.push({ group, area: bounds.width * bounds.height })
    }
  }

  candidates.sort((a, b) => {
    if (a.area !== b.area) {
      return a.area - b.area
    }
    if (b.group.updatedAt !== a.group.updatedAt) {
      return b.group.updatedAt - a.group.updatedAt
    }
    return a.group.id.localeCompare(b.group.id)
  })

  const bestTarget = candidates[0]?.group ?? null

  if (!node.groupId) {
    if (bestTarget) {
      return {
        action: 'enter',
        nodeId,
        targetGroupId: bestTarget.id,
      }
    }
    return null
  }

  // Modo 'enter' preserva cartões já agrupados em seu grupo atual.
  if (mode === 'enter') {
    return null
  }

  const currentGroup = snapshot.groups.find((group) => group.id === node.groupId)
  if (!currentGroup) {
    return null
  }

  // Para evitar que a moldura acompanhe o cartão enquanto ele sai, calcula os limites
  // considerando apenas os demais membros do grupo atual.
  const remainingMemberBounds = computeGroupMemberBounds(
    currentGroup.id,
    snapshot.nodes,
    heights,
    nodeId,
  )
  const currentPadding = resolveGroupPadding(currentGroup)
  const stayBounds = remainingMemberBounds
    ? {
        x: remainingMemberBounds.x - currentPadding.left,
        y: remainingMemberBounds.y - currentPadding.top,
        width: remainingMemberBounds.width + currentPadding.left + currentPadding.right,
        height: remainingMemberBounds.height + currentPadding.top + currentPadding.bottom,
      }
    : null

  if (stayBounds && pointInRect(centerX, centerY, stayBounds)) {
    return null
  }

  const remainingCount = snapshot.nodes.reduce(
    (count, item) => (item.id !== nodeId && item.groupId === currentGroup.id ? count + 1 : count),
    0,
  )
  const willDissolve = remainingCount < 2

  if (bestTarget) {
    return {
      action: 'transfer',
      nodeId,
      sourceGroupId: currentGroup.id,
      targetGroupId: bestTarget.id,
      sourceWillDissolve: willDissolve,
    }
  }

  return {
    action: 'exit',
    nodeId,
    sourceGroupId: currentGroup.id,
    willDissolve,
  }
}

export function applyGroupDragMembership(
  snapshot: CanvasSnapshot,
  resolution: GroupDragMembershipResolution,
): CanvasSnapshot {
  if (resolution.action === 'enter') {
    return addMembers(snapshot, resolution.targetGroupId, [resolution.nodeId])
  }
  if (resolution.action === 'exit') {
    return removeMember(snapshot, resolution.nodeId)
  }
  // Transferência atômica: remove do grupo de origem (dissolvendo se < 2) e adiciona ao destino.
  const afterRemove = removeMember(snapshot, resolution.nodeId)
  return addMembers(afterRemove, resolution.targetGroupId, [resolution.nodeId])
}
