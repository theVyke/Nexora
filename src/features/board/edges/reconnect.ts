import type { CanvasSnapshot, EdgeAnchor, EdgeRecord } from '../../../core/domain/canvas'

export type ReconnectEnd = 'source' | 'target'
export type SideHandle = 'top' | 'bottom' | 'left' | 'right'

export const SIDE_HANDLES: readonly SideHandle[] = ['top', 'bottom', 'left', 'right'] as const

const VALID_SIDE_HANDLES = new Set<string>(SIDE_HANDLES)

function isValidSideHandle(handle: string): handle is SideHandle {
  return typeof handle === 'string' && VALID_SIDE_HANDLES.has(handle)
}

function isNonEmptyId(value: string): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function areAnchorsEqual(a: EdgeAnchor | undefined, b: EdgeAnchor | undefined): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.mode === b.mode && a.x === b.x && a.y === b.y && a.side === b.side
}

export function reconnectEndpoint(
  snapshot: CanvasSnapshot,
  edgeId: string,
  end: 'source' | 'target',
  nodeId: string,
  handle: string,
  anchor?: EdgeAnchor,
): CanvasSnapshot {
  const canvasId = snapshot.canvas.id

  if (end !== 'source' && end !== 'target') {
    throw new Error('Extremidade da conexão inválida. Use origem ou destino.')
  }

  if (!isNonEmptyId(edgeId)) {
    throw new Error('Identificador da conexão inválido.')
  }

  const edge = snapshot.edges.find((item) => item.id === edgeId)
  if (!edge) {
    throw new Error('Conexão não encontrada neste canvas.')
  }
  if (edge.canvasId !== canvasId) {
    throw new Error('A conexão selecionada não pertence a este canvas.')
  }

  if (!isValidSideHandle(handle)) {
    throw new Error(
      'Conector inválido. Escolha um dos lados permitidos: superior, inferior, esquerdo ou direito.',
    )
  }

  if (!isNonEmptyId(nodeId)) {
    throw new Error('Identificador do cartão de destino inválido.')
  }

  const targetNode = snapshot.nodes.find((node) => node.id === nodeId)
  const targetGroup = targetNode ? undefined : snapshot.groups.find((group) => group.id === nodeId)
  if (!targetNode && !targetGroup) {
    throw new Error('Elemento de destino não encontrado neste canvas.')
  }
  const targetCanvasId = targetNode?.canvasId ?? targetGroup!.canvasId
  if (targetCanvasId !== canvasId) {
    throw new Error('O elemento selecionado não pertence a este canvas.')
  }

  const fixedNodeId = end === 'source' ? edge.target : edge.source
  const fixedNode = snapshot.nodes.find((node) => node.id === fixedNodeId)
  const fixedGroup = fixedNode ? undefined : snapshot.groups.find((group) => group.id === fixedNodeId)
  const fixedCanvasId = fixedNode?.canvasId ?? fixedGroup?.canvasId
  if ((!fixedNode && !fixedGroup) || fixedCanvasId !== canvasId) {
    throw new Error('A outra extremidade da conexão não pertence a este canvas.')
  }

  const nextSource = end === 'source' ? nodeId : edge.source
  const nextTarget = end === 'target' ? nodeId : edge.target

  if (nextSource === nextTarget) {
    throw new Error('Não é possível conectar um elemento a ele mesmo.')
  }

  const hasDuplicatePair = snapshot.edges.some(
    (other) =>
      other.id !== edge.id &&
      ((other.source === nextSource && other.target === nextTarget) ||
        (other.source === nextTarget && other.target === nextSource)),
  )
  if (hasDuplicatePair) {
    throw new Error('Já existe uma conexão entre esses dois elementos.')
  }

  const currentAnchor = end === 'source' ? edge.sourceAnchor : edge.targetAnchor
  const isNoOp =
    end === 'source'
      ? edge.source === nodeId && edge.sourceHandle === handle && areAnchorsEqual(currentAnchor, anchor)
      : edge.target === nodeId && edge.targetHandle === handle && areAnchorsEqual(currentAnchor, anchor)

  if (isNoOp) {
    return snapshot
  }

  const updatedEdge: EdgeRecord = {
    ...edge,
    ...(end === 'source'
      ? {
          source: nodeId,
          sourceHandle: handle,
          ...(anchor ? { sourceAnchor: { ...anchor } } : {}),
        }
      : {
          target: nodeId,
          targetHandle: handle,
          ...(anchor ? { targetAnchor: { ...anchor } } : {}),
        }),
    updatedAt: Date.now(),
  }

  if (!anchor) {
    if (end === 'source') {
      delete updatedEdge.sourceAnchor
    } else {
      delete updatedEdge.targetAnchor
    }
  }

  return {
    ...snapshot,
    edges: snapshot.edges.map((item) => (item.id === edge.id ? updatedEdge : item)),
  }
}
