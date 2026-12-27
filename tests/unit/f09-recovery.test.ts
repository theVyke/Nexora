import { cleanup, render, within } from '@testing-library/react'
import Dexie from 'dexie'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  type WorkspaceBackup,
} from '@/core/domain/backup'
import {
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type RichText,
} from '@/core/domain/canvas'
import { RichTextView } from '@/features/board/richText'
import { isSafeNoteLink } from '@/features/tools/markdown'
import {
  DexieRepository,
  NexoraDatabase,
  openNexoraRepository,
} from '@/infrastructure/database/dexie/dexie-repository'

let databaseName: string
let extraDatabaseNames: string[]
let openRepositories: DexieRepository[]
let openDatabases: Dexie[]

beforeEach(() => {
  databaseName = `nexora-f09-recovery-${crypto.randomUUID()}`
  extraDatabaseNames = []
  openRepositories = []
  openDatabases = []
})

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()

  for (const repository of openRepositories) {
    repository.close()
  }
  for (const db of openDatabases) {
    db.close()
  }

  await Dexie.delete(databaseName)
  for (const extraName of extraDatabaseNames) {
    await Dexie.delete(extraName)
  }
})

function openRepository(name = databaseName): DexieRepository {
  const repository = new DexieRepository({ databaseName: name })
  openRepositories.push(repository)
  return repository
}

function trackDatabase<T extends Dexie>(db: T): T {
  openDatabases.push(db)
  return db
}

function createAuxiliaryDatabaseName(suffix: string): string {
  const name = `${databaseName}-${suffix}`
  extraDatabaseNames.push(name)
  return name
}

function getRepositoryDatabase(repository: DexieRepository): NexoraDatabase {
  const db = (repository as unknown as { database?: NexoraDatabase }).database
  if (!db) {
    throw new Error('Instância interna NexoraDatabase não encontrada no DexieRepository.')
  }
  return db
}

function createQuotaError(): DOMException {
  return new DOMException('Cota de armazenamento local excedida.', 'QuotaExceededError')
}

async function expectQuotaFailure(operation: Promise<unknown>): Promise<void> {
  let caught: unknown
  try {
    await operation
  } catch (error) {
    caught = error
  }

  expect(caught).toBeDefined()
  const err = caught as {
    name?: string
    message?: string
    inner?: { name?: string }
    failures?: Array<{ name?: string; message?: string }>
  }
  const matchesQuota =
    err.name === 'QuotaExceededError' ||
    err.inner?.name === 'QuotaExceededError' ||
    Boolean(err.failures?.some((failure) => failure.name === 'QuotaExceededError')) ||
    /QuotaExceededError|Cota de armazenamento/i.test(err.message ?? '')

  expect(matchesQuota).toBe(true)
}

function createTextNode(
  canvasId: string,
  title: string,
  options: {
    id?: string
    content?: RichText
    groupId?: string
    x?: number
    y?: number
  } = {},
): NodeRecord {
  const stamp = Date.now()
  return {
    id: options.id ?? crypto.randomUUID(),
    canvasId,
    ...(options.groupId !== undefined ? { groupId: options.groupId } : {}),
    type: 'text',
    position: { x: options.x ?? 80, y: options.y ?? 60 },
    width: 280,
    height: 150,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: {
      title,
      content: options.content ?? richTextDocument(title),
      presentation: 'note',
    },
  }
}

function createGroup(canvasId: string, name: string, id = crypto.randomUUID()): GroupRecord {
  const stamp = Date.now()
  return {
    id,
    canvasId,
    name,
    color: '#5b6ee1',
    fillOpacity: 0.14,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
  }
}

function createEdge(canvasId: string, source: string, target: string, label: string): EdgeRecord {
  const stamp = Date.now()
  return {
    id: crypto.randomUUID(),
    canvasId,
    source,
    target,
    label,
    path: 'orthogonal',
    direction: 'forward',
    color: '#7c8aff',
    createdAt: stamp,
    updatedAt: stamp,
  }
}

