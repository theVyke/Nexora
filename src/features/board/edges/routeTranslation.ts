import type { EdgeRecord, NodeRecord } from '@/core/domain/canvas'

const TRANSLATION_EPSILON = 1e-6

/**
 * Translada as coordenadas manuais de trajetos ortogonais (dobra simples ou múltiplas dobras)
 * quando origem e destino sofrem o mesmo deslocamento (incluindo movimentos em grupo ou
 * seleção múltipla). Quando apenas uma extremidade se move ou os deslocamentos diferem,
 * as dobras permanecem fixas em coordenadas do canvas e a identidade do registro é preservada.
 */
export function translateRoutes(
  edges: EdgeRecord[],
  before: NodeRecord[],
  after: NodeRecord[],
): EdgeRecord[] {
  if (edges.length === 0 || !edges.some((edge) => edge.manualRoute !== undefined)) {
    return edges
  }

  const beforeById = new Map<string, NodeRecord>()
  for (const node of before) {
    beforeById.set(node.id, node)
  }

  const afterById = new Map<string, NodeRecord>()
  for (const node of after) {
    afterById.set(node.id, node)
  }

  let changed = false
  const nextEdges = edges.map((edge) => {
    const manualRoute = edge.manualRoute
    if (!manualRoute) return edge

    const sourceBefore = beforeById.get(edge.source)
    const sourceAfter = afterById.get(edge.source)
    const targetBefore = beforeById.get(edge.target)
    const targetAfter = afterById.get(edge.target)

    if (!sourceBefore || !sourceAfter || !targetBefore || !targetAfter) {
      return edge
    }

    const sourceDx = sourceAfter.position.x - sourceBefore.position.x
    const sourceDy = sourceAfter.position.y - sourceBefore.position.y
    const targetDx = targetAfter.position.x - targetBefore.position.x
    const targetDy = targetAfter.position.y - targetBefore.position.y

    if (
      Math.abs(sourceDx - targetDx) > TRANSLATION_EPSILON ||
      Math.abs(sourceDy - targetDy) > TRANSLATION_EPSILON
    ) {
      return edge
    }

    if (sourceDx === 0 && sourceDy === 0) {
      return edge
    }

    const topDelta = manualRoute.axis === 'x' ? sourceDx : sourceDy
    const nextPosition = manualRoute.position + topDelta
    if (!Number.isFinite(nextPosition)) return edge

    if (Array.isArray(manualRoute.bends) && manualRoute.bends.length > 0) {
      let anyBendMoved = topDelta !== 0
      const nextBends: Array<{ axis: 'x' | 'y'; position: number }> = []
      for (const bend of manualRoute.bends) {
        const bendDelta = bend.axis === 'x' ? sourceDx : sourceDy
        const nextBendPos = bend.position + bendDelta
        if (!Number.isFinite(nextBendPos)) return edge
        if (bendDelta !== 0) {
          anyBendMoved = true
        }
        nextBends.push({
          axis: bend.axis,
          position: nextBendPos,
        })
      }

      if (!anyBendMoved) {
        return edge
      }

      changed = true
      return {
        ...edge,
        manualRoute: {
          ...manualRoute,
          position: nextPosition,
          bends: nextBends,
        },
      }
    }

    if (topDelta === 0) return edge

    changed = true
    return {
      ...edge,
      manualRoute: {
        ...manualRoute,
        position: nextPosition,
      },
    }
  })

  return changed ? nextEdges : edges
}
