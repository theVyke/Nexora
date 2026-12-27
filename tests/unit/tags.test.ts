import { afterEach, describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
  type WorkspaceBackup,
} from '../../src/core/domain/backup'
import {
  canvasSchema,
  normalizeTagName,
  richTextDocument,
  workspaceSchema,
  type CanvasSnapshot,
  type WorkspaceRecord,
} from '../../src/core/domain/canvas'
import { DexieRepository } from '../../src/infrastructure/database/dexie/dexie-repository'

const openRepositories: DexieRepository[] = []

function createRepository() {
  const repository = new DexieRepository({
    databaseName: `nexora-tags-test-${crypto.randomUUID()}`,
  })
  openRepositories.push(repository)
  return repository
}

afterEach(() => {
  while (openRepositories.length > 0) {
    openRepositories.pop()?.close()
  }
})

describe('Tags — contrato de domínio', () => {
  it('valida nomes únicos normalizados, cores e IDs de tags sem vazar tags no canvas', () => {
    expect(normalizeTagName('  Pesquisa   Inicial ')).toBe('pesquisa inicial')

    const validWorkspace = workspaceSchema.parse({
      id: 'ws-1',
      name: 'Atlas',
      description: '',
      tags: [
        { id: 'tag-1', name: '  Pesquisa  ', color: '#4f46e5' },
        { id: 'tag-2', name: 'Referência', color: '#059669' },
      ],
      createdAt: 1,
      updatedAt: 1,
    })
    expect(validWorkspace.tags?.[0]?.name).toBe('Pesquisa')

    expect(() =>
      workspaceSchema.parse({
        id: 'ws-1',
        name: 'Atlas',
        description: '',
        tags: [
          { id: 'tag-1', name: 'Pesquisa', color: '#4f46e5' },
          { id: 'tag-2', name: '  pesquisa  ', color: '#059669' },
        ],
        createdAt: 1,
        updatedAt: 1,
      }),
    ).toThrow()

    expect(() =>
      workspaceSchema.parse({
        id: 'ws-1',
        name: 'Atlas',
        description: '',
        tags: [
          { id: 'tag-1', name: 'Pesquisa', color: '#4f46e5' },
          { id: 'tag-1', name: 'Outra', color: '#059669' },
        ],
        createdAt: 1,
        updatedAt: 1,
      }),
    ).toThrow()

    const parsedCanvas = canvasSchema.parse({
      id: 'cv-1',
      workspaceId: 'ws-1',
      parentCanvasId: null,
      name: 'Início',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      tagIds: ['tag-1'],
      tags: [{ id: 'tag-1', name: 'Vazamento', color: '#4f46e5' }],
      createdAt: 1,
      updatedAt: 1,
    })
    expect('tags' in parsedCanvas).toBe(false)
    expect(parsedCanvas.tagIds).toEqual(['tag-1'])

    expect(() =>
      canvasSchema.parse({
        id: 'cv-1',
        workspaceId: 'ws-1',
        parentCanvasId: null,
        name: 'Início',
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        tagIds: ['tag-1', 'tag-1'],
        createdAt: 1,
        updatedAt: 1,
      }),
    ).toThrow()
  })
})

