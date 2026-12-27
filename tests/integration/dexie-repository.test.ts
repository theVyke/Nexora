// @vitest-environment node
import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BACKUP_FORMAT, BACKUP_SCHEMA_VERSION, type WorkspaceBackup } from '../../src/core/domain/backup'
import type { DataRepository } from '../../src/core/repositories/data-repository'
import { demoIds, openNexoraRepository } from '../../src/infrastructure/database/dexie/dexie-repository'

let databaseName: string
let repositories: DataRepository[]

beforeEach(() => {
  databaseName = `nexora-test-${crypto.randomUUID()}`
  repositories = []
})

afterEach(async () => {
  vi.restoreAllMocks()
  for (const repository of repositories) repository.close()
  await Dexie.delete(databaseName)
})

async function open(demo = true) {
  const repository = await openNexoraRepository({ demo, databaseName })
  repositories.push(repository)
  return repository
}

async function requirePort(repository: DataRepository) {
  const port = await repository.getCanvas(demoIds.port)
  if (!port) throw new Error('Demonstração sem Porto das Brumas.')
  return port
}

describe('persistência de canvas', () => {
  test('abre uma base em branco quando a demonstração não foi solicitada', async () => {
    const repository = await open(false)
    expect(await repository.listWorkspaces()).toEqual([])
    expect(await repository.getCanvas(demoIds.port)).toBeUndefined()
  })

  test('cria dois projetos isolados com o mesmo nome de canvas raiz e reabre ambos', async () => {
    const personal = await open(false)
    const { workspace: atlas, canvas: atlasRoot } = await personal.createWorkspace('  Atlas  ', ' Início ')
    const { workspace: pesquisa, canvas: pesquisaRoot } = await personal.createWorkspace('Pesquisa', 'Início')
    expect(atlas.name).toBe('Atlas')
    expect(atlasRoot).toMatchObject({
      name: 'Início',
      workspaceId: atlas.id,
      parentCanvasId: null,
      viewport: { x: 0, y: 0, zoom: 1 },
    })
    expect(pesquisaRoot.id).not.toBe(atlasRoot.id)
    personal.close()

    const persisted = await open(false)
    expect(await persisted.listWorkspaces()).toEqual(expect.arrayContaining([atlas, pesquisa]))
    expect(await persisted.listWorkspaces()).toHaveLength(2)
    expect(await persisted.getWorkspace(demoIds.workspace)).toBeUndefined()
    expect(await persisted.listCanvases(atlas.id)).toEqual([atlasRoot])
    expect(await persisted.listCanvases(pesquisa.id)).toEqual([pesquisaRoot])
    expect(await persisted.getCanvas(atlasRoot.id)).toEqual({
      canvas: atlasRoot, nodes: [], edges: [], groups: [],
    })

    const demonstrationName = `${databaseName}-demo`
    const demonstration = await openNexoraRepository({ demo: true, databaseName: demonstrationName })
    try {
      expect(await demonstration.getWorkspace(atlas.id)).toBeUndefined()
      expect(await demonstration.listWorkspaces()).toHaveLength(1)
      expect(await demonstration.getWorkspace(demoIds.workspace)).toBeDefined()
    } finally {
      demonstration.close()
      await Dexie.delete(demonstrationName)
    }
  })

  test.each([[' \n ', 'Início'], ['Atlas', '  \t  ']])(
    'rejeita nomes em branco antes de criar registros',
    async (name, canvasName) => {
      const repository = await open(false)
      await expect(repository.createWorkspace(name, canvasName)).rejects.toThrow()
      expect(await repository.listWorkspaces()).toEqual([])
    },
  )

  test('reverte o novo workspace se o canvas raiz colidir com um ID já gravado', async () => {
    const repository = await open(false)
    const existing = await repository.createWorkspace('Atlas', 'Início')
    const attemptedId = '00000000-0000-0000-0000-000000000001'
    const ids = vi.spyOn(globalThis.crypto, 'randomUUID')
    ids.mockReturnValueOnce(attemptedId)
    ids.mockReturnValueOnce(existing.canvas.id as ReturnType<typeof crypto.randomUUID>)

    await expect(repository.createWorkspace('Pesquisa', 'Início')).rejects.toMatchObject({ name: 'ConstraintError' })
    repository.close()
    const reopened = await open(false)
    expect(await reopened.getWorkspace(attemptedId)).toBeUndefined()
    expect(await reopened.listCanvases(attemptedId)).toEqual([])
    expect(await reopened.listWorkspaces()).toEqual([existing.workspace])
    expect(await reopened.listCanvases(existing.workspace.id)).toEqual([existing.canvas])
  })

  test('rejeita vínculos e alterações de hierarquia entre projetos', async () => {
    const repository = await open(false)
    const { workspace: atlas, canvas: atlasRoot } = await repository.createWorkspace('Atlas', 'Início')
    const { workspace: pesquisa, canvas: pesquisaRoot } = await repository.createWorkspace('Pesquisa', 'Início')
    const { canvas: child } = await repository.createSubcanvas(atlasRoot.id, 'Anexos', { x: 50, y: 50 })
    const reference = await repository.linkCanvas(atlasRoot.id, child.id, { x: 100, y: 100 })
    const original = await repository.getCanvas(atlasRoot.id)
    if (!original) throw new Error('Workspace sem canvas raiz.')

    expect(child.workspaceId).toBe(atlas.id)
    expect(await repository.listCanvases(pesquisa.id)).toEqual([pesquisaRoot])
    await expect(repository.linkCanvas(atlasRoot.id, pesquisaRoot.id, { x: 0, y: 0 })).rejects.toThrow('outro projeto')
    const externalReference = { ...reference, data: { ...reference.data, targetCanvasId: pesquisaRoot.id } }
    await expect(repository.saveCanvas({
      ...original,
      nodes: original.nodes.map((node) => node.id === reference.id ? externalReference : node),
    })).rejects.toThrow('outro projeto')
    await expect(repository.saveCanvas({
      ...original,
      canvas: { ...original.canvas, workspaceId: pesquisa.id },
    })).rejects.toThrow('hierarquia')
    expect(await repository.getCanvas(atlasRoot.id)).toEqual(original)
    expect((await repository.getCanvas(pesquisaRoot.id))?.nodes).toEqual([])
  })

  test('prepara a cena uma vez, mesmo com aberturas concorrentes', async () => {
    const [first, second] = await Promise.all([open(), open()])
    const original = await requirePort(first)
    expect(await requirePort(second)).toEqual(original)
    expect(original.nodes).toHaveLength(6)
    expect(original.edges).toHaveLength(4)
    expect(original.groups).toHaveLength(1)
    expect((await second.getCanvas(demoIds.lighthouse))?.nodes).toHaveLength(3)
  })

  test('reabre a nota editada e a câmera sem reaplicar a demonstração', async () => {
    const repository = await open()
    const port = await requirePort(repository)
    const original = port.nodes.find((node) => node.id === 'mercado-das-lanternas')
    if (original?.type !== 'text') throw new Error('Demonstração sem a nota do mercado.')
    const edited = { ...original, data: { ...original.data, title: 'Mercado depois da neblina' } }
    await repository.saveCanvas({ ...port, nodes: port.nodes.map((node) => node.id === edited.id ? edited : node) })
    await repository.saveViewport(demoIds.port, { x: -190, y: 53, zoom: 1.2 })
    repository.close()

    const reopened = await open()
    const restored = await requirePort(reopened)
    expect(restored.canvas.viewport).toEqual({ x: -190, y: 53, zoom: 1.2 })
    expect(restored.nodes).toContainEqual(edited)
    expect(restored.edges).toEqual(port.edges)
    expect((await reopened.getCanvas(demoIds.lighthouse))?.canvas.viewport).toEqual({ x: 0, y: 0, zoom: 1 })
  })

  test.each(['no-inexistente', 'lente-do-farol'])('rejeita extremo alheio ao quadro: %s', async (target) => {
    const repository = await open()
    const port = await requirePort(repository)
    const existing = port.edges[0]
    if (!existing) throw new Error('Demonstração sem conexão inicial.')
    const invalid = { ...existing, id: 'conexao-invalida', target }
    await expect(repository.saveCanvas({ ...port, edges: [...port.edges, invalid] })).rejects.toThrow('mesmo canvas')
    expect(await requirePort(repository)).toEqual(port)
  })

  test('reverte o snapshot quando um ID já pertence a outro canvas', async () => {
    const repository = await open()
    const port = await requirePort(repository)
    const colliding = port.nodes.find((node) => node.type === 'text')
    if (!colliding) throw new Error('Demonstração sem uma nota inicial.')
    const nodes = [...port.nodes, { ...colliding, id: 'lente-do-farol' }]
    await expect(repository.saveCanvas({ ...port, nodes })).rejects.toThrow()
    expect(await requirePort(repository)).toEqual(port)
    expect((await repository.getCanvas(demoIds.lighthouse))?.nodes).toHaveLength(3)
  })

  test('propaga falha de leitura e preserva os registros em vez de recriar a cena', async () => {
    const repository = await open()
    const raw = new Dexie(databaseName)
    try {
      await raw.open()
      await raw.table('nodes').update('mercado-das-lanternas', { schemaVersion: 999 })
      repository.close()

      const reopened = await open()
      await expect(reopened.getCanvas(demoIds.port)).rejects.toThrow()
      expect((await raw.table('nodes').get('mercado-das-lanternas'))?.schemaVersion).toBe(999)
    } finally {
      raw.close()
    }
  })

  test('cria filho e cartão juntos, vincula destino e permite restaurar o snapshot', async () => {
    const repository = await open()
    const position = { x: 52, y: 121 }
    const { canvas, card } = await repository.createSubcanvas(demoIds.port, '  Armazém da Maré  ', position)
    expect(canvas).toMatchObject({ name: 'Armazém da Maré', parentCanvasId: demoIds.port })
    expect(card).toMatchObject({ position, data: { targetCanvasId: canvas.id } })
    const beforeLink = await requirePort(repository)
    expect(beforeLink.nodes).toContainEqual(card)

    const link = await repository.linkCanvas(demoIds.port, demoIds.archipelago, position)
    const afterLink = await requirePort(repository)
    expect(afterLink.nodes).toContainEqual(link)
    expect((await repository.getCanvas(demoIds.archipelago))?.canvas.parentCanvasId).toBeNull()
    await repository.saveCanvas(beforeLink)
    expect((await requirePort(repository)).nodes).not.toContainEqual(link)
    expect(await repository.getCanvas(demoIds.archipelago)).toBeDefined()
    await repository.saveCanvas(afterLink)
    expect((await requirePort(repository)).nodes).toContainEqual(link)
  })

  test('não deixa um filho órfão quando a gravação do cartão falha', async () => {
    const repository = await open()
    const ids = vi.spyOn(globalThis.crypto, 'randomUUID')
    ids.mockReturnValueOnce('00000000-0000-0000-0000-000000000001')
    ids.mockReturnValueOnce(demoIds.dock as ReturnType<typeof crypto.randomUUID>)
    await expect(repository.createSubcanvas(demoIds.port, 'Armazém da Maré', { x: 52, y: 121 })).rejects.toThrow()
    expect(await repository.getCanvas('00000000-0000-0000-0000-000000000001')).toBeUndefined()
    expect((await requirePort(repository)).nodes).toHaveLength(6)
  })
})

