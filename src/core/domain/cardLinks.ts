import type {
  CanvasRecord,
  CanvasSnapshot,
  CardLink,
  EdgeRecord,
  GroupRecord,
  LinkOrigin,
  LinkTargetKind,
  NodeRecord,
  ReferenceCard,
} from './canvas'

/**
 * Contrato unificado de destino estável para vínculos (NX-18), menções futuras (NX-19)
 * e grupos futuros (B9 / NX-16).
 *
 * Regras estruturais:
 * - Identidade sempre por ID estável (`targetKind`, `targetId`). Nunca resolver por nome.
 * - Vínculos são sempre unidirecionais e pertencem exclusivamente ao cartão de origem.
 * - Não criar nem inferir backlinks automáticos.
 * - Destino excluído permanece visível como indisponível (label apenas informativo).
 */
export interface LinkTargetDescriptor {
  targetKind: LinkTargetKind
  targetId: string
  targetCanvasId: string
  label?: string | undefined
}

export interface LinkTargetOption {
  targetKind: LinkTargetKind
  targetId: string
  targetCanvasId: string
  name: string
  canvasName: string
  /** Caminho completo de canvases (ex.: "Projeto / Personagens") para distinguir homônimos. */
  path: string
}

export interface ResolvedCardLink {
  id: string
  targetKind: LinkTargetKind
  targetId: string
  targetCanvasId: string
  /** Nome atual do destino quando disponível; caso contrário rótulo histórico ou texto padrão. */
  displayName: string
  /** Caminho de canvases quando o destino está disponível; vazio ou canvasName se indisponível. */
  path: string
  available: boolean
  origins: LinkOrigin[]
  sourceEdgeId?: string | undefined
  createdAt: number
}

export interface ResolvedReferenceTarget {
  /** Verdadeiro quando o cartão é um vínculo avulso para cartão/grupo (não referência legada a canvas). */
  isStableTarget: boolean
  targetKind: LinkTargetKind | 'canvas'
  targetId: string
  targetCanvasId: string
  displayName: string
  path: string
  available: boolean
}

export interface ProjectLinkTargetIndex {
  canvasesById: Map<string, CanvasRecord>
  nodesById: Map<string, NodeRecord>
  /** Preparado para B9 (NX-16): preenchido com grupos do projeto quando habilitado. */
  groupsById: Map<string, GroupRecord>
}

/**
 * Contrato reservado para a próxima fatia (NX-19 — menções `[[nome]]`).
 * Não implementado em B8 parte 1.
 *
 * Comportamento esperado na implementação futura:
 * - Receber o conjunto distinto de `(targetKind, targetId)` mencionados no documento Tiptap.
 * - Adicionar `'mention'` a `origins` dos destinos presentes (deduplicando menções repetidas).
 * - Remover apenas `'mention'` dos destinos ausentes no texto, preservando `'explicit'` e `'edge'`.
 * - Nunca editar o texto silenciosamente ao remover um vínculo pelo painel lateral.
 */
export type MentionLinkSyncContract = (
  node: NodeRecord,
  mentionedTargets: readonly LinkTargetDescriptor[],
  now?: number,
) => NodeRecord

export function normalizeLinkSearchQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
    .replace(/\s+/g, ' ')
}

export function getNodeDisplayName(node: NodeRecord): string {
  switch (node.type) {
    case 'text': {
      const title = node.data.title.trim()
      return title.length > 0 ? title : 'Nota sem título'
    }
    case 'shape': {
      const title = node.data.title.trim()
      if (title.length > 0) return title
      if (node.data.kind === 'circle') return 'Círculo/elipse'
      if (node.data.kind === 'triangle') return 'Triângulo'
      return 'Retângulo'
    }
    case 'image':
    case 'subcanvas':
    case 'reference': {
      const title = node.data.title.trim()
      return title.length > 0 ? title : 'Cartão sem título'
    }
  }
}

export function formatCanvasPath(
  canvasId: string,
  canvasesById: ReadonlyMap<string, CanvasRecord>,
): string {
  const parts: string[] = []
  const visited = new Set<string>()
  let currentId: string | null = canvasId

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const canvas = canvasesById.get(currentId)
    if (!canvas) break
    parts.unshift(canvas.name)
    currentId = canvas.parentCanvasId
  }

  return parts.join(' / ')
}

