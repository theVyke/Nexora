import { canvasSchema, workspaceSchema, type CanvasRecord, type NodeRecord } from '../../../core/domain/canvas'
import { collectImageAssetIds, findOrphanedAssetIds } from './asset-cleanup'
import { demoIds } from './demo-data'
import type { NexoraDatabase } from './dexie-repository'

function sortCanvasesDeterministically(canvases: CanvasRecord[]): CanvasRecord[] {
  return [...canvases].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
}

function stripGroupId(node: NodeRecord): NodeRecord {
  const { groupId: _removed, ...rest } = node
  return rest as NodeRecord
}

export async function deleteCanvas(
  db: NexoraDatabase,
  id: string,
  onAssetsRemoved?: (assetIds: string[]) => void,
): Promise<string> {
  const { canvases, nodes, edges, groups, assets } = db
  const tables = assets ? [canvases, nodes, edges, groups, assets] : [canvases, nodes, edges, groups]
  let orphanedAssetIds: string[] = []

  const survivingId = await db.transaction('rw', tables, async () => {
    const rawCanvas = await canvases.get(id)
    if (!rawCanvas) {
      throw new Error('Canvas não encontrado.')
    }

    const canvas = canvasSchema.parse(rawCanvas)

    if (canvas.workspaceId === demoIds.workspace) {
      throw new Error('Não é possível excluir canvases do projeto de demonstração.')
    }

    const workspaceCanvases = canvasSchema
      .array()
      .parse(await canvases.where('workspaceId').equals(canvas.workspaceId).toArray())

    const hasChildren = workspaceCanvases.some((item) => item.parentCanvasId === id)
    if (hasChildren) {
      throw new Error('Não é possível excluir um canvas que possui subcanvases. Remova os subcanvases primeiro.')
    }

    const otherCanvases = workspaceCanvases.filter((item) => item.id !== id)
    const otherRoots = sortCanvasesDeterministically(
      otherCanvases.filter((item) => item.parentCanvasId === null),
    )

    if (canvas.parentCanvasId === null && otherRoots.length === 0) {
      throw new Error('Não é possível excluir o último canvas raiz do projeto.')
    }

    const otherCanvasIds = otherCanvases.map((item) => item.id)
    const otherNodes =
      otherCanvasIds.length > 0 ? await nodes.where('canvasId').anyOf(otherCanvasIds).toArray() : []

    const hasIncomingReferences = otherNodes.some(
      (node) => node.type === 'reference' && node.data.targetCanvasId === id,
    )
    if (hasIncomingReferences) {
      throw new Error(
        'Não é possível excluir este canvas porque existem vínculos apontando para ele. Remova as referências primeiro.',
      )
    }

    let survivingId: string
    if (canvas.parentCanvasId !== null) {
      const parentExists = otherCanvases.some((item) => item.id === canvas.parentCanvasId)
      if (parentExists) {
        survivingId = canvas.parentCanvasId
      } else if (otherRoots[0]) {
        survivingId = otherRoots[0].id
      } else {
        throw new Error('Não foi possível determinar o canvas de destino após a exclusão.')
      }

      const parentNodes = otherNodes.filter((node) => node.canvasId === canvas.parentCanvasId)
      const removedCards = parentNodes.filter(
        (node) => node.type === 'subcanvas' && node.data.targetCanvasId === id,
      )

      if (removedCards.length > 0) {
        const removedCardIds = removedCards.map((card) => card.id)
        const removedCardIdSet = new Set(removedCardIds)

        await nodes.bulkDelete(removedCardIds)

        const parentEdges = await edges.where('canvasId').equals(canvas.parentCanvasId).toArray()
        const incidentEdgeIds = parentEdges
          .filter((edge) => removedCardIdSet.has(edge.source) || removedCardIdSet.has(edge.target))
          .map((edge) => edge.id)

        if (incidentEdgeIds.length > 0) {
          await edges.bulkDelete(incidentEdgeIds)
        }

        const affectedGroupIds = new Set<string>()
        for (const card of removedCards) {
          if (card.groupId) {
            affectedGroupIds.add(card.groupId)
          }
        }

        if (affectedGroupIds.size > 0) {
          const survivingParentNodes = parentNodes.filter((node) => !removedCardIdSet.has(node.id))
          const groupsToDelete: string[] = []
          const nodesToUpdate: NodeRecord[] = []

          for (const groupId of affectedGroupIds) {
            const remainingMembers = survivingParentNodes.filter((node) => node.groupId === groupId)
            if (remainingMembers.length < 2) {
              groupsToDelete.push(groupId)
              for (const member of remainingMembers) {
                nodesToUpdate.push(stripGroupId(member))
              }
            }
          }

          if (groupsToDelete.length > 0) {
            await groups.bulkDelete(groupsToDelete)
          }
          if (nodesToUpdate.length > 0) {
            await nodes.bulkPut(nodesToUpdate)
          }
        }

        await canvases.update(canvas.parentCanvasId, { updatedAt: Date.now() })
      }
    } else {
      survivingId = otherRoots[0].id
    }

    const canvasNodes = assets ? await nodes.where('canvasId').equals(id).toArray() : []
    const candidateAssetIds = collectImageAssetIds(canvasNodes)

    await Promise.all([
      nodes.where('canvasId').equals(id).delete(),
      edges.where('canvasId').equals(id).delete(),
      groups.where('canvasId').equals(id).delete(),
      canvases.delete(id),
    ])

    if (assets && candidateAssetIds.size > 0) {
      orphanedAssetIds = await findOrphanedAssetIds(nodes, candidateAssetIds)
      if (orphanedAssetIds.length > 0) {
        await assets.bulkDelete(orphanedAssetIds)
      }
    }

    return survivingId
  })

  if (orphanedAssetIds.length > 0) {
    onAssetsRemoved?.(orphanedAssetIds)
  }

  return survivingId
}