async function seedRichWorkspace(repository: DexieRepository, workspaceName = 'Projeto Base') {
  const { workspace, canvas } = await repository.createWorkspace(workspaceName, 'Mapa Principal')
  const { canvas: childCanvas } = await repository.createSubcanvas(canvas.id, 'Detalhes Técnicos', {
    x: 420,
    y: 120,
  })
  const baseSnapshot = await repository.getCanvas(canvas.id)
  if (!baseSnapshot) {
    throw new Error('Canvas raiz não encontrado após criação do projeto.')
  }

  const group = createGroup(canvas.id, 'Núcleo de Pesquisa')
  const noteA = createTextNode(canvas.id, 'Hipótese inicial', {
    groupId: group.id,
    x: 60,
    y: 80,
  })
  const noteB = createTextNode(canvas.id, 'Evidência coletada', {
    groupId: group.id,
    x: 380,
    y: 260,
  })
  const edge = createEdge(canvas.id, noteA.id, noteB.id, 'sustenta')

  const validSnapshot: CanvasSnapshot = {
    ...baseSnapshot,
    canvas: {
      ...baseSnapshot.canvas,
      viewport: { x: -120, y: 45, zoom: 1.15 },
    },
    nodes: [...baseSnapshot.nodes, noteA, noteB],
    edges: [edge],
    groups: [group],
  }

  await repository.saveCanvas(validSnapshot)
  await repository.saveTags(
    workspace.id,
    [{ id: 'tag-revisao', name: 'Revisão', color: '#4f46e5' }],
    canvas.id,
    ['tag-revisao'],
  )

  const latestWorkspace = await repository.getWorkspace(workspace.id)
  const latestSnapshot = await repository.getCanvas(canvas.id)
  if (!latestWorkspace || !latestSnapshot) {
    throw new Error('Falha ao confirmar estado inicial persistido.')
  }

  return {
    workspace: latestWorkspace,
    canvas: latestSnapshot.canvas,
    childCanvas,
    snapshot: latestSnapshot,
    group,
    noteA,
    noteB,
    edge,
  }
}

class LegacyV1Database extends Dexie {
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
  }
}

class FailingV3MigrationDatabase extends NexoraDatabase {
  constructor(name: string) {
    super(name)
    this.version(3)
      .stores({
        workspaces: 'id',
        canvases: 'id, workspaceId, parentCanvasId',
        nodes: 'id, canvasId, [canvasId+groupId]',
        edges: 'id, canvasId',
        groups: 'id, canvasId',
        metadata: 'key',
        assets: 'id',
      })
      .upgrade(async (tx) => {
        await tx.table('workspaces').toCollection().modify({ name: 'Estado corrompido na v3' })
        await tx.table('nodes').clear()
        throw new Error('Falha simulada durante migração para a versão 3.')
      })
  }
}