export function buildProjectLinkTargetIndex(
  canvases: readonly CanvasRecord[],
  snapshots: readonly CanvasSnapshot[],
): ProjectLinkTargetIndex {
  const canvasesById = new Map<string, CanvasRecord>()
  const nodesById = new Map<string, NodeRecord>()
  const groupsById = new Map<string, GroupRecord>()

  for (const canvas of canvases) {
    canvasesById.set(canvas.id, canvas)
  }

  for (const snapshot of snapshots) {
    if (!canvasesById.has(snapshot.canvas.id)) {
      canvasesById.set(snapshot.canvas.id, snapshot.canvas)
    }
    for (const node of snapshot.nodes) {
      nodesById.set(node.id, node)
    }
    for (const group of snapshot.groups) {
      groupsById.set(group.id, group)
    }
  }

  return { canvasesById, nodesById, groupsById }
}

/**
 * Lista opções selecionáveis de destino para vínculo explícito ou cartão de vínculo avulso.
 * Em NX-18 expõe somente cartões (`targetKind: 'node'`). Grupos ficam reservados para B9 (NX-16).
 */
export function listNodeLinkTargetOptions(
  index: ProjectLinkTargetIndex,
  options: { excludeNodeId?: string | undefined; includeGroups?: boolean } = {},
): LinkTargetOption[] {
  const results: LinkTargetOption[] = []

  for (const node of index.nodesById.values()) {
    if (options.excludeNodeId && node.id === options.excludeNodeId) continue
    const canvas = index.canvasesById.get(node.canvasId)
    const path = formatCanvasPath(node.canvasId, index.canvasesById) || canvas?.name || 'Canvas'
    results.push({
      targetKind: 'node',
      targetId: node.id,
      targetCanvasId: node.canvasId,
      name: getNodeDisplayName(node),
      canvasName: canvas?.name ?? 'Canvas',
      path,
    })
  }

  if (options.includeGroups) {
    for (const group of index.groupsById.values()) {
      const canvas = index.canvasesById.get(group.canvasId)
      const path = formatCanvasPath(group.canvasId, index.canvasesById) || canvas?.name || 'Canvas'
      results.push({
        targetKind: 'group',
        targetId: group.id,
        targetCanvasId: group.canvasId,
        name: group.name,
        canvasName: canvas?.name ?? 'Canvas',
        path,
      })
    }
  }

  return results.sort((a, b) => {
    const byName = a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
    if (byName !== 0) return byName
    const byPath = a.path.localeCompare(b.path, 'pt-BR', { sensitivity: 'base' })
    if (byPath !== 0) return byPath
    return a.targetId.localeCompare(b.targetId)
  })
}

export function filterLinkTargetOptions(
  options: readonly LinkTargetOption[],
  query: string,
): LinkTargetOption[] {
  const normalized = normalizeLinkSearchQuery(query)
  if (!normalized) return [...options]

  return options.filter((option) => {
    const haystack = normalizeLinkSearchQuery(`${option.name} ${option.path}`)
    return haystack.includes(normalized)
  })
}

export function isStableReferenceCard(node: ReferenceCard): boolean {
  return typeof node.data.targetId === 'string' && node.data.targetId.length > 0
}

function uniqueOrigins(origins: readonly LinkOrigin[]): LinkOrigin[] {
  const seen = new Set<LinkOrigin>()
  const result: LinkOrigin[] = []
  for (const origin of origins) {
    if (!seen.has(origin)) {
      seen.add(origin)
      result.push(origin)
    }
  }
  return result
}

function makeLinkKey(targetKind: LinkTargetKind, targetId: string): string {
  return `${targetKind}:${targetId}`
}

