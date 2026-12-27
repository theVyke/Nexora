// @vitest-environment node
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { richTextDocument, type CanvasSnapshot, type NodeRecord } from '../../src/core/domain/canvas'
import type { DataRepository } from '../../src/core/repositories/data-repository'
import { DexieRepository, type NexoraDatabase } from '../../src/infrastructure/database/dexie/dexie-repository'

// PNG real mínimo (1x1 RGBA, 70 bytes)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const TINY_PNG_BYTES = Uint8Array.from(Buffer.from(TINY_PNG_BASE64, 'base64'))

const BASE_TABLE_NAMES = new Set(['workspaces', 'canvases', 'nodes', 'edges', 'groups', 'metadata'])

let databaseName: string
let repositories: DexieRepository[]

beforeEach(() => {
  databaseName = `nexora-image-test-${crypto.randomUUID()}`
  repositories = []
})

afterEach(async () => {
  vi.restoreAllMocks()
  for (const repository of repositories) {
    repository.close()
  }
  await Dexie.delete(databaseName)
})

function openRepository(): DexieRepository {
  const repository = new DexieRepository({ databaseName })
  repositories.push(repository)
  return repository
}

function stageImage(repository: DataRepository, id: string, blob: Blob): void {
  if (!repository.stageImage) {
    throw new Error('O repositório precisa implementar stageImage.')
  }
  repository.stageImage(id, blob)
}

async function getImage(repository: DataRepository, id: string): Promise<Blob | undefined> {
  if (!repository.getImage) {
    throw new Error('O repositório precisa implementar getImage.')
  }
  return repository.getImage(id)
}

function createTinyPngBlob(): Blob {
  return new Blob([TINY_PNG_BYTES], { type: 'image/png' })
}

async function readBlobBytes(blob: Blob): Promise<number[]> {
  return Array.from(new Uint8Array(await blob.arrayBuffer()))
}

function createQuotaError(): DOMException {
  return new DOMException('Cota de armazenamento local excedida.', 'QuotaExceededError')
}

function getRepositoryDatabase(repository: DexieRepository): NexoraDatabase {
  const db = (repository as unknown as { database?: NexoraDatabase }).database
  if (!db) {
    throw new Error('Instância interna NexoraDatabase não encontrada no DexieRepository.')
  }
  return db
}

function createImageNode(
  canvasId: string,
  overrides: {
    id?: string
    title?: string
    description?: string
    assetId?: string
    src?: string
    pixelWidth?: number
    pixelHeight?: number
    detailsVisible?: boolean
  } = {},
): NodeRecord {
  const stamp = Date.now()
  return {
    id: overrides.id ?? crypto.randomUUID(),
    canvasId,
    type: 'image',
    position: { x: 120, y: 80 },
    width: 320,
    height: 240,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: {
      title: overrides.title ?? 'Foto local',
      description: overrides.description ?? 'Registro visual do projeto',
      ...(overrides.src !== undefined ? { src: overrides.src } : {}),
      ...(overrides.assetId !== undefined ? { assetId: overrides.assetId } : {}),
      ...(overrides.pixelWidth !== undefined ? { pixelWidth: overrides.pixelWidth } : {}),
      ...(overrides.pixelHeight !== undefined ? { pixelHeight: overrides.pixelHeight } : {}),
      ...(overrides.detailsVisible !== undefined ? { detailsVisible: overrides.detailsVisible } : {}),
    },
  }
}

function createTextNode(canvasId: string, title: string): NodeRecord {
  const stamp = Date.now()
  return {
    id: crypto.randomUUID(),
    canvasId,
    type: 'text',
    position: { x: 40, y: 40 },
    width: 260,
    height: 140,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: {
      title,
      content: richTextDocument(title),
      presentation: 'note',
    },
  }
}

async function createInitialCanvas(repository: DexieRepository): Promise<CanvasSnapshot> {
  const { canvas } = await repository.createWorkspace('Atlas Visual', 'Quadro Inicial')
  const snapshot = await repository.getCanvas(canvas.id)
  if (!snapshot) {
    throw new Error('Canvas inicial não encontrado após criação do projeto.')
  }
  return snapshot
}

