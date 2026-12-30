import Dexie, { type Table } from 'dexie'
import {
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  resolveImportedWorkspaceName,
  serializeWorkspaceBackup,
} from '../../../core/domain/backup'
import {
  canvasSchema,
  canvasSnapshotSchema,
  canvasTagIdsSchema,
  nodeSchema,
  nodeStyleDefaultsMapSchema,
  positionSchema,
  viewportSchema,
  workspaceSchema,
  workspaceTagsSchema,
  type CanvasRecord,
  type CanvasSnapshot,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type NodeStyleDefaultsMap,
  type Position,
  type ReferenceCard,
  type SubcanvasCard,
  type Viewport,
  type WorkspaceRecord,
} from '../../../core/domain/canvas'
import { checkImageSpace } from '../../../core/domain/imageAsset'
import { packImages, unpackImages } from '../../../core/domain/imageBackup'
import type { DataRepository } from '../../../core/repositories/data-repository'
import { collectImageAssetIds, findOrphanedAssetIds, type AssetRecord } from './asset-cleanup'
import { deleteCanvas, deleteWorkspace } from './delete-project'
import { demoCanvases, demoWorkspace } from './demo-data'

export type { AssetRecord } from './asset-cleanup'
export { demoIds } from './demo-data'

import { databaseVersion as supportedDatabaseVersion } from '../../../core/databaseVersion'

const personalDatabase = 'nexora-pessoal'
const demoDatabase = 'nexora-demonstracao'
const demoKey = 'porto-das-brumas-v1'
const dexieVersionScale = 10

export class NexoraDatabase extends Dexie {
  declare workspaces: Table<WorkspaceRecord, string>
  declare canvases: Table<CanvasRecord, string>
  declare nodes: Table<NodeRecord, string>
  declare edges: Table<EdgeRecord, string>
  declare groups: Table<GroupRecord, string>
  declare metadata: Table<{ key: string }, string>
  declare assets: Table<AssetRecord, string>

  constructor(name: string) {
    super(name)
    this.version(1).stores({
      workspaces: 'id',
      canvases: 'id, workspaceId, parentCanvasId',
      nodes: 'id, canvasId, [canvasId+groupId]',
      edges: 'id, canvasId',
      groups: 'id, canvasId',
      metadata: 'key',
    })
    this.version(supportedDatabaseVersion).stores({
      workspaces: 'id',
      canvases: 'id, workspaceId, parentCanvasId',
      nodes: 'id, canvasId, [canvasId+groupId]',
      edges: 'id, canvasId',
      groups: 'id, canvasId',
      metadata: 'key',
      assets: 'id',
    })
  }
}

export class DexieRepository implements DataRepository {
  private readonly database: NexoraDatabase
  private readonly pendingAssets = new Map<string, Blob>()
  private readonly sessionAssets = new Map<string, Blob>()

  constructor({ databaseName = personalDatabase }: { databaseName?: string } = {}) {
    this.database = new NexoraDatabase(databaseName)
    this.database.on(
      'ready',
      () => {
        const backendVersion = this.database.backendDB()?.version
        const maxSupportedBackendVersion = supportedDatabaseVersion * dexieVersionScale
        if (typeof backendVersion === 'number' && backendVersion > maxSupportedBackendVersion) {
          const detectedVersion = backendVersion / dexieVersionScale
          throw new Error(
            `Este banco local está na versão ${detectedVersion}, superior à versão ${supportedDatabaseVersion} suportada por esta versão do Nexora.`,
          )
        }
      },
      true,
    )
  }

  async getWorkspace(id: string) {
    const workspace = await this.database.workspaces.get(id)
    return workspace && workspaceSchema.parse(workspace)
  }

  async listWorkspaces() {
    return workspaceSchema.array().parse(await this.database.workspaces.toArray())
  }

  async createWorkspace(name: string, canvasName: string) {
    const stamp = Date.now()
    const recordDefaults = { description: '', createdAt: stamp, updatedAt: stamp }
    const workspace = workspaceSchema.parse({ ...recordDefaults, id: crypto.randomUUID(), name })
    const canvas = canvasSchema.parse({
      ...recordDefaults,
      id: crypto.randomUUID(),
      workspaceId: workspace.id,
      parentCanvasId: null,
      name: canvasName,
      viewport: { x: 0, y: 0, zoom: 1 },
    })
    const { workspaces, canvases } = this.database
    await this.database.transaction('rw', [workspaces, canvases], async () => {
      await workspaces.add(workspace)
      await canvases.add(canvas)
    })
    return { workspace, canvas }
  }