export function upsertCardLink(
  existingLinks: readonly CardLink[] | undefined,
  input: {
    targetKind: LinkTargetKind
    targetId: string
    targetCanvasId: string
    label?: string | undefined
    origin: LinkOrigin
    sourceEdgeId?: string | undefined
    createdAt?: number | undefined
    id?: string | undefined
  },
): CardLink[] {
  const current = existingLinks ? [...existingLinks] : []
  const now = input.createdAt ?? Date.now()
  const key = makeLinkKey(input.targetKind, input.targetId)
  const existingIndex = current.findIndex(
    (link) => makeLinkKey(link.targetKind, link.targetId) === key,
  )

  if (existingIndex >= 0) {
    const prev = current[existingIndex]!
    const nextOrigins = uniqueOrigins([...prev.origins, input.origin])
    const updated: CardLink = {
      ...prev,
      targetCanvasId: input.targetCanvasId,
      origins: nextOrigins,
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.sourceEdgeId !== undefined
        ? { sourceEdgeId: input.sourceEdgeId }
        : prev.sourceEdgeId !== undefined
          ? { sourceEdgeId: prev.sourceEdgeId }
          : {}),
    }
    current[existingIndex] = updated
    return current
  }

  const next: CardLink = {
    id: input.id ?? crypto.randomUUID(),
    targetKind: input.targetKind,
    targetId: input.targetId,
    targetCanvasId: input.targetCanvasId,
    ...(input.label !== undefined ? { label: input.label } : {}),
    origins: [input.origin],
    ...(input.sourceEdgeId !== undefined ? { sourceEdgeId: input.sourceEdgeId } : {}),
    createdAt: now,
  }
  return [...current, next]
}

export function removeCardLinkById(
  existingLinks: readonly CardLink[] | undefined,
  linkId: string,
): CardLink[] {
  if (!existingLinks || existingLinks.length === 0) return []
  return existingLinks.filter((link) => link.id !== linkId)
}

/**
 * Remove uma origem específica (ex.: `'mention'` no NX-19 ou `'explicit'`) de um vínculo.
 * Se ainda restarem outras origens, o vínculo permanece preservado.
 */
export function removeCardLinkOrigin(
  existingLinks: readonly CardLink[] | undefined,
  targetKind: LinkTargetKind,
  targetId: string,
  originToRemove: LinkOrigin,
): CardLink[] {
  if (!existingLinks || existingLinks.length === 0) return []
  const key = makeLinkKey(targetKind, targetId)
  const result: CardLink[] = []

  for (const link of existingLinks) {
    if (makeLinkKey(link.targetKind, link.targetId) !== key) {
      result.push(link)
      continue
    }
    const remainingOrigins = link.origins.filter((origin) => origin !== originToRemove)
    if (remainingOrigins.length > 0) {
      const next: CardLink = {
        ...link,
        origins: remainingOrigins,
        ...(originToRemove === 'edge' ? {} : link.sourceEdgeId !== undefined ? { sourceEdgeId: link.sourceEdgeId } : {}),
      }
      if (originToRemove === 'edge') {
        delete next.sourceEdgeId
      }
      result.push(next)
    }
  }

  return result
}

/**
 * Converte uma seta em vínculo explícito unidirecional com origem e destino escolhidos.
 * Nunca cria reciprocidade nem backlink automático.
 */
export function convertEdgeToCardLink(
  nodes: readonly NodeRecord[],
  sourceNodeId: string,
  targetId: string,
  edge: Pick<EdgeRecord, 'id' | 'canvasId'>,
  options: {
    createdAt?: number | undefined
    linkId?: string | undefined
    targetKind?: LinkTargetKind | undefined
    targetLabel?: string | undefined
    targetCanvasId?: string | undefined
  } = {},
): NodeRecord[] {
  const targetKind: LinkTargetKind = options.targetKind ?? 'node'
  if (targetKind === 'node' && sourceNodeId === targetId) return [...nodes]
  const sourceNode = nodes.find((node) => node.id === sourceNodeId)
  if (!sourceNode) return [...nodes]

  let targetCanvasId: string
  let label: string
  if (targetKind === 'group') {
    targetCanvasId = options.targetCanvasId ?? edge.canvasId
    label = options.targetLabel?.trim() || targetId
  } else {
    const targetNode = nodes.find((node) => node.id === targetId)
    if (!targetNode) return [...nodes]
    targetCanvasId = targetNode.canvasId || edge.canvasId
    label = options.targetLabel?.trim() || getNodeDisplayName(targetNode)
  }

  const now = options.createdAt ?? Date.now()
  const nextLinks = upsertCardLink(sourceNode.cardLinks, {
    targetKind,
    targetId,
    targetCanvasId,
    label,
    origin: 'edge',
    sourceEdgeId: edge.id,
    createdAt: now,
    ...(options.linkId ? { id: options.linkId } : {}),
  })

  return nodes.map((node) =>
    node.id === sourceNodeId
      ? {
          ...node,
          cardLinks: nextLinks,
          updatedAt: Math.max(node.updatedAt, now),
        }
      : node,
  )
}

