import type { Table } from 'dexie'
import type { NodeRecord } from '../../../core/domain/canvas'

export interface AssetRecord {
  id: string
  blob: Blob
  mimeType: string
  size: number
  createdAt: number
}

export function collectImageAssetIds(nodes: Iterable<NodeRecord>): Set<string> {
  const assetIds = new Set<string>()
  for (const node of nodes) {
    if (node.type === 'image' && node.data.assetId !== undefined) {
      assetIds.add(node.data.assetId)
    }
  }
  return assetIds
}

export async function findOrphanedAssetIds(
  nodesTable: Table<NodeRecord, string>,
  candidateAssetIds: Iterable<string>,
): Promise<string[]> {
  const remaining = new Set(candidateAssetIds)
  if (remaining.size === 0) return []

  await nodesTable.each((node) => {
    if (remaining.size === 0) return
    if (node.type === 'image' && node.data.assetId !== undefined) {
      remaining.delete(node.data.assetId)
    }
  })

  return [...remaining]
}