  async createRootCanvas(workspaceId: string, name: string) {
    const { workspaces, canvases } = this.database
    return this.database.transaction('rw', [workspaces, canvases], async () => {
      const workspace = await this.requireWorkspace(workspaceId)
      const stamp = Date.now()
      const canvas = canvasSchema.parse({
        id: crypto.randomUUID(),
        workspaceId: workspace.id,
        parentCanvasId: null,
        name,
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        createdAt: stamp,
        updatedAt: stamp,
      })
      await canvases.add(canvas)
      await workspaces.update(workspace.id, { updatedAt: stamp })
      return canvas
    })
  }

  async renameWorkspace(id: string, name: string) {
    const { workspaces } = this.database
    await this.database.transaction('rw', [workspaces], async () => {
      const workspace = await this.requireWorkspace(id)
      const updated = workspaceSchema.parse({
        ...workspace,
        name,
        updatedAt: Date.now(),
      })
      await workspaces.put(updated)
    })
  }

  async renameCanvas(id: string, name: string) {
    const { canvases, nodes } = this.database
    await this.database.transaction('rw', [canvases, nodes], async () => {
      const canvas = await this.requireCanvas(id)
      const stamp = Date.now()
      const updatedCanvas = canvasSchema.parse({
        ...canvas,
        name,
        updatedAt: stamp,
      })
      await canvases.put(updatedCanvas)

      const workspaceCanvases = await canvases.where('workspaceId').equals(canvas.workspaceId).toArray()
      const canvasIds = workspaceCanvases.map((item) => item.id)
      if (canvasIds.length === 0) return

      const workspaceNodes = await nodes.where('canvasId').anyOf(canvasIds).toArray()
      const cardsToUpdate: NodeRecord[] = []
      for (const node of workspaceNodes) {
        if ((node.type === 'subcanvas' || node.type === 'reference') && node.data.targetCanvasId === id) {
          cardsToUpdate.push(
            nodeSchema.parse({
              ...node,
              updatedAt: stamp,
              data: {
                ...node.data,
                title: updatedCanvas.name,
              },
            }),
          )
        }
      }
      if (cardsToUpdate.length > 0) {
        await nodes.bulkPut(cardsToUpdate)
      }
    })
  }

  deleteCanvas(id: string) {
    return deleteCanvas(this.database, id, (removedIds) => this.evictAssetsFromSession(removedIds))
  }

  deleteWorkspace(id: string, confirmedName: string) {
    return deleteWorkspace(this.database, id, confirmedName, (removedIds) =>
      this.evictAssetsFromSession(removedIds),
    )
  }

  async exportWorkspace(id: string) {
    const { workspaces, canvases, nodes, edges, groups, assets } = this.database
    const { workspace, snapshots, snapshotAssets } = await this.database.transaction(
      'r',
      [workspaces, canvases, nodes, edges, groups, assets],
      async () => {
        const currentWorkspace = await this.requireWorkspace(id)
        const canvasRecords = canvasSchema.array().parse(
          await canvases.where('workspaceId').equals(id).toArray(),
        )
        const builtSnapshots: CanvasSnapshot[] = await Promise.all(
          canvasRecords.map(async (canvas) => {
            const [nodeRecords, edgeRecords, groupRecords] = await Promise.all([
              nodes.where('canvasId').equals(canvas.id).toArray(),
              edges.where('canvasId').equals(canvas.id).toArray(),
              groups.where('canvasId').equals(canvas.id).toArray(),
            ])
            return canvasSnapshotSchema.parse({
              canvas,
              nodes: nodeRecords,
              edges: edgeRecords,
              groups: groupRecords,
            })
          }),
        )

        const referencedAssetIds = new Set<string>()
        for (const snapshot of builtSnapshots) {
          for (const assetId of collectImageAssetIds(snapshot.nodes)) {
            referencedAssetIds.add(assetId)
          }
        }

        const collectedAssets = new Map<string, Blob>()
        if (referencedAssetIds.size > 0) {
          const assetIdList = [...referencedAssetIds]
          const assetRecords = await assets.bulkGet(assetIdList)
          for (let index = 0; index < assetIdList.length; index += 1) {
            const assetId = assetIdList[index]!
            const record = assetRecords[index]
            if (!record) {
              throw new Error(
                `Imagem ausente no armazenamento local (${assetId}). Não foi possível concluir o backup.`,
              )
            }
            collectedAssets.set(assetId, record.blob)
          }
        }

        return { workspace: currentWorkspace, snapshots: builtSnapshots, snapshotAssets: collectedAssets }
      },
    )

    const json = serializeWorkspaceBackup(workspace, snapshots)
    return packImages(json, snapshotAssets)
  }