class FutureV3Database extends NexoraDatabase {
  constructor(name: string) {
    super(name)
    this.version(3).stores({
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

describe('F09.3 — Migração Dexie, rollback e compatibilidade de versão', () => {
  it('migra uma base real da versão 1 para a versão 2 preservando projetos, canvases, nós e conexões', async () => {
    const stamp = 1_700_000_000_000
    const workspaceId = crypto.randomUUID()
    const canvasId = crypto.randomUUID()
    const noteA = createTextNode(canvasId, 'Nota legada A', { x: 40, y: 40 })
    const noteB = createTextNode(canvasId, 'Nota legada B', { x: 340, y: 40 })
    const edge = createEdge(canvasId, noteA.id, noteB.id, 'antecede')

    const legacyDb = trackDatabase(new LegacyV1Database(databaseName))
    await legacyDb.open()
    await legacyDb.table('workspaces').add({
      id: workspaceId,
      name: 'Arquivo Legado v1',
      description: 'Base anterior à tabela de assets',
      createdAt: stamp,
      updatedAt: stamp,
    })
    await legacyDb.table('canvases').add({
      id: canvasId,
      workspaceId,
      parentCanvasId: null,
      name: 'Quadro v1',
      description: '',
      viewport: { x: -30, y: 20, zoom: 1.25 },
      createdAt: stamp,
      updatedAt: stamp,
    })
    await legacyDb.table('nodes').bulkAdd([noteA, noteB])
    await legacyDb.table('edges').add(edge)
    expect(legacyDb.verno).toBe(1)
    legacyDb.close()

    const repository = await openNexoraRepository({ demo: false, databaseName })
    openRepositories.push(repository as DexieRepository)

    const upgradedDb = getRepositoryDatabase(repository as DexieRepository)
    expect(upgradedDb.verno).toBe(2)

    const workspaces = await repository.listWorkspaces()
    expect(workspaces).toHaveLength(1)
    expect(workspaces[0]?.name).toBe('Arquivo Legado v1')

    const restoredCanvas = await repository.getCanvas(canvasId)
    expect(restoredCanvas?.canvas.viewport).toEqual({ x: -30, y: 20, zoom: 1.25 })
    expect(restoredCanvas?.nodes).toEqual(expect.arrayContaining([noteA, noteB]))
    expect(restoredCanvas?.edges).toEqual([edge])
  })

  it('reverte alterações parciais quando uma migração falha e mantém a última versão válida recuperável', async () => {
    const initialRepo = openRepository()
    const seeded = await seedRichWorkspace(initialRepo, 'Diário de Campo')
    initialRepo.close()

    const failingDb = trackDatabase(new FailingV3MigrationDatabase(databaseName))
    await expect(failingDb.open()).rejects.toThrow()
    failingDb.close()

    const recoveredRepo = await openNexoraRepository({ demo: false, databaseName })
    openRepositories.push(recoveredRepo as DexieRepository)

    const recoveredDb = getRepositoryDatabase(recoveredRepo as DexieRepository)
    expect(recoveredDb.verno).toBe(2)

    const restoredWorkspace = await recoveredRepo.getWorkspace(seeded.workspace.id)
    expect(restoredWorkspace).toEqual(seeded.workspace)

    const restoredCanvas = await recoveredRepo.getCanvas(seeded.canvas.id)
    expect(restoredCanvas).toEqual(seeded.snapshot)
  })

  it('rejeita abertura de banco em versão superior sem apagar ou corromper os dados já salvos', async () => {
    const initialRepo = openRepository()
    const seeded = await seedRichWorkspace(initialRepo, 'Projeto Futuro')
    initialRepo.close()

    const futureDb = trackDatabase(new FutureV3Database(databaseName))
    await futureDb.open()
    expect(futureDb.verno).toBe(3)
    futureDb.close()

    await expect(openNexoraRepository({ demo: false, databaseName })).rejects.toThrow()

    const inspectFutureDb = trackDatabase(new FutureV3Database(databaseName))
    await inspectFutureDb.open()
    expect(inspectFutureDb.verno).toBe(3)
    expect(await inspectFutureDb.workspaces.get(seeded.workspace.id)).toEqual(seeded.workspace)
    expect(await inspectFutureDb.nodes.where('canvasId').equals(seeded.canvas.id).count()).toBe(
      seeded.snapshot.nodes.length,
    )
    inspectFutureDb.close()
  })
})

describe('F09.3 — Falhas de leitura e escrita com recuperação da última versão válida', () => {
  it('reverte saveCanvas em falha de escrita no meio da transação e permite salvar normalmente depois', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Pesquisa Clínica')

    const thirdNote = createTextNode(seeded.canvas.id, 'Nova hipótese', { x: 640, y: 200 })
    const brokenEdge = createEdge(seeded.canvas.id, seeded.noteB.id, thirdNote.id, 'contradiz')

    const db = getRepositoryDatabase(repository)
    const failEdgeWrite = () => {
      throw new Error('Falha simulada de escrita em conexões.')
    }

    db.edges.hook('creating', failEdgeWrite)
    try {
      await expect(
        repository.saveCanvas({
          ...seeded.snapshot,
          nodes: [...seeded.snapshot.nodes, thirdNote],
          edges: [...seeded.snapshot.edges, brokenEdge],
        }),
      ).rejects.toThrow(/Falha simulada de escrita/i)
    } finally {
      db.edges.hook('creating').unsubscribe(failEdgeWrite)
    }

    expect(await repository.getCanvas(seeded.canvas.id)).toEqual(seeded.snapshot)
    repository.close()

    const reopened = openRepository()
    expect(await reopened.getCanvas(seeded.canvas.id)).toEqual(seeded.snapshot)

    const recoveredSnapshot: CanvasSnapshot = {
      ...seeded.snapshot,
      nodes: [...seeded.snapshot.nodes, thirdNote],
      edges: [...seeded.snapshot.edges, brokenEdge],
    }
    await reopened.saveCanvas(recoveredSnapshot)
    // Dexie returns equal index keys in primary-key order, independent of insertion.
    const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    expect(await reopened.getCanvas(seeded.canvas.id)).toEqual({
      ...recoveredSnapshot,
      nodes: [...recoveredSnapshot.nodes].sort(byId),
      edges: [...recoveredSnapshot.edges].sort(byId),
    })
  })

  it('reverte renameCanvas quando a atualização dos cartões vinculados falha no meio da transação', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Atlas Territorial')

    const db = getRepositoryDatabase(repository)
    const failNodeUpdate = () => {
      throw new Error('Falha simulada ao sincronizar cartão de subcanvas.')
    }

    db.nodes.hook('updating', failNodeUpdate)
    try {
      await expect(repository.renameCanvas(seeded.childCanvas.id, 'Nome Interrompido')).rejects.toThrow(
        /Falha simulada ao sincronizar/i,
      )
    } finally {
      db.nodes.hook('updating').unsubscribe(failNodeUpdate)
    }

    repository.close()

    const reopened = openRepository()
    const canvases = await reopened.listCanvases(seeded.workspace.id)
    expect(canvases.find((item) => item.id === seeded.childCanvas.id)?.name).toBe('Detalhes Técnicos')
    const rootAfterRollback = await reopened.getCanvas(seeded.canvas.id)
    const subcanvasCard = rootAfterRollback?.nodes.find(
      (node) => node.type === 'subcanvas' && node.data.targetCanvasId === seeded.childCanvas.id,
    )
    expect(subcanvasCard?.type === 'subcanvas' && subcanvasCard.data.title).toBe('Detalhes Técnicos')
  })

  it('propaga falha transitória de leitura sem corromper os dados e recupera na tentativa seguinte', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Caderno de Arquitetura')

    const db = getRepositoryDatabase(repository)
    const getSpy = vi
      .spyOn(db.canvases, 'get')
      .mockRejectedValueOnce(new DOMException('Erro transitório de leitura no IndexedDB.', 'UnknownError'))

    await expect(repository.getCanvas(seeded.canvas.id)).rejects.toThrow(/Erro transitório de leitura/i)
    expect(getSpy).toHaveBeenCalledTimes(1)

    const recovered = await repository.getCanvas(seeded.canvas.id)
    expect(recovered).toEqual(seeded.snapshot)
  })

  it('isola falha de leitura por registro corrompido em um projeto sem comprometer outro projeto válido', async () => {
    const repository = openRepository()
    const projectA = await seedRichWorkspace(repository, 'Projeto Corrompido')
    const projectB = await seedRichWorkspace(repository, 'Projeto Saudável')

    const db = getRepositoryDatabase(repository)
    await db.nodes.update(projectA.noteA.id, {
      width: -50,
    })

    await expect(repository.getCanvas(projectA.canvas.id)).rejects.toThrow()
    // Registro bruto permanece preservado para inspeção/recuperação, sem limpeza silenciosa
    expect((await db.nodes.get(projectA.noteA.id))?.width).toBe(-50)

    expect(await repository.getCanvas(projectB.canvas.id)).toEqual(projectB.snapshot)
  })
})

describe('F09.3 — Importação rejeitada e rollback por cota preservam a versão anterior', () => {
  it('rejeita backups malformados, com versão incompatível, tags inválidas ou ciclos mantendo a base existente intacta', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Base Protegida')
    const validExport = await repository.exportWorkspace(seeded.workspace.id)

    const cloneBackup = () => JSON.parse(validExport) as WorkspaceBackup

    const invalidPayloads: Array<[string, string]> = []

    invalidPayloads.push(['JSON truncado', validExport.slice(0, 95)])

    const wrongFormat = cloneBackup() as unknown as Record<string, unknown>
    wrongFormat.format = 'outro-formato'
    invalidPayloads.push(['formato desconhecido', JSON.stringify(wrongFormat)])

    const futureVersion = cloneBackup() as unknown as Record<string, unknown>
    futureVersion.schemaVersion = 2
    invalidPayloads.push(['versão futura não suportada', JSON.stringify(futureVersion)])

    const missingTag = cloneBackup()
    missingTag.canvases[0]!.canvas.tagIds = ['tag-fantasma']
    invalidPayloads.push(['tag inexistente referenciada no canvas', JSON.stringify(missingTag)])

    const cyclicHierarchy = cloneBackup()
    const rootEntry = cyclicHierarchy.canvases.find((entry) => entry.canvas.parentCanvasId === null)!
    const childEntry = cyclicHierarchy.canvases.find((entry) => entry.canvas.parentCanvasId !== null)!
    rootEntry.canvas.parentCanvasId = childEntry.canvas.id
    invalidPayloads.push(['ciclo na hierarquia de canvases', JSON.stringify(cyclicHierarchy)])

    const forbiddenNode = cloneBackup()
    const canvasWithText = forbiddenNode.canvases.find((entry) =>
      entry.nodes.some((node) => node.type === 'text'),
    )!
    const firstText = canvasWithText.nodes.find((node) => node.type === 'text')!
    if (firstText.type === 'text') {
      firstText.data.content = {
        type: 'doc',
        content: [{ type: 'iframe', attrs: { src: '/interno' } }],
      }
    }
    invalidPayloads.push(['nó iframe proibido no texto rico', JSON.stringify(forbiddenNode)])

    for (const [label, payload] of invalidPayloads) {
      await expect(repository.importWorkspace(payload), `Deveria rejeitar: ${label}`).rejects.toThrow()
    }

    repository.close()

    const reopened = openRepository()
    expect(await reopened.listWorkspaces()).toEqual([seeded.workspace])
    expect(await reopened.getCanvas(seeded.canvas.id)).toEqual(seeded.snapshot)
  })

  it('reverte toda a importação quando ocorre QuotaExceededError na gravação e preserva o projeto anterior', async () => {
    const repository = openRepository()
    const existing = await seedRichWorkspace(repository, 'Projeto Existente')
    const backupJson = await repository.exportWorkspace(existing.workspace.id)

    const db = getRepositoryDatabase(repository)
    const failWithQuotaOnEdges = () => {
      throw createQuotaError()
    }

    db.edges.hook('creating', failWithQuotaOnEdges)
    try {
      await expectQuotaFailure(repository.importWorkspace(backupJson))
    } finally {
      db.edges.hook('creating').unsubscribe(failWithQuotaOnEdges)
    }

    repository.close()

    const reopened = openRepository()
    const workspaces = await reopened.listWorkspaces()
    expect(workspaces).toEqual([existing.workspace])
    expect(await reopened.listCanvases(existing.workspace.id)).toHaveLength(2)
    expect(await reopened.getCanvas(existing.canvas.id)).toEqual(existing.snapshot)
  })

  it('reverte atualização de canvas em QuotaExceededError preservando a versão válida anterior', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Projeto com Cota')

    const updatedGroup = createGroup(seeded.canvas.id, 'Segundo Grupo')
    const updatedNote = createTextNode(seeded.canvas.id, 'Nota da v2', {
      groupId: updatedGroup.id,
      x: 520,
      y: 340,
    })

    const db = getRepositoryDatabase(repository)
    const failWithQuotaOnGroups = () => {
      throw createQuotaError()
    }

    db.groups.hook('creating', failWithQuotaOnGroups)
    try {
      await expectQuotaFailure(
        repository.saveCanvas({
          ...seeded.snapshot,
          canvas: {
            ...seeded.snapshot.canvas,
            viewport: { x: 400, y: -300, zoom: 0.75 },
          },
          nodes: [...seeded.snapshot.nodes, updatedNote],
          groups: [...seeded.snapshot.groups, updatedGroup],
        }),
      )
    } finally {
      db.groups.hook('creating').unsubscribe(failWithQuotaOnGroups)
    }

    repository.close()

    const reopened = openRepository()
    expect(await reopened.getCanvas(seeded.canvas.id)).toEqual(seeded.snapshot)
  })
})