/**
 * Proposta operacional (B8 parte 1):
 * Ao apagar uma seta que originou um vínculo, o vínculo é PRESERVADO como explícito
 * e a referência `sourceEdgeId` quebrada é removida.
 */
export function preserveCardLinksOnDeletedEdges(
  nodes: readonly NodeRecord[],
  deletedEdgeIds: ReadonlySet<string>,
): NodeRecord[] {
  if (deletedEdgeIds.size === 0) return [...nodes]
  let changed = false

  const nextNodes = nodes.map((node) => {
    if (!node.cardLinks || node.cardLinks.length === 0) return node
    let nodeChanged = false

    const nextLinks = node.cardLinks.map((link) => {
      if (!link.sourceEdgeId || !deletedEdgeIds.has(link.sourceEdgeId)) {
        return link
      }
      nodeChanged = true
      const next: CardLink = {
        ...link,
        origins: uniqueOrigins([...link.origins.filter((o) => o !== 'edge'), 'explicit']),
      }
      delete next.sourceEdgeId
      return next
    })

    if (!nodeChanged) return node
    changed = true
    return {
      ...node,
      cardLinks: nextLinks,
    }
  })

  return changed ? nextNodes : [...nodes]
}

/**
 * Resolve vínculos de saída de um cartão pelo ID estável.
 * - Deduplica destinos distintos por `(targetKind, targetId)`.
 * - Reflete renomeações usando sempre o nome atual do destino quando encontrado.
 * - Nunca tenta resolver destino ausente por nome/label.
 */
export function resolveCardLinks(
  cardLinks: readonly CardLink[] | undefined,
  index: ProjectLinkTargetIndex,
): ResolvedCardLink[] {
  if (!cardLinks || cardLinks.length === 0) return []

  const deduped = new Map<string, ResolvedCardLink>()

  for (const link of cardLinks) {
    const key = makeLinkKey(link.targetKind, link.targetId)
    const targetNode = link.targetKind === 'node' ? index.nodesById.get(link.targetId) : undefined
    const targetGroup = link.targetKind === 'group' ? index.groupsById.get(link.targetId) : undefined

    let resolved: ResolvedCardLink
    if (targetNode) {
      const path = formatCanvasPath(targetNode.canvasId, index.canvasesById)
      resolved = {
        id: link.id,
        targetKind: link.targetKind,
        targetId: link.targetId,
        targetCanvasId: targetNode.canvasId,
        displayName: getNodeDisplayName(targetNode),
        path,
        available: true,
        origins: uniqueOrigins(link.origins),
        ...(link.sourceEdgeId !== undefined ? { sourceEdgeId: link.sourceEdgeId } : {}),
        createdAt: link.createdAt,
      }
    } else if (targetGroup) {
      const path = formatCanvasPath(targetGroup.canvasId, index.canvasesById)
      resolved = {
        id: link.id,
        targetKind: link.targetKind,
        targetId: link.targetId,
        targetCanvasId: targetGroup.canvasId,
        displayName: targetGroup.name,
        path,
        available: true,
        origins: uniqueOrigins(link.origins),
        ...(link.sourceEdgeId !== undefined ? { sourceEdgeId: link.sourceEdgeId } : {}),
        createdAt: link.createdAt,
      }
    } else {
      const fallbackLabel = link.label?.trim()
      resolved = {
        id: link.id,
        targetKind: link.targetKind,
        targetId: link.targetId,
        targetCanvasId: link.targetCanvasId,
        displayName: fallbackLabel ? `${fallbackLabel} (indisponível)` : 'Destino indisponível',
        path: formatCanvasPath(link.targetCanvasId, index.canvasesById),
        available: false,
        origins: uniqueOrigins(link.origins),
        ...(link.sourceEdgeId !== undefined ? { sourceEdgeId: link.sourceEdgeId } : {}),
        createdAt: link.createdAt,
      }
    }

    const previous = deduped.get(key)
    if (previous) {
      deduped.set(key, {
        ...previous,
        origins: uniqueOrigins([...previous.origins, ...resolved.origins]),
        ...(resolved.sourceEdgeId !== undefined ? { sourceEdgeId: resolved.sourceEdgeId } : {}),
      })
    } else {
      deduped.set(key, resolved)
    }
  }

  return Array.from(deduped.values())
}