  async importWorkspace(json: string) {
    const { json: normalizedJson, assets: unpackedAssets } = await unpackImages(json)
    const backup = parseWorkspaceBackup(normalizedJson)

    const assetIdMap = new Map<string, string>()
    let totalAssetBytes = 0
    for (const snapshot of backup.canvases) {
      for (const assetId of collectImageAssetIds(snapshot.nodes)) {
        if (assetIdMap.has(assetId)) continue
        const blob = unpackedAssets.get(assetId)
        if (!blob) {
          throw new Error(`O backup referencia uma imagem ausente (${assetId}).`)
        }
        assetIdMap.set(assetId, crypto.randomUUID())
        totalAssetBytes += blob.size
      }
    }

    if (totalAssetBytes > 0) {
      await checkImageSpace(totalAssetBytes)
    }

    const { workspaces, canvases, nodes, edges, groups, assets } = this.database
    return this.database.transaction('rw', [workspaces, canvases, nodes, edges, groups, assets], async () => {
      const existingWorkspaces = await workspaces.toArray()
      const resolvedName = resolveImportedWorkspaceName(
        backup.workspace.name,
        existingWorkspaces.map((item) => item.name),
      )
      const remapped = remapWorkspaceBackup(backup, resolvedName)
      const remappedCanvases: CanvasSnapshot[] = remapped.canvases.map((snapshot) => ({
        ...snapshot,
        nodes: snapshot.nodes.map((node) => {
          if (node.type !== 'image' || node.data.assetId === undefined) return node
          const mappedAssetId = assetIdMap.get(node.data.assetId)
          if (!mappedAssetId) {
            throw new Error(`O backup referencia uma imagem ausente (${node.data.assetId}).`)
          }
          return {
            ...node,
            data: {
              ...node.data,
              assetId: mappedAssetId,
            },
          }
        }),
      }))

      const validatedWorkspace = workspaceSchema.parse(remapped.workspace)
      const validatedSnapshots = canvasSnapshotSchema.array().parse(remappedCanvases)

      const stamp = Date.now()
      const assetsToAdd: AssetRecord[] = []
      for (const [oldAssetId, newAssetId] of assetIdMap.entries()) {
        const blob = unpackedAssets.get(oldAssetId)!
        assetsToAdd.push({
          id: newAssetId,
          blob,
          mimeType: blob.type,
          size: blob.size,
          createdAt: stamp,
        })
      }

      await workspaces.add(validatedWorkspace)
      await canvases.bulkAdd(validatedSnapshots.map(({ canvas }) => canvas))

      const allNodes = validatedSnapshots.flatMap(({ nodes: snapshotNodes }) => snapshotNodes)
      const allEdges = validatedSnapshots.flatMap(({ edges: snapshotEdges }) => snapshotEdges)
      const allGroups = validatedSnapshots.flatMap(({ groups: snapshotGroups }) => snapshotGroups)

      if (allNodes.length > 0) await nodes.bulkAdd(allNodes)
      if (allEdges.length > 0) await edges.bulkAdd(allEdges)
      if (allGroups.length > 0) await groups.bulkAdd(allGroups)
      if (assetsToAdd.length > 0) await assets.bulkAdd(assetsToAdd)

      return validatedWorkspace
    })
  }

  async listCanvases(workspaceId: string) {
    const records = await this.database.canvases.where('workspaceId').equals(workspaceId).toArray()
    return canvasSchema.array().parse(records)
  }

  async getCanvas(id: string) {
    const { canvases, nodes, edges, groups } = this.database
    return this.database.transaction('r', [canvases, nodes, edges, groups], async () => {
      const canvas = await canvases.get(id)
      if (!canvas) return undefined
      const [nodeRecords, edgeRecords, groupRecords] = await Promise.all([
        nodes.where('canvasId').equals(id).toArray(),
        edges.where('canvasId').equals(id).toArray(),
        groups.where('canvasId').equals(id).toArray(),
      ])
      return canvasSnapshotSchema.parse({ canvas, nodes: nodeRecords, edges: edgeRecords, groups: groupRecords })
    })
  }

