import type {
  CanvasSnapshot,
  EdgeRecord,
  GroupRecord,
  NodeRecord,
} from '../../core/domain/canvas'

/**
 * C7 · M26 — Escopo da exportação visual.
 *
 * Política aprovada em 23/12/2026:
 * - entram apenas relações com as duas pontas incluídas;
 * - moldura e nome do grupo só entram quando todos os membros estão incluídos;
 *   membros de grupo incompleto entram sem moldura;
 * - linha selecionada sozinha não entra e a prévia informa a exclusão.
 * O escopo é sempre o canvas atual. Subcanvases e referências entram como cartões.
 */

export type ExportScopeKind = 'canvas' | 'selection'

export type ExportSelection = {
  nodeIds: readonly string[]
  groupId: string | null
  edgeId: string | null
}

export type ExportEmptyReason = 'empty-canvas' | 'empty-selection' | 'edge-only' | null

export type ExportScope = {
  kind: ExportScopeKind
  nodes: NodeRecord[]
  edges: EdgeRecord[]
  groups: GroupRecord[]
  counts: {
    cards: number
    groups: number
    edges: number
  }
  excluded: {
    /** Relações com apenas uma ponta incluída. */
    edges: number
    /** Grupos com parte dos membros incluída (entram sem moldura). */
    partialGroups: number
    /** A seleção era apenas uma linha. */
    selectedEdgeOnly: boolean
  }
  emptyReason: ExportEmptyReason
}

export function hasExportableSelection(selection: ExportSelection): boolean {
  return selection.nodeIds.length > 0 || selection.groupId !== null
}

export function resolveExportScope(
  snapshot: Pick<CanvasSnapshot, 'nodes' | 'edges' | 'groups'>,
  kind: ExportScopeKind,
  selection: ExportSelection,
): ExportScope {
  const existingNodeIds = new Set(snapshot.nodes.map((node) => node.id))
  const includedIds = new Set<string>()

  if (kind === 'canvas') {
    for (const node of snapshot.nodes) includedIds.add(node.id)
  } else {
    for (const id of selection.nodeIds) {
      if (existingNodeIds.has(id)) includedIds.add(id)
    }
    if (selection.groupId) {
      for (const node of snapshot.nodes) {
        if (node.groupId === selection.groupId) includedIds.add(node.id)
      }
    }
  }

  const nodes = snapshot.nodes.filter((node) => includedIds.has(node.id))

  const includedGroupIds = new Set<string>()
  const groups: GroupRecord[] = []
  let partialGroups = 0
  for (const group of snapshot.groups) {
    const members = snapshot.nodes.filter((node) => node.groupId === group.id)
    if (members.length === 0) continue
    const includedMembers = members.filter((node) => includedIds.has(node.id)).length
    if (includedMembers === members.length) {
      groups.push(group)
      includedGroupIds.add(group.id)
    } else if (includedMembers > 0) {
      partialGroups += 1
    }
  }

  const edges: EdgeRecord[] = []
  let excludedEdges = 0
  for (const edge of snapshot.edges) {
    const hasSource = includedIds.has(edge.source) || includedGroupIds.has(edge.source)
    const hasTarget = includedIds.has(edge.target) || includedGroupIds.has(edge.target)
    if (hasSource && hasTarget) {
      edges.push(edge)
    } else if (hasSource || hasTarget) {
      excludedEdges += 1
    }
  }

  const selectedEdgeOnly =
    kind === 'selection' && selection.edgeId !== null && !hasExportableSelection(selection)

  let emptyReason: ExportEmptyReason = null
  if (nodes.length === 0) {
    if (kind === 'canvas') emptyReason = 'empty-canvas'
    else emptyReason = selectedEdgeOnly ? 'edge-only' : 'empty-selection'
  }

  return {
    kind,
    nodes,
    edges,
    groups,
    counts: { cards: nodes.length, groups: groups.length, edges: edges.length },
    excluded: {
      edges: kind === 'selection' ? excludedEdges : 0,
      partialGroups: kind === 'selection' ? partialGroups : 0,
      selectedEdgeOnly,
    },
    emptyReason,
  }
}

export function describeEmptyScope(reason: ExportEmptyReason): string | null {
  switch (reason) {
    case 'empty-canvas':
      return 'Este canvas ainda não tem cartões. Insira conteúdo antes de exportar.'
    case 'empty-selection':
      return 'Nenhum cartão selecionado. Selecione cartões ou um grupo, ou escolha Canvas inteiro.'
    case 'edge-only':
      return 'Uma relação sozinha não é exportada. Selecione também os cartões das duas pontas ou escolha Canvas inteiro.'
    default:
      return null
  }
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? singular : pluralForm}`
}

export function describeScopeCounts(scope: ExportScope): string {
  return [
    plural(scope.counts.cards, 'cartão', 'cartões'),
    plural(scope.counts.groups, 'grupo', 'grupos'),
    plural(scope.counts.edges, 'relação', 'relações'),
  ].join(' · ')
}

export function describeScopeExclusions(scope: ExportScope): string[] {
  const notes: string[] = []
  if (scope.excluded.edges > 0) {
    notes.push(
      `${plural(scope.excluded.edges, 'relação fica', 'relações ficam')} de fora por ter só uma ponta na seleção.`,
    )
  }
  if (scope.excluded.partialGroups > 0) {
    notes.push(
      `${plural(scope.excluded.partialGroups, 'grupo incompleto entra', 'grupos incompletos entram')} sem moldura nem nome.`,
    )
  }
  if (scope.excluded.selectedEdgeOnly) {
    notes.push('A relação selecionada sozinha não entra no arquivo.')
  }
  return notes
}