describe('Tags — repositório Dexie e integridade transacional', () => {
  it('atualiza vocabulário e canvas ativo e remove tags obsoletas de todos os canvases do projeto', async () => {
    const repository = createRepository()
    const { workspace, canvas: rootA } = await repository.createWorkspace('Atlas', 'Início')
    const rootB = await repository.createRootCanvas(workspace.id, 'Mapa')
    const { canvas: childA } = await repository.createSubcanvas(rootA.id, 'Detalhe', { x: 120, y: 80 })

    const tagUrgente = { id: 'tag-urgente', name: 'Urgente', color: '#dc2626' }
    const tagIdeia = { id: 'tag-ideia', name: 'Ideia', color: '#2563eb' }
    const tagArquivo = { id: 'tag-arquivo', name: 'Arquivo', color: '#059669' }

    await repository.saveTags(workspace.id, [tagUrgente, tagIdeia, tagArquivo], rootA.id, [
      tagUrgente.id,
      tagIdeia.id,
    ])
    await repository.saveTags(workspace.id, [tagUrgente, tagIdeia, tagArquivo], rootB.id, [
      tagUrgente.id,
      tagArquivo.id,
    ])
    await repository.saveTags(workspace.id, [tagUrgente, tagIdeia, tagArquivo], childA.id, [tagUrgente.id])

    // Remove tagUrgente do vocabulário e renomeia tagIdeia
    await repository.saveTags(
      workspace.id,
      [
        { ...tagIdeia, name: 'Ideias' },
        tagArquivo,
      ],
      rootA.id,
      [tagIdeia.id],
    )

    const savedWorkspace = await repository.getWorkspace(workspace.id)
    expect(savedWorkspace?.tags).toEqual([
      { id: 'tag-ideia', name: 'Ideias', color: '#2563eb' },
      tagArquivo,
    ])

    const [savedRootA, savedRootB, savedChildA] = await Promise.all([
      repository.getCanvas(rootA.id),
      repository.getCanvas(rootB.id),
      repository.getCanvas(childA.id),
    ])
    expect(savedRootA?.canvas.tagIds).toEqual(['tag-ideia'])
    expect(savedRootB?.canvas.tagIds).toEqual(['tag-arquivo'])
    expect(savedChildA?.canvas.tagIds).toEqual([])
  })

  it('rejeita tagId inexistente ou nome duplicado sem alterar dados persistidos', async () => {
    const repository = createRepository()
    const { workspace, canvas } = await repository.createWorkspace('Pesquisa', 'Base')
    const initialTag = { id: 'tag-1', name: 'Fonte', color: '#4f46e5' }

    await repository.saveTags(workspace.id, [initialTag], canvas.id, [initialTag.id])

    await expect(
      repository.saveTags(workspace.id, [initialTag], canvas.id, ['tag-inexistente']),
    ).rejects.toThrow()

    await expect(
      repository.saveTags(
        workspace.id,
        [initialTag, { id: 'tag-2', name: '  fonte ', color: '#16a34a' }],
        canvas.id,
        [initialTag.id],
      ),
    ).rejects.toThrow()

    const persistedWorkspace = await repository.getWorkspace(workspace.id)
    const persistedCanvas = await repository.getCanvas(canvas.id)
    expect(persistedWorkspace?.tags).toEqual([initialTag])
    expect(persistedCanvas?.canvas.tagIds).toEqual([initialTag.id])
  })

  it('protege tagIds contra sobrescrita por saveCanvas obsoleto de conteúdo ou histórico', async () => {
    const repository = createRepository()
    const { workspace, canvas } = await repository.createWorkspace('Roteiro', 'Cena 1')
    const staleBeforeTags = (await repository.getCanvas(canvas.id))!

    const tagA = { id: 'tag-a', name: 'Rascunho', color: '#d97706' }
    const tagB = { id: 'tag-b', name: 'Revisado', color: '#059669' }
    await repository.saveTags(workspace.id, [tagA, tagB], canvas.id, [tagA.id])
    const staleWithOldTag = (await repository.getCanvas(canvas.id))!

    await repository.saveTags(workspace.id, [tagA, tagB], canvas.id, [tagB.id])

    const noteNode = {
      id: 'node-1',
      canvasId: canvas.id,
      type: 'text' as const,
      position: { x: 40, y: 60 },
      width: 260,
      height: 160,
      zIndex: 1,
      schemaVersion: 1 as const,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      data: {
        title: 'Nota',
        content: richTextDocument('Texto salvo depois das tags'),
        presentation: 'note' as const,
      },
    }

    // Snapshot anterior à criação das tags (tagIds: undefined)
    await repository.saveCanvas({
      ...staleBeforeTags,
      nodes: [noteNode],
    })
    const afterStaleUndefined = await repository.getCanvas(canvas.id)
    expect(afterStaleUndefined?.nodes).toHaveLength(1)
    expect(afterStaleUndefined?.canvas.tagIds).toEqual([tagB.id])

    // Snapshot de histórico com tagIds antigo ([tagA.id])
    await repository.saveCanvas({
      ...staleWithOldTag,
      nodes: [],
    })
    const afterStaleHistory = await repository.getCanvas(canvas.id)
    expect(afterStaleHistory?.nodes).toHaveLength(0)
    expect(afterStaleHistory?.canvas.tagIds).toEqual([tagB.id])

    // Limpa todas as tags e garante que snapshot antigo não as ressuscita
    await repository.saveTags(workspace.id, [tagA, tagB], canvas.id, [])
    await repository.saveCanvas(staleWithOldTag)
    const afterCleared = await repository.getCanvas(canvas.id)
    expect(afterCleared?.canvas.tagIds).toEqual([])
  })

  it('mantém separação total entre projetos diferentes', async () => {
    const repository = createRepository()
    const projectA = await repository.createWorkspace('Projeto A', 'Início')
    const projectB = await repository.createWorkspace('Projeto B', 'Início')

    const sharedTagId = 'tag-compartilhado'
    await repository.saveTags(
      projectA.workspace.id,
      [{ id: sharedTagId, name: 'Prioridade', color: '#dc2626' }],
      projectA.canvas.id,
      [sharedTagId],
    )
    await repository.saveTags(
      projectB.workspace.id,
      [{ id: sharedTagId, name: 'Prioridade', color: '#2563eb' }],
      projectB.canvas.id,
      [sharedTagId],
    )

    // Excluir a tag no Projeto A não pode afetar o Projeto B
    await repository.saveTags(projectA.workspace.id, [], projectA.canvas.id, [])

    const savedWorkspaceB = await repository.getWorkspace(projectB.workspace.id)
    const savedCanvasB = await repository.getCanvas(projectB.canvas.id)
    expect(savedWorkspaceB?.tags).toEqual([{ id: sharedTagId, name: 'Prioridade', color: '#2563eb' }])
    expect(savedCanvasB?.canvas.tagIds).toEqual([sharedTagId])

    // Tentar salvar tags de Projeto A apontando para canvas de Projeto B falha sem efeitos colaterais
    await expect(
      repository.saveTags(
        projectA.workspace.id,
        [{ id: 'tag-x', name: 'Cruzada', color: '#9333ea' }],
        projectB.canvas.id,
        ['tag-x'],
      ),
    ).rejects.toThrow()

    expect((await repository.getWorkspace(projectA.workspace.id))?.tags).toEqual([])
    expect((await repository.getCanvas(projectB.canvas.id))?.canvas.tagIds).toEqual([sharedTagId])
  })
})