/**
 * Resolve o destino de um cartão de vínculo (`reference`).
 * - Para referência legada a canvas (`targetId` ausente), resolve o canvas.
 * - Para vínculo avulso (`targetId` presente), resolve exclusivamente pelo ID estável.
 */
export function resolveReferenceTarget(
  node: ReferenceCard,
  index: ProjectLinkTargetIndex,
): ResolvedReferenceTarget {
  if (!isStableReferenceCard(node)) {
    const canvas = index.canvasesById.get(node.data.targetCanvasId)
    return {
      isStableTarget: false,
      targetKind: 'canvas',
      targetId: node.data.targetCanvasId,
      targetCanvasId: node.data.targetCanvasId,
      displayName: canvas?.name ?? node.data.title,
      path: formatCanvasPath(node.data.targetCanvasId, index.canvasesById),
      available: Boolean(canvas),
    }
  }

  const targetKind: LinkTargetKind = node.data.targetKind ?? 'node'
  const targetId = node.data.targetId!

  if (targetKind === 'node') {
    const targetNode = index.nodesById.get(targetId)
    if (targetNode) {
      return {
        isStableTarget: true,
        targetKind,
        targetId,
        targetCanvasId: targetNode.canvasId,
        displayName: getNodeDisplayName(targetNode),
        path: formatCanvasPath(targetNode.canvasId, index.canvasesById),
        available: true,
      }
    }
  } else if (targetKind === 'group') {
    const targetGroup = index.groupsById.get(targetId)
    if (targetGroup) {
      return {
        isStableTarget: true,
        targetKind,
        targetId,
        targetCanvasId: targetGroup.canvasId,
        displayName: targetGroup.name,
        path: formatCanvasPath(targetGroup.canvasId, index.canvasesById),
        available: true,
      }
    }
  }

  return {
    isStableTarget: true,
    targetKind,
    targetId,
    targetCanvasId: node.data.targetCanvasId,
    displayName: 'Destino indisponível',
    path: formatCanvasPath(node.data.targetCanvasId, index.canvasesById),
    available: false,
  }
}

/**
 * Extrai todos os destinos de menção (`type: 'mention'`) de um documento `RichText`,
 * deduplicando por `(targetKind, targetId)`.
 */
export function extractMentionTargetsFromRichText(
  document: import('./canvas').RichText | undefined,
): LinkTargetDescriptor[] {
  if (!document) return []
  const seen = new Set<string>()
  const result: LinkTargetDescriptor[] = []

  const visit = (node: import('./canvas').RichText): void => {
    if (node.type === 'mention') {
      const rawKind = node.attrs?.targetKind
      const targetKind: LinkTargetKind = rawKind === 'group' ? 'group' : 'node'
      const targetId = typeof node.attrs?.targetId === 'string' ? node.attrs.targetId.trim() : ''
      const targetCanvasId =
        typeof node.attrs?.targetCanvasId === 'string' ? node.attrs.targetCanvasId.trim() : ''
      const label = typeof node.attrs?.label === 'string' ? node.attrs.label.trim() : undefined

      if (targetId && targetCanvasId) {
        const key = makeLinkKey(targetKind, targetId)
        if (!seen.has(key)) {
          seen.add(key)
          result.push({
            targetKind,
            targetId,
            targetCanvasId,
            ...(label ? { label } : {}),
          })
        }
      }
      return
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        visit(child)
      }
    }
  }

  visit(document)
  return result
}

/**
 * Remapeia IDs de destino (`targetId`, `targetCanvasId`) em nós `mention` dentro de um `RichText`.
 * Utilizado na importação/cópia de backup. Destinos ausentes recebem um ID novo único via `createId`,
 * evitando colisões e impedindo redirecionamento acidental para outro cartão.
 */