describe('persistência de imagens no DexieRepository (F05)', () => {
  test('persiste imagem preparada com stageImage e recupera o Blob após reabrir o repositório', async () => {
    const repository = openRepository()
    const snapshot = await createInitialCanvas(repository)
    const assetId = crypto.randomUUID()
    const pngBlob = createTinyPngBlob()
    const imageNode = createImageNode(snapshot.canvas.id, {
      title: 'Mapa do cais',
      description: 'Versão digitalizada',
      assetId,
      pixelWidth: 1,
      pixelHeight: 1,
      detailsVisible: true,
    })

    stageImage(repository, assetId, pngBlob)
    await repository.saveCanvas({ ...snapshot, nodes: [imageNode] })

    const storedNow = await getImage(repository, assetId)
    expect(storedNow).toBeDefined()
    expect(storedNow?.type).toBe('image/png')
    expect(await readBlobBytes(storedNow!)).toEqual(Array.from(TINY_PNG_BYTES))
    repository.close()

    const reopened = openRepository()
    const restoredCanvas = await reopened.getCanvas(snapshot.canvas.id)
    expect(restoredCanvas?.nodes).toContainEqual(imageNode)

    const restoredBlob = await getImage(reopened, assetId)
    expect(restoredBlob).toBeDefined()
    expect(restoredBlob?.type).toBe('image/png')
    expect(restoredBlob?.size).toBe(TINY_PNG_BYTES.byteLength)
    expect(await readBlobBytes(restoredBlob!)).toEqual(Array.from(TINY_PNG_BYTES))
  })

  test('preserva o Blob ao excluir duplicata compartilhada, remove na última referência e regrava ao desfazer', async () => {
    const repository = openRepository()
    const snapshot = await createInitialCanvas(repository)
    const assetId = crypto.randomUUID()
    const pngBlob = createTinyPngBlob()

    const originalNode = createImageNode(snapshot.canvas.id, {
      title: 'Croqui original',
      assetId,
      pixelWidth: 1,
      pixelHeight: 1,
      detailsVisible: false,
    })
    const duplicateNode = createImageNode(snapshot.canvas.id, {
      title: 'Croqui duplicado',
      assetId,
      pixelWidth: 1,
      pixelHeight: 1,
      detailsVisible: true,
    })

    // Salva duas referências compartilhando o mesmo assetId
    stageImage(repository, assetId, pngBlob)
    await repository.saveCanvas({ ...snapshot, nodes: [originalNode, duplicateNode] })
    expect(await getImage(repository, assetId)).toBeDefined()

    // Exclui apenas a duplicata: o arquivo precisa continuar disponível para o cartão restante
    await repository.saveCanvas({ ...snapshot, nodes: [originalNode] })
    const afterFirstDelete = await getImage(repository, assetId)
    expect(afterFirstDelete).toBeDefined()
    expect(await readBlobBytes(afterFirstDelete!)).toEqual(Array.from(TINY_PNG_BYTES))

    // Exclui a última referência: o arquivo sem referências deve ser limpo
    await repository.saveCanvas({ ...snapshot, nodes: [] })
    // A sessão de edição ainda deve conseguir desfazer sem pedir o arquivo novamente.
    expect(await getImage(repository, assetId)).toBeDefined()

    const reopenedAfterDelete = openRepository()
    expect((await reopenedAfterDelete.getCanvas(snapshot.canvas.id))?.nodes).toEqual([])
    expect(await getImage(reopenedAfterDelete, assetId)).toBeUndefined()

    reopenedAfterDelete.close()
    await repository.saveCanvas({ ...snapshot, nodes: [originalNode] })
    repository.close()

    const reopenedAfterUndo = openRepository()
    expect((await reopenedAfterUndo.getCanvas(snapshot.canvas.id))?.nodes).toContainEqual(originalNode)
    const restoredAfterUndo = await getImage(reopenedAfterUndo, assetId)
    expect(restoredAfterUndo).toBeDefined()
    expect(restoredAfterUndo?.type).toBe('image/png')
    expect(await readBlobBytes(restoredAfterUndo!)).toEqual(Array.from(TINY_PNG_BYTES))
  })

  test('rejeita salvamento quando o cartão referencia um assetId ausente e preserva o snapshot anterior', async () => {
    const repository = openRepository()
    const snapshot = await createInitialCanvas(repository)
    const existingNote = createTextNode(snapshot.canvas.id, 'Nota preservada')
    const validSnapshot: CanvasSnapshot = { ...snapshot, nodes: [existingNote] }
    await repository.saveCanvas(validSnapshot)

    const missingAssetId = crypto.randomUUID()
    const brokenImageNode = createImageNode(snapshot.canvas.id, {
      title: 'Imagem sem arquivo',
      assetId: missingAssetId,
      pixelWidth: 1,
      pixelHeight: 1,
    })

    await expect(
      repository.saveCanvas({ ...validSnapshot, nodes: [existingNote, brokenImageNode] }),
    ).rejects.toThrow()

    expect(await repository.getCanvas(snapshot.canvas.id)).toEqual(validSnapshot)
    expect(await getImage(repository, missingAssetId)).toBeUndefined()
    repository.close()

    const reopened = openRepository()
    expect(await reopened.getCanvas(snapshot.canvas.id)).toEqual(validSnapshot)
    expect(await getImage(reopened, missingAssetId)).toBeUndefined()
  })

  test('reverte toda a transação quando há falha de cota ao gravar o cartão, sem deixar Blob órfão', async () => {
    const repository = openRepository()
    const snapshot = await createInitialCanvas(repository)
    const existingNote = createTextNode(snapshot.canvas.id, 'Estado íntegro')
    const beforeSnapshot: CanvasSnapshot = { ...snapshot, nodes: [existingNote] }
    await repository.saveCanvas(beforeSnapshot)

    const assetId = crypto.randomUUID()
    const imageNode = createImageNode(snapshot.canvas.id, {
      title: 'Imagem em transação com falha',
      assetId,
      pixelWidth: 1,
      pixelHeight: 1,
    })

    const db = getRepositoryDatabase(repository)
    const failOnImageNodeCreate = (_primaryKey: unknown, obj: NodeRecord) => {
      if (obj.id === imageNode.id) {
        throw createQuotaError()
      }
    }

    stageImage(repository, assetId, createTinyPngBlob())
    db.nodes.hook('creating', failOnImageNodeCreate)
    try {
      await expect(
        repository.saveCanvas({ ...beforeSnapshot, nodes: [existingNote, imageNode] }),
      ).rejects.toThrow()
    } finally {
      db.nodes.hook('creating').unsubscribe(failOnImageNodeCreate)
    }

    expect(await repository.getCanvas(snapshot.canvas.id)).toEqual(beforeSnapshot)
    repository.close()

    // Reabre em nova instância para confirmar que nenhum Blob ou cartão parcial foi gravado no banco
    const reopened = openRepository()
    expect(await reopened.getCanvas(snapshot.canvas.id)).toEqual(beforeSnapshot)
    expect(await getImage(reopened, assetId)).toBeUndefined()
  })

  test('reverte toda a transação quando há falha de cota ao gravar o binário, sem gravar o cartão', async () => {
    const repository = openRepository()
    const snapshot = await createInitialCanvas(repository)
    const existingNote = createTextNode(snapshot.canvas.id, 'Estado antes da cota')
    const beforeSnapshot: CanvasSnapshot = { ...snapshot, nodes: [existingNote] }
    await repository.saveCanvas(beforeSnapshot)

    const assetId = crypto.randomUUID()
    const imageNode = createImageNode(snapshot.canvas.id, {
      title: 'Imagem bloqueada por cota',
      assetId,
      pixelWidth: 1,
      pixelHeight: 1,
    })

    const db = getRepositoryDatabase(repository)
    const assetTables = db.tables.filter((table) => !BASE_TABLE_NAMES.has(table.name))
    const targetTables = assetTables.length > 0 ? assetTables : [db.nodes]

    const failOnQuota = () => {
      throw createQuotaError()
    }

    stageImage(repository, assetId, createTinyPngBlob())
    for (const table of targetTables) {
      table.hook('creating', failOnQuota)
    }
    try {
      await expect(
        repository.saveCanvas({ ...beforeSnapshot, nodes: [existingNote, imageNode] }),
      ).rejects.toThrow()
    } finally {
      for (const table of targetTables) {
        table.hook('creating').unsubscribe(failOnQuota)
      }
    }

    expect(await repository.getCanvas(snapshot.canvas.id)).toEqual(beforeSnapshot)
    repository.close()

    const reopened = openRepository()
    expect(await reopened.getCanvas(snapshot.canvas.id)).toEqual(beforeSnapshot)
    expect(await getImage(reopened, assetId)).toBeUndefined()
  })
})
