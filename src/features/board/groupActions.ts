import type { CanvasSnapshot, GroupRecord, NodeRecord } from '../../core/domain/canvas'

const HEX_COLOR_PATTERN = /^#[\da-f]{6}$/i

export type GroupPatch = Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>>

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

  if (
    nextName === target.name &&
    nextColor === target.color &&
    nextFillOpacity === target.fillOpacity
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

  const nextNodes = snapshot.nodes.map((node) => {
    if (node.id === nodeId) {
      return withoutGroupId(node, now)
    }
    if (shouldDissolve && node.groupId === groupId) {
      return withoutGroupId(node, now)
    }
    return node
  })

  const nextGroups = shouldDissolve
    ? snapshot.groups.filter((group) => group.id !== groupId)
    : snapshot.groups.map((group) => (group.id === groupId ? { ...group, updatedAt: now } : group))

  return {
    ...snapshot,
    nodes: nextNodes,
    groups: nextGroups,
  }
}

export function ungroup(snapshot: CanvasSnapshot, id: string): CanvasSnapshot {
  findGroupOrThrow(snapshot, id)

  const now = Date.now()
  const nextNodes = snapshot.nodes.map((node) =>
    node.groupId === id ? withoutGroupId(node, now) : node,
  )
  const nextGroups = snapshot.groups.filter((group) => group.id !== id)

  return {
    ...snapshot,
    nodes: nextNodes,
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