export async function deleteWorkspace(
  db: NexoraDatabase,
  id: string,
  confirmedName: string,
  onAssetsRemoved?: (assetIds: string[]) => void,
): Promise<void> {
  if (id === demoIds.workspace) {
    throw new Error('O projeto de demonstração não pode ser excluído.')
  }

  const { workspaces, canvases, nodes, edges, groups, assets } = db
  const tables = assets
    ? [workspaces, canvases, nodes, edges, groups, assets]
    : [workspaces, canvases, nodes, edges, groups]
  let orphanedAssetIds: string[] = []

  await db.transaction('rw', tables, async () => {
    const rawWorkspace = await workspaces.get(id)
    if (!rawWorkspace) {
      throw new Error('Projeto não encontrado.')
    }

    const workspace = workspaceSchema.parse(rawWorkspace)

    if (confirmedName !== workspace.name) {
      throw new Error('O nome informado não corresponde exatamente ao nome do projeto.')
    }

    const workspaceCanvases = await canvases.where('workspaceId').equals(id).toArray()
    const canvasIds = workspaceCanvases.map((canvas) => canvas.id)

    if (canvasIds.length > 0) {
      const workspaceNodes = assets ? await nodes.where('canvasId').anyOf(canvasIds).toArray() : []
      const candidateAssetIds = collectImageAssetIds(workspaceNodes)

      await Promise.all([
        nodes.where('canvasId').anyOf(canvasIds).delete(),
        edges.where('canvasId').anyOf(canvasIds).delete(),
        groups.where('canvasId').anyOf(canvasIds).delete(),
      ])
      await canvases.where('workspaceId').equals(id).delete()

      if (assets && candidateAssetIds.size > 0) {
        orphanedAssetIds = await findOrphanedAssetIds(nodes, candidateAssetIds)
        if (orphanedAssetIds.length > 0) {
          await assets.bulkDelete(orphanedAssetIds)
        }
      }
    }

    await workspaces.delete(id)
  })

  if (orphanedAssetIds.length > 0) {
    onAssetsRemoved?.(orphanedAssetIds)
  }
}