  async saveCanvas(input: CanvasSnapshot) {
    const snapshot = canvasSnapshotSchema.parse(input)
    const { canvases, nodes, edges, groups, assets } = this.database
    const id = snapshot.canvas.id
    const persistedPending = new Map<string, Blob>()
    const retainedForUndo = new Map<string, Blob>()

    await this.database.transaction('rw', [canvases, nodes, edges, groups, assets], async () => {
      const current = await this.requireCanvas(id)
      if (
        current.workspaceId !== snapshot.canvas.workspaceId ||
        current.parentCanvasId !== snapshot.canvas.parentCanvasId
      ) {
        throw new Error('A posição do canvas na hierarquia não pode ser alterada pelo salvamento.')
      }
      await this.validateSnapshot(snapshot)

      const previousNodes = await nodes.where('canvasId').equals(id).toArray()
      const previousAssetIds = collectImageAssetIds(previousNodes)
      const nextAssetIds = collectImageAssetIds(snapshot.nodes)
      const nextAssetIdList = [...nextAssetIds]

      const assetsToPersist: AssetRecord[] = []
      if (nextAssetIdList.length > 0) {
        const existingAssets = await assets.bulkGet(nextAssetIdList)
        const stamp = Date.now()
        for (let index = 0; index < nextAssetIdList.length; index += 1) {
          const assetId = nextAssetIdList[index]!
          const pendingBlob = this.pendingAssets.get(assetId)
          if (pendingBlob) {
            assetsToPersist.push({
              id: assetId,
              blob: pendingBlob,
              mimeType: pendingBlob.type,
              size: pendingBlob.size,
              createdAt: stamp,
            })
            persistedPending.set(assetId, pendingBlob)
            continue
          }

          if (existingAssets[index]) continue

          const sessionBlob = this.sessionAssets.get(assetId)
          if (!sessionBlob) {
            throw new Error(`Arquivo de imagem não encontrado para salvamento (${assetId}).`)
          }
          assetsToPersist.push({
            id: assetId,
            blob: sessionBlob,
            mimeType: sessionBlob.type,
            size: sessionBlob.size,
            createdAt: stamp,
          })
        }
      }

      await Promise.all([
        nodes.where('canvasId').equals(id).delete(),
        edges.where('canvasId').equals(id).delete(),
        groups.where('canvasId').equals(id).delete(),
      ])

      const canvasToSave: CanvasRecord = { ...snapshot.canvas }
      if (current.tagIds !== undefined) {
        canvasToSave.tagIds = [...current.tagIds]
      } else {
        delete canvasToSave.tagIds
      }

      const writes: Promise<unknown>[] = [
        canvases.put(canvasToSave),
        nodes.bulkAdd(snapshot.nodes),
        edges.bulkAdd(snapshot.edges),
        groups.bulkAdd(snapshot.groups),
      ]
      if (assetsToPersist.length > 0) {
        writes.push(assets.bulkPut(assetsToPersist))
      }
      await Promise.all(writes)

      const removedAssetIds: string[] = []
      for (const assetId of previousAssetIds) {
        if (!nextAssetIds.has(assetId)) {
          removedAssetIds.push(assetId)
        }
      }

      if (removedAssetIds.length > 0) {
        const orphanedIds = await findOrphanedAssetIds(nodes, removedAssetIds)
        if (orphanedIds.length > 0) {
          const idsToCache = orphanedIds.filter((assetId) => !this.sessionAssets.has(assetId))
          if (idsToCache.length > 0) {
            const orphanedRecords = await assets.bulkGet(idsToCache)
            for (const record of orphanedRecords) {
              if (record) {
                retainedForUndo.set(record.id, record.blob)
              }
            }
          }
          await assets.bulkDelete(orphanedIds)
        }
      }
    })

    for (const [assetId, blob] of persistedPending.entries()) {
      if (this.pendingAssets.get(assetId) === blob) {
        this.pendingAssets.delete(assetId)
      }
    }
    for (const [assetId, blob] of retainedForUndo.entries()) {
      if (!this.sessionAssets.has(assetId)) {
        this.sessionAssets.set(assetId, blob)
      }
    }
  }

  async saveViewport(canvasId: string, input: Viewport) {
    const viewport = viewportSchema.parse(input)
    const updated = await this.database.canvases.update(canvasId, { viewport })
    if (!updated) throw new Error('Canvas não encontrado.')
  }