describe('organização de quadros raiz e renomeação (F02.1)', () => {
  test('cria quadros raiz adicionais, renomeia projeto e atualiza cartões que apontam para o canvas renomeado', async () => {
    const repository = await open(false)
    const { workspace, canvas: root } = await repository.createWorkspace('Atlas', 'Início')
    const secondRoot = await repository.createRootCanvas(workspace.id, '  Mapa Secundário  ')
    expect(secondRoot).toMatchObject({
      workspaceId: workspace.id,
      parentCanvasId: null,
      name: 'Mapa Secundário',
      viewport: { x: 0, y: 0, zoom: 1 },
    })

    const { canvas: child, card: subcanvasCard } = await repository.createSubcanvas(root.id, 'Anexo A', { x: 40, y: 80 })
    const referenceCard = await repository.linkCanvas(secondRoot.id, child.id, { x: 120, y: 90 })

    await repository.renameWorkspace(workspace.id, '  Atlas Revisado  ')
    await repository.renameCanvas(child.id, '  Anexo Principal  ')
    repository.close()

    const reopened = await open(false)
    expect((await reopened.getWorkspace(workspace.id))?.name).toBe('Atlas Revisado')
    const canvases = await reopened.listCanvases(workspace.id)
    expect(canvases).toHaveLength(3)
    expect(canvases.find((item) => item.id === child.id)?.name).toBe('Anexo Principal')

    const updatedRoot = await reopened.getCanvas(root.id)
    const updatedSecondRoot = await reopened.getCanvas(secondRoot.id)
    expect(updatedRoot?.nodes.find((node) => node.id === subcanvasCard.id)).toMatchObject({
      type: 'subcanvas',
      data: { title: 'Anexo Principal', targetCanvasId: child.id },
    })
    expect(updatedSecondRoot?.nodes.find((node) => node.id === referenceCard.id)).toMatchObject({
      type: 'reference',
      data: { title: 'Anexo Principal', targetCanvasId: child.id },
    })
  })

  test('rejeita criação de quadro raiz ou renomeação com nomes em branco ou IDs inexistentes', async () => {
    const repository = await open(false)
    const { workspace, canvas } = await repository.createWorkspace('Atlas', 'Início')

    await expect(repository.createRootCanvas('nao-existe', 'Extra')).rejects.toThrow('Projeto não encontrado')
    await expect(repository.createRootCanvas(workspace.id, '   ')).rejects.toThrow()
    await expect(repository.renameWorkspace('nao-existe', 'Outro')).rejects.toThrow('Projeto não encontrado')
    await expect(repository.renameWorkspace(workspace.id, ' \t ')).rejects.toThrow()
    await expect(repository.renameCanvas('nao-existe', 'Outro')).rejects.toThrow('Canvas não encontrado')
    await expect(repository.renameCanvas(canvas.id, '\n  ')).rejects.toThrow()
  })
})