describe('Tags — backup, remapeamento e compatibilidade', () => {
  it('exporta, remapeia e importa tags mantendo integridade e isolando IDs', async () => {
    const repository = createRepository()
    const { workspace, canvas: root } = await repository.createWorkspace('Arquivo Vivo', 'Raiz')
    const { canvas: sub } = await repository.createSubcanvas(root.id, 'Capítulo 1', { x: 100, y: 100 })

    const tag1 = { id: 'tag-orig-1', name: 'História', color: '#4f46e5' }
    const tag2 = { id: 'tag-orig-2', name: 'Personagens', color: '#059669' }
    await repository.saveTags(workspace.id, [tag1, tag2], root.id, [tag1.id, tag2.id])
    await repository.saveTags(workspace.id, [tag1, tag2], sub.id, [tag2.id])

    const exportedJson = await repository.exportWorkspace(workspace.id)
    const importedWorkspace = await repository.importWorkspace(exportedJson)

    expect(importedWorkspace.id).not.toBe(workspace.id)
    expect(importedWorkspace.tags).toHaveLength(2)
    expect(importedWorkspace.tags?.map((tag) => ({ name: tag.name, color: tag.color }))).toEqual([
      { name: 'História', color: '#4f46e5' },
      { name: 'Personagens', color: '#059669' },
    ])
    for (const tag of importedWorkspace.tags ?? []) {
      expect([tag1.id, tag2.id]).not.toContain(tag.id)
    }

    const importedCanvases = await repository.listCanvases(importedWorkspace.id)
    const importedRoot = importedCanvases.find((item) => item.parentCanvasId === null)!
    const importedSub = importedCanvases.find((item) => item.parentCanvasId !== null)!
    const importedTagIds = new Map(importedWorkspace.tags!.map((tag) => [tag.name, tag.id]))

    expect(importedRoot.tagIds).toEqual([
      importedTagIds.get('História'),
      importedTagIds.get('Personagens'),
    ])
    expect(importedSub.tagIds).toEqual([importedTagIds.get('Personagens')])
  })

  it('mantém compatibilidade com backups antigos sem tags ou tagIds e rejeita inconsistências', async () => {
    const legacyWorkspace: WorkspaceRecord = {
      id: 'ws-legacy',
      name: 'Legado',
      description: '',
      createdAt: 100,
      updatedAt: 100,
    }
    const legacySnapshot: CanvasSnapshot = {
      canvas: {
        id: 'cv-legacy',
        workspaceId: 'ws-legacy',
        parentCanvasId: null,
        name: 'Início',
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        createdAt: 100,
        updatedAt: 100,
      },
      nodes: [],
      edges: [],
      groups: [],
    }

    const legacyJson = serializeWorkspaceBackup(legacyWorkspace, [legacySnapshot], 200)
    const parsedLegacy = parseWorkspaceBackup(legacyJson)
    expect(parsedLegacy.workspace.tags).toBeUndefined()
    expect(parsedLegacy.canvases[0]?.canvas.tagIds).toBeUndefined()

    const remappedLegacy = remapWorkspaceBackup(parsedLegacy, 'Legado (cópia)')
    expect(remappedLegacy.workspace.tags).toBeUndefined()
    expect(remappedLegacy.canvases[0]?.canvas.tagIds).toBeUndefined()

    const repository = createRepository()
    const importedLegacy = await repository.importWorkspace(legacyJson)
    expect(importedLegacy.tags).toBeUndefined()
    const importedCanvases = await repository.listCanvases(importedLegacy.id)
    expect(importedCanvases[0]?.tagIds).toBeUndefined()

    // Rejeita backup com tagId órfão
    const orphanTagBackup: WorkspaceBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: 200,
      workspace: {
        ...legacyWorkspace,
        tags: [{ id: 'tag-1', name: 'Única', color: '#4f46e5' }],
      },
      canvases: [
        {
          ...legacySnapshot,
          canvas: {
            ...legacySnapshot.canvas,
            tagIds: ['tag-inexistente'],
          },
        },
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(orphanTagBackup))).toThrow()

    // Rejeita backup com tags vazadas no objeto de canvas
    const leakedCanvasTagsBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: 200,
      workspace: legacyWorkspace,
      canvases: [
        {
          ...legacySnapshot,
          canvas: {
            ...legacySnapshot.canvas,
            tags: [{ id: 'tag-1', name: 'Indevida', color: '#4f46e5' }],
          },
        },
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(leakedCanvasTagsBackup))).toThrow()
  })
})