  async saveTags(
    workspaceId: string,
    tags: NonNullable<WorkspaceRecord['tags']>,
    canvasId: string,
    tagIds: string[],
  ) {
    const validatedTags = workspaceTagsSchema.parse(tags)
    const validatedTagIds = canvasTagIdsSchema.parse(tagIds)
    const validTagIdSet = new Set(validatedTags.map((tag) => tag.id))

    for (const tagId of validatedTagIds) {
      if (!validTagIdSet.has(tagId)) {
        throw new Error(`Tag inexistente no projeto: ${tagId}.`)
      }
    }

    const { workspaces, canvases } = this.database
    await this.database.transaction('rw', [workspaces, canvases], async () => {
      const workspace = await this.requireWorkspace(workspaceId)
      const activeCanvas = await this.requireCanvas(canvasId)
      if (activeCanvas.workspaceId !== workspace.id) {
        throw new Error('O canvas selecionado pertence a outro projeto.')
      }

      const stamp = Date.now()
      const updatedWorkspace = workspaceSchema.parse({
        ...workspace,
        tags: validatedTags,
        updatedAt: stamp,
      })

      const workspaceCanvases = canvasSchema.array().parse(
        await canvases.where('workspaceId').equals(workspace.id).toArray(),
      )

      const canvasesToUpdate: CanvasRecord[] = []
      for (const canvas of workspaceCanvases) {
        if (canvas.id === activeCanvas.id) {
          canvasesToUpdate.push(
            canvasSchema.parse({
              ...canvas,
              tagIds: validatedTagIds,
              updatedAt: stamp,
            }),
          )
          continue
        }

        if (canvas.tagIds && canvas.tagIds.length > 0) {
          const remainingTagIds = canvas.tagIds.filter((tagId) => validTagIdSet.has(tagId))
          if (remainingTagIds.length !== canvas.tagIds.length) {
            canvasesToUpdate.push(
              canvasSchema.parse({
                ...canvas,
                tagIds: remainingTagIds,
                updatedAt: stamp,
              }),
            )
          }
        }
      }

      await workspaces.put(updatedWorkspace)
      if (canvasesToUpdate.length > 0) {
        await canvases.bulkPut(canvasesToUpdate)
      }
    })
  }

  async saveWorkspaceDefaultStyles(
    workspaceId: string,
    defaultStyles: NodeStyleDefaultsMap | undefined,
  ) {
    const validated =
      defaultStyles !== undefined
        ? nodeStyleDefaultsMapSchema.parse(defaultStyles)
        : undefined
    const hasEntries = validated !== undefined && Object.keys(validated).length > 0
    await this.database.transaction('rw', this.database.workspaces, async () => {
      const workspace = await this.requireWorkspace(workspaceId)
      const { defaultStyles: _prev, ...rest } = workspace
      const updatedWorkspace = workspaceSchema.parse({
        ...rest,
        ...(hasEntries ? { defaultStyles: validated } : {}),
        updatedAt: Date.now(),
      })
      await this.database.workspaces.put(updatedWorkspace)
    })
  }

  async createSubcanvas(parentId: string, name: string, position: Position) {
    const { canvases, nodes } = this.database
    return this.database.transaction('rw', [canvases, nodes], async () => {
      const parent = await this.requireCanvas(parentId)
      const stamp = Date.now()
      const canvas = canvasSchema.parse({
        id: crypto.randomUUID(),
        workspaceId: parent.workspaceId,
        parentCanvasId: parent.id,
        name,
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        createdAt: stamp,
        updatedAt: stamp,
      })
      const card: SubcanvasCard = {
        ...this.createCardBase(parent.id, position, stamp),
        height: 200,
        type: 'subcanvas',
        data: { title: canvas.name, targetCanvasId: canvas.id },
      }
      await canvases.add(canvas)
      await nodes.add(nodeSchema.parse(card))
      return { canvas, card }
    })
  }

  async linkCanvas(sourceId: string, targetId: string, position: Position) {
    const { canvases, nodes } = this.database
    return this.database.transaction('rw', [canvases, nodes], async () => {
      const source = await this.requireCanvas(sourceId)
      const target = await this.requireCanvas(targetId)
      if (target.id === sourceId) throw new Error('Escolha outro canvas para vincular.')
      this.checkWorkspace(source, target)
      const card: ReferenceCard = {
        ...this.createCardBase(sourceId, position, Date.now()),
        type: 'reference',
        data: { title: target.name, targetCanvasId: target.id },
      }
      await nodes.add(nodeSchema.parse(card))
      return card
    })
  }

  stageImage(id: string, blob: Blob): void {
    if (!id.trim()) {
      throw new Error('Identificador de imagem inválido.')
    }
    this.pendingAssets.set(id, blob)
    this.sessionAssets.set(id, blob)
  }