describe('F09.3 — Revisão de conteúdo importado e links externos', () => {
  it('preserva links externos seguros no ciclo completo de exportação, importação e renderização isolada', async () => {
    const sourceRepo = openRepository()
    const { workspace, canvas } = await sourceRepo.createWorkspace('Referências Externas', 'Fontes')
    const baseSnapshot = await sourceRepo.getCanvas(canvas.id)
    if (!baseSnapshot) {
      throw new Error('Canvas inicial não encontrado.')
    }

    const externalLinksDoc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Documentação ' },
            {
              type: 'text',
              text: 'oficial HTTPS',
              marks: [{ type: 'link', attrs: { href: 'https://nexora.exemplo.org/guia?versao=2#inicio' } }],
            },
            { type: 'text', text: ', espelho ' },
            {
              type: 'text',
              text: 'HTTP',
              marks: [{ type: 'link', attrs: { href: 'http://arquivo.exemplo.org/notas' } }],
            },
            { type: 'text', text: ' e contato ' },
            {
              type: 'text',
              text: 'por e-mail',
              marks: [{ type: 'link', attrs: { href: 'mailto:pesquisa@exemplo.org' } }],
            },
          ],
        },
      ],
    }

    const noteWithLinks = createTextNode(canvas.id, 'Fontes verificadas', {
      content: externalLinksDoc,
    })
    await sourceRepo.saveCanvas({ ...baseSnapshot, nodes: [noteWithLinks] })

    const exportedJson = await sourceRepo.exportWorkspace(workspace.id)
    expect(parseWorkspaceBackup(exportedJson).format).toBe(BACKUP_FORMAT)
    expect(parseWorkspaceBackup(exportedJson).schemaVersion).toBe(BACKUP_SCHEMA_VERSION)

    const cleanDbName = createAuxiliaryDatabaseName('clean-import')
    const targetRepo = openRepository(cleanDbName)
    const importedWorkspace = await targetRepo.importWorkspace(exportedJson)
    const importedCanvases = await targetRepo.listCanvases(importedWorkspace.id)
    const importedSnapshot = await targetRepo.getCanvas(importedCanvases[0]!.id)
    const importedNote = importedSnapshot?.nodes[0]

    expect(importedNote?.type).toBe('text')
    if (importedNote?.type !== 'text') return

    const { container } = render(createElement(RichTextView, { document: importedNote.data.content }))
    const view = within(container)

    const httpsLink = view.getByRole('link', { name: 'oficial HTTPS' })
    expect(httpsLink).toHaveAttribute('href', 'https://nexora.exemplo.org/guia?versao=2#inicio')
    expect(httpsLink).toHaveAttribute('target', '_blank')
    expect(httpsLink).toHaveAttribute('rel', 'noopener noreferrer')

    const httpLink = view.getByRole('link', { name: 'HTTP' })
    expect(httpLink).toHaveAttribute('href', 'http://arquivo.exemplo.org/notas')
    expect(httpLink).toHaveAttribute('target', '_blank')
    expect(httpLink).toHaveAttribute('rel', 'noopener noreferrer')

    const mailtoLink = view.getByRole('link', { name: 'por e-mail' })
    expect(mailtoLink).toHaveAttribute('href', 'mailto:pesquisa@exemplo.org')
    expect(mailtoLink).toHaveAttribute('target', '_blank')
    expect(mailtoLink).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('rejeita links perigosos no backup importado e neutraliza esquemas inseguros na renderização', async () => {
    const repository = openRepository()
    const seeded = await seedRichWorkspace(repository, 'Filtro de Links')
    const validExport = await repository.exportWorkspace(seeded.workspace.id)

    const dangerousBackupHrefs = [
      'javascript:alert(1)',
      '  JaVa\tScRiPt:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///C:/Windows/win.ini',
    ]

    for (const badHref of dangerousBackupHrefs) {
      const tampered = JSON.parse(validExport) as WorkspaceBackup
      const canvasWithText = tampered.canvases.find((entry) =>
        entry.nodes.some((node) => node.type === 'text'),
      )!
      const textNode = canvasWithText.nodes.find((node) => node.type === 'text')!
      if (textNode.type === 'text') {
        textNode.data.content = {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Link malicioso',
                  marks: [{ type: 'link', attrs: { href: badHref } }],
                },
              ],
            },
          ],
        }
      }

      await expect(
        repository.importWorkspace(JSON.stringify(tampered)),
        `Backup com href inseguro deveria falhar: ${badHref}`,
      ).rejects.toThrow(/Link inseguro/i)
    }

    expect(await repository.listWorkspaces()).toEqual([seeded.workspace])

    // Mesmo que um documento em memória tente renderizar esquemas bloqueados ou protocol-relative,
    // RichTextView não pode produzir âncoras clicáveis.
    const unsafeRenderHrefs = [
      ...dangerousBackupHrefs,
      'blob:https://nexora.exemplo.org/objeto',
      'about:blank',
      '//externo.exemplo.org/phishing',
      'ftp://servidor.exemplo.org/arquivo',
    ]

    for (const href of unsafeRenderHrefs) {
      expect(isSafeNoteLink(href)).toBe(false)
    }

    const mixedDocument: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: unsafeRenderHrefs.map((href, index) => ({
            type: 'text',
            text: `item-${index}`,
            marks: [{ type: 'link', attrs: { href } }],
          })),
        },
      ],
    }

    const { container } = render(createElement(RichTextView, { document: mixedDocument }))
    expect(container.querySelectorAll('a')).toHaveLength(0)
    expect(container.textContent).toContain('item-0')
    expect(container.textContent).toContain(`item-${unsafeRenderHrefs.length - 1}`)
  })
})