describe('backup, exportação e importação de workspace (F02.2 e F02.3)', () => {
  test('exporta em JSON versionado e restaura em base limpa remapeando todos os IDs e preservando conteúdo e estilos', async () => {
    const sourceRepo = await open(true)
    const port = await requirePort(sourceRepo)
    const styledGroup = { ...port.groups[0]!, color: '#6c7ae0', fillOpacity: 0.25 }
    const styledEdge = {
      ...port.edges[0]!,
      path: 'bezier' as const,
      direction: 'reverse' as const,
      color: '#4ea8de',
      description: 'Fluxo de suprimentos',
    }
    const richNote = port.nodes.find((node) => node.id === 'mercado-das-lanternas')
    if (richNote?.type !== 'text') throw new Error('Nota esperada ausente na demonstração.')
    const updatedRichNote = {
      ...richNote,
      data: {
        ...richNote.data,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Rota documentada',
                  marks: [{ type: 'link', attrs: { href: 'https://exemplo.com/rota' } }],
                },
              ],
            },
          ],
        },
      },
    }
    await sourceRepo.saveCanvas({
      ...port,
      groups: [styledGroup],
      edges: [styledEdge, ...port.edges.slice(1)],
      nodes: port.nodes.map((node) => (node.id === updatedRichNote.id ? updatedRichNote : node)),
    })
    await sourceRepo.saveViewport(demoIds.port, { x: -240, y: 115, zoom: 1.45 })

    const exportedJson = await sourceRepo.exportWorkspace(demoIds.workspace)
    const parsedBackup = JSON.parse(exportedJson) as WorkspaceBackup
    expect(parsedBackup.format).toBe(BACKUP_FORMAT)
    expect(parsedBackup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION)
    expect(parsedBackup.canvases).toHaveLength(4)

    const cleanDbName = `${databaseName}-clean`
    const targetRepo = await openNexoraRepository({ demo: false, databaseName: cleanDbName })
    try {
      const importedWorkspace = await targetRepo.importWorkspace(exportedJson)
      expect(importedWorkspace.id).not.toBe(demoIds.workspace)
      expect(importedWorkspace.name).toBe('Mar de Vidro')

      const importedCanvases = await targetRepo.listCanvases(importedWorkspace.id)
      expect(importedCanvases).toHaveLength(4)

      const originalCanvasIds = new Set(parsedBackup.canvases.map(({ canvas }) => canvas.id))
      const originalNodeIds = new Set(parsedBackup.canvases.flatMap(({ nodes }) => nodes.map((n) => n.id)))
      const originalEdgeIds = new Set(parsedBackup.canvases.flatMap(({ edges }) => edges.map((e) => e.id)))
      const originalGroupIds = new Set(parsedBackup.canvases.flatMap(({ groups }) => groups.map((g) => g.id)))

      for (const canvas of importedCanvases) {
        expect(canvas.workspaceId).toBe(importedWorkspace.id)
        expect(originalCanvasIds.has(canvas.id)).toBe(false)
      }

      const importedArchipelago = importedCanvases.find((c) => c.name === 'Mapa do arquipélago')!
      const importedPortRecord = importedCanvases.find((c) => c.name === 'Porto das Brumas')!
      const importedLighthouseRecord = importedCanvases.find((c) => c.name === 'Farol do Norte')!
      const importedSaltRecord = importedCanvases.find((c) => c.name === 'Ilha do Sal')!

      expect(importedArchipelago.parentCanvasId).toBeNull()
      expect(importedPortRecord.parentCanvasId).toBe(importedArchipelago.id)
      expect(importedLighthouseRecord.parentCanvasId).toBe(importedPortRecord.id)
      expect(importedSaltRecord.parentCanvasId).toBe(importedArchipelago.id)
      expect(importedPortRecord.viewport).toEqual({ x: -240, y: 115, zoom: 1.45 })

      const importedPort = await targetRepo.getCanvas(importedPortRecord.id)
      if (!importedPort) throw new Error('Canvas importado não encontrado.')
      expect(importedPort.nodes).toHaveLength(6)
      expect(importedPort.edges).toHaveLength(4)
      expect(importedPort.groups).toHaveLength(1)

      const importedGroup = importedPort.groups[0]!
      expect(originalGroupIds.has(importedGroup.id)).toBe(false)
      expect(importedGroup).toMatchObject({ name: 'Rota do sal', color: '#6c7ae0', fillOpacity: 0.25 })

      for (const node of importedPort.nodes) {
        expect(originalNodeIds.has(node.id)).toBe(false)
        expect(node.canvasId).toBe(importedPortRecord.id)
      }
      for (const edge of importedPort.edges) {
        expect(originalEdgeIds.has(edge.id)).toBe(false)
        expect(edge.canvasId).toBe(importedPortRecord.id)
      }

      const importedSubcanvasCard = importedPort.nodes.find((n) => n.type === 'subcanvas')
      expect(importedSubcanvasCard?.type === 'subcanvas' && importedSubcanvasCard.data.targetCanvasId).toBe(
        importedLighthouseRecord.id,
      )
      const importedRefCard = importedPort.nodes.find((n) => n.type === 'reference')
      expect(importedRefCard?.type === 'reference' && importedRefCard.data.targetCanvasId).toBe(importedSaltRecord.id)
      expect(importedRefCard?.groupId).toBe(importedGroup.id)

      const importedImageCard = importedPort.nodes.find((n) => n.type === 'image')
      expect(importedImageCard?.type === 'image' && importedImageCard.data.src).toBe('/cais-velho.jpg')

      const importedBezierEdge = importedPort.edges.find((e) => e.path === 'bezier')
      expect(importedBezierEdge).toMatchObject({
        direction: 'reverse',
        color: '#4ea8de',
        description: 'Fluxo de suprimentos',
      })
    } finally {
      targetRepo.close()
      await Dexie.delete(cleanDbName)
    }
  })

  test('adiciona sufixo de cópia incremental em colisão de nome sem sobrescrever o projeto original', async () => {
    const repository = await open(false)
    const { workspace: original } = await repository.createWorkspace('Atlas', 'Início')
    const json = await repository.exportWorkspace(original.id)

    const firstCopy = await repository.importWorkspace(json)
    const secondCopy = await repository.importWorkspace(json)

    expect(firstCopy.id).not.toBe(original.id)
    expect(firstCopy.name).toBe('Atlas (cópia)')
    expect(secondCopy.id).not.toBe(firstCopy.id)
    expect(secondCopy.name).toBe('Atlas (cópia 2)')
    expect((await repository.listWorkspaces()).map((item) => item.name)).toEqual(
      expect.arrayContaining(['Atlas', 'Atlas (cópia)', 'Atlas (cópia 2)']),
    )
    expect(await repository.listWorkspaces()).toHaveLength(3)
  })

  test('reverte toda a importação se ocorrer falha transacional durante a gravação', async () => {
    const repository = await open(false)
    const { workspace: original, canvas: originalCanvas } = await repository.createWorkspace('Atlas', 'Início')
    const json = await repository.exportWorkspace(original.id)

    const ids = vi.spyOn(globalThis.crypto, 'randomUUID')
    ids.mockReturnValueOnce('00000000-0000-0000-0000-000000000099')
    ids.mockReturnValueOnce(originalCanvas.id as ReturnType<typeof crypto.randomUUID>)

    await expect(repository.importWorkspace(json)).rejects.toMatchObject({ name: 'BulkError' })
    expect(await repository.listWorkspaces()).toEqual([original])
    expect(await repository.getWorkspace('00000000-0000-0000-0000-000000000099')).toBeUndefined()
  })

  test('rejeita JSON truncado, versão não suportada, campos extras, ciclos, refs quebradas, IDs duplicados e mídia/links inseguros', async () => {
    const repository = await open(true)
    const validJson = await repository.exportWorkspace(demoIds.workspace)
    const cloneBackup = () => JSON.parse(validJson) as WorkspaceBackup

    const invalidCases: Array<[string, string]> = []

    // 1. JSON truncado
    invalidCases.push(['JSON truncado', validJson.slice(0, 80)])

    // 2. Versão não suportada
    const badVersion = cloneBackup() as unknown as Record<string, unknown>
    badVersion.schemaVersion = 99
    invalidCases.push(['versão não suportada', JSON.stringify(badVersion)])

    // 3. Campo extra no schema estrito
    const extraField = cloneBackup() as unknown as Record<string, unknown>
    extraField.unexpected = true
    invalidCases.push(['campo extra no envelope', JSON.stringify(extraField)])

    // 4. Ciclo na hierarquia de canvases (A -> B -> A)
    const cycleBackup = cloneBackup()
    cycleBackup.canvases[0]!.canvas.parentCanvasId = cycleBackup.canvases[1]!.canvas.id
    invalidCases.push(['ciclo na hierarquia', JSON.stringify(cycleBackup)])

    // 5. Referência pendente (parentCanvasId inexistente)
    const danglingParent = cloneBackup()
    danglingParent.canvases[1]!.canvas.parentCanvasId = 'canvas-fantasma'
    invalidCases.push(['canvas pai inexistente', JSON.stringify(danglingParent)])

    // 6. Referência pendente em cartão de referência
    const danglingRef = cloneBackup()
    const portSnap = danglingRef.canvases.find((c) => c.canvas.id === demoIds.port)!
    const refNode = portSnap.nodes.find((n) => n.type === 'reference')!
    if (refNode.type === 'reference') refNode.data.targetCanvasId = 'destino-ausente'
    invalidCases.push(['referência para canvas inexistente', JSON.stringify(danglingRef)])

    // 7. ID de cartão duplicado entre canvases diferentes
    const duplicateNode = cloneBackup()
    const firstNodeId = duplicateNode.canvases[0]!.nodes[0]!.id
    duplicateNode.canvases[2]!.nodes[0]!.id = firstNodeId
    invalidCases.push(['ID de cartão duplicado', JSON.stringify(duplicateNode)])

    // 8. Mídia externa insegura em ImageNode (https, //, data:, traversal)
    for (const badSrc of [
      'https://externo.exemplo/imagem.png',
      '//externo.exemplo/imagem.png',
      'data:image/svg+xml,<svg onload=alert(1)>',
      '/../segredo.png',
    ]) {
      const unsafeMedia = cloneBackup()
      const snap = unsafeMedia.canvases.find((c) => c.canvas.id === demoIds.port)!
      const img = snap.nodes.find((n) => n.type === 'image')!
      if (img.type === 'image') img.data.src = badSrc
      invalidCases.push([`mídia insegura (${badSrc})`, JSON.stringify(unsafeMedia)])
    }

    // 9. RichText aninhado com link javascript:
    const unsafeRichTextLink = cloneBackup()
    const snapForLink = unsafeRichTextLink.canvases.find((c) => c.canvas.id === demoIds.port)!
    const textNode = snapForLink.nodes.find((n) => n.type === 'text')!
    if (textNode.type === 'text') {
      textNode.data.content = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'clique', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }],
          },
        ],
      }
    }
    invalidCases.push(['link javascript em rich text', JSON.stringify(unsafeRichTextLink)])

    // 10. RichText aninhado com nó proibido (script)
    const forbiddenRichTextNode = cloneBackup()
    const snapForScript = forbiddenRichTextNode.canvases.find((c) => c.canvas.id === demoIds.port)!
    const textNode2 = snapForScript.nodes.find((n) => n.type === 'text')!
    if (textNode2.type === 'text') {
      textNode2.data.content = {
        type: 'doc',
        content: [{ type: 'script', content: [{ type: 'text', text: 'alert(1)' }] }],
      }
    }
    invalidCases.push(['nó script em rich text', JSON.stringify(forbiddenRichTextNode)])

    const beforeWorkspaces = await repository.listWorkspaces()
    for (const [label, payload] of invalidCases) {
      await expect(repository.importWorkspace(payload), `Deveria rejeitar: ${label}`).rejects.toThrow()
    }
    expect(await repository.listWorkspaces()).toEqual(beforeWorkspaces)
  })
})