export function remapRichTextMentions(
  document: import('./canvas').RichText,
  maps: {
    nodeIdMap: ReadonlyMap<string, string>
    groupIdMap: ReadonlyMap<string, string>
    canvasIdMap: ReadonlyMap<string, string>
    createId: () => string
  },
): import('./canvas').RichText {
  const visit = (node: import('./canvas').RichText): import('./canvas').RichText => {
    if (node.type === 'mention' && node.attrs) {
      const targetKind: LinkTargetKind = node.attrs.targetKind === 'group' ? 'group' : 'node'
      const rawTargetId = typeof node.attrs.targetId === 'string' ? node.attrs.targetId : ''
      const rawCanvasId = typeof node.attrs.targetCanvasId === 'string' ? node.attrs.targetCanvasId : ''

      const mappedTargetId = rawTargetId
        ? targetKind === 'group'
          ? (maps.groupIdMap.get(rawTargetId) ?? maps.createId())
          : (maps.nodeIdMap.get(rawTargetId) ?? maps.createId())
        : rawTargetId
      const mappedCanvasId = rawCanvasId
        ? (maps.canvasIdMap.get(rawCanvasId) ?? maps.createId())
        : rawCanvasId

      return {
        ...node,
        attrs: {
          ...node.attrs,
          targetKind,
          ...(rawTargetId ? { targetId: mappedTargetId } : {}),
          ...(rawCanvasId ? { targetCanvasId: mappedCanvasId } : {}),
        },
      }
    }
    if (!Array.isArray(node.content)) {
      return { ...node }
    }
    return {
      ...node,
      content: node.content.map(visit),
    }
  }

  return visit(document)
}

/**
 * Sincroniza vínculos de origem `'mention'` de um cartão a partir do conjunto distinto
 * de destinos mencionados no documento Tiptap.
 *
 * - Deduplica menções repetidas pelo par `(targetKind, targetId)`.
 * - Adiciona `'mention'` às origens de destinos presentes.
 * - Remove apenas `'mention'` de destinos ausentes no texto, preservando `'explicit'` e `'edge'`.
 * - Não inclui auto-vínculo (`targetKind === 'node' && targetId === node.id`).
 * - Nunca altera o texto do cartão.
 */
export const syncMentionCardLinks: MentionLinkSyncContract = (
  node,
  mentionedTargets,
  now = Date.now(),
) => {
  const desiredMap = new Map<string, LinkTargetDescriptor>()
  for (const target of mentionedTargets) {
    if (!target.targetId || !target.targetCanvasId) continue
    if (target.targetKind === 'node' && target.targetId === node.id) continue
    const key = makeLinkKey(target.targetKind, target.targetId)
    if (!desiredMap.has(key)) {
      desiredMap.set(key, target)
    }
  }

  let nextLinks: CardLink[] = node.cardLinks ? [...node.cardLinks] : []
  let changed = false

  // Remove apenas origem 'mention' dos vínculos que não aparecem mais no texto.
  for (const existing of node.cardLinks ?? []) {
    if (!existing.origins.includes('mention')) continue
    const key = makeLinkKey(existing.targetKind, existing.targetId)
    if (!desiredMap.has(key)) {
      nextLinks = removeCardLinkOrigin(nextLinks, existing.targetKind, existing.targetId, 'mention')
      changed = true
    }
  }

  // Adiciona/atualiza origem 'mention' para cada destino distinto mencionado.
  for (const [key, target] of desiredMap.entries()) {
    const existing = nextLinks.find((link) => makeLinkKey(link.targetKind, link.targetId) === key)
    const alreadyHasMention = existing?.origins.includes('mention') ?? false
    const labelChanged =
      existing !== undefined && target.label !== undefined && existing.label !== target.label
    if (!alreadyHasMention || labelChanged) {
      nextLinks = upsertCardLink(nextLinks, {
        targetKind: target.targetKind,
        targetId: target.targetId,
        targetCanvasId: target.targetCanvasId,
        ...(target.label !== undefined ? { label: target.label } : {}),
        origin: 'mention',
        createdAt: now,
      })
      changed = true
    }
  }

  if (!changed) {
    return node
  }

  const updated: NodeRecord = { ...node }
  if (nextLinks.length > 0) {
    updated.cardLinks = nextLinks
  } else {
    delete updated.cardLinks
  }
  return updated
}

export function formatLinkOriginLabel(origin: LinkOrigin): string {
  switch (origin) {
    case 'mention':
      return 'Menção'
    case 'edge':
      return 'Seta convertida'
    case 'explicit':
    default:
      return 'Vínculo explícito'
  }
}