  async getImage(id: string): Promise<Blob | undefined> {
    const pending = this.pendingAssets.get(id)
    if (pending) return pending

    const cached = this.sessionAssets.get(id)
    if (cached) return cached

    const record = await this.database.assets.get(id)
    if (!record) return undefined

    this.sessionAssets.set(id, record.blob)
    return record.blob
  }

  close() {
    this.pendingAssets.clear()
    this.sessionAssets.clear()
    this.database.close()
  }

  async initializeDemo() {
    const { workspaces, canvases, nodes, edges, groups, metadata } = this.database
    await this.database.transaction('rw', [workspaces, canvases, nodes, edges, groups, metadata], async () => {
      if (await metadata.get(demoKey)) return
      const snapshots = canvasSnapshotSchema.array().parse(demoCanvases)
      await workspaces.add(workspaceSchema.parse(demoWorkspace))
      await canvases.bulkAdd(snapshots.map(({ canvas }) => canvas))
      for (const snapshot of snapshots) {
        await this.validateSnapshot(snapshot)
        await Promise.all([nodes.bulkAdd(snapshot.nodes), edges.bulkAdd(snapshot.edges), groups.bulkAdd(snapshot.groups)])
      }
      await metadata.add({ key: demoKey })
    })
  }

  private evictAssetsFromSession(assetIds: string[]) {
    for (const assetId of assetIds) {
      this.pendingAssets.delete(assetId)
      this.sessionAssets.delete(assetId)
    }
  }

  private async requireWorkspace(id: string): Promise<WorkspaceRecord> {
    const workspace = await this.database.workspaces.get(id)
    if (!workspace) throw new Error('Projeto não encontrado.')
    return workspaceSchema.parse(workspace)
  }

  private async requireCanvas(id: string): Promise<CanvasRecord> {
    const canvas = await this.database.canvases.get(id)
    if (!canvas) throw new Error('Canvas não encontrado.')
    return canvasSchema.parse(canvas)
  }

  private checkWorkspace(source: CanvasRecord, target: CanvasRecord) {
    if (source.workspaceId !== target.workspaceId) {
      throw new Error('O canvas de destino pertence a outro projeto.')
    }
  }

  private createCardBase(canvasId: string, input: Position, stamp: number) {
    return {
      id: crypto.randomUUID(),
      canvasId,
      position: positionSchema.parse(input),
      width: 260,
      height: 160,
      zIndex: 0,
      schemaVersion: 1 as const,
      createdAt: stamp,
      updatedAt: stamp,
    }
  }

  private async validateSnapshot({ canvas, nodes, edges, groups }: CanvasSnapshot) {
    const nodeIds = new Set(nodes.map(({ id }) => id))
    const groupIds = new Set(groups.map(({ id }) => id))
    for (const record of [...nodes, ...edges, ...groups]) {
      if (record.canvasId !== canvas.id) throw new Error('O item pertence a outro canvas.')
    }
    for (const edge of edges) {
      const hasSource = nodeIds.has(edge.source) || groupIds.has(edge.source)
      const hasTarget = nodeIds.has(edge.target) || groupIds.has(edge.target)
      if (edge.source === edge.target || !hasSource || !hasTarget) {
        throw new Error('Uma conexão exige dois elementos diferentes do mesmo canvas.')
      }
    }
    for (const node of nodes) {
      if (node.groupId && !groupIds.has(node.groupId)) throw new Error('Grupo não encontrado neste canvas.')
      if (node.type === 'subcanvas' || node.type === 'reference') {
        const target = await this.requireCanvas(node.data.targetCanvasId)
        this.checkWorkspace(canvas, target)
        if (node.type === 'subcanvas' && target.parentCanvasId !== canvas.id) {
          throw new Error('O subcanvas não é filho deste canvas.')
        }
        if (node.type === 'reference' && target.id === canvas.id) {
          throw new Error('Uma referência exige outro canvas.')
        }
      }
    }
  }
}

export async function openNexoraRepository(
  { demo = false, databaseName = demo ? demoDatabase : personalDatabase }: { demo?: boolean; databaseName?: string } = {},
): Promise<DataRepository> {
  if (demo && databaseName === personalDatabase) {
    throw new Error('A demonstração requer um banco separado dos projetos pessoais.')
  }
  const repository = new DexieRepository({ databaseName })
  try {
    if (demo) await repository.initializeDemo()
    else await repository.listWorkspaces()
    return repository
  } catch (error) {
    repository.close()
    throw error
  }
}
