// @vitest-environment node
import 'fake-indexeddb/auto'
import Dexie, { type Table } from 'dexie'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import {
  richTextDocument,
  type CanvasRecord,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
  type WorkspaceRecord,
} from '../../../core/domain/canvas'
import { demoIds } from './demo-data'
import { deleteCanvas, deleteWorkspace } from './delete-project'

class TestNexoraDatabase extends Dexie {
  declare workspaces: Table<WorkspaceRecord, string>
  declare canvases: Table<CanvasRecord, string>
  declare nodes: Table<NodeRecord, string>
  declare edges: Table<EdgeRecord, string>
  declare groups: Table<GroupRecord, string>
  declare metadata: Table<{ key: string }, string>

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

type DeleteDbParam = Parameters<typeof deleteCanvas>[0]

let dbName: string
let db: TestNexoraDatabase

const stamp = 1_700_000_000_000

function makeWorkspace(id: string, name: string): WorkspaceRecord {
  return { id, name, description: '', createdAt: stamp, updatedAt: stamp }
}

function makeCanvas(
  id: string,
  workspaceId: string,
  name: string,
  parentCanvasId: string | null = null,
  createdAt = stamp,
): CanvasRecord {
  return {
    id,
    workspaceId,
    parentCanvasId,
    name,
    description: '',
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt,
    updatedAt: createdAt,
  }
}

function makeTextNode(id: string, canvasId: string, title: string, groupId?: string): NodeRecord {
  return {
    id,
    canvasId,
    ...(groupId ? { groupId } : {}),
    type: 'text',
    position: { x: 0, y: 0 },
    width: 240,
    height: 140,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: { title, content: richTextDocument(title), presentation: 'note' },
  }
}

function makeSubcanvasCard(
  id: string,
  canvasId: string,
  targetCanvasId: string,
  title: string,
  groupId?: string,
): NodeRecord {
  return {
    id,
    canvasId,
    ...(groupId ? { groupId } : {}),
    type: 'subcanvas',
    position: { x: 100, y: 100 },
    width: 260,
    height: 160,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: { title, targetCanvasId },
  }
}

function makeReferenceCard(
  id: string,
  canvasId: string,
  targetCanvasId: string,
  title: string,
): NodeRecord {
  return {
    id,
    canvasId,
    type: 'reference',
    position: { x: 200, y: 200 },
    width: 260,
    height: 160,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
    data: { title, targetCanvasId },
  }
}

function makeEdge(id: string, canvasId: string, source: string, target: string): EdgeRecord {
  return {
    id,
    canvasId,
    source,
    target,
    label: '',
    path: 'rounded',
    direction: 'forward',
    color: '#878783',
    createdAt: stamp,
    updatedAt: stamp,
  }
}

function makeGroup(id: string, canvasId: string, name: string): GroupRecord {
  return {
    id,
    canvasId,
    name,
    schemaVersion: 1,
    createdAt: stamp,
    updatedAt: stamp,
  }
}

beforeEach(async () => {
  dbName = `nexora-delete-test-${crypto.randomUUID()}`
  db = new TestNexoraDatabase(dbName)
  await db.open()
})

afterEach(async () => {
  db.close()
  await Dexie.delete(dbName)
})

describe('deleteCanvas', () => {
  test('rejeita quando o canvas não existe', async () => {
    await expect(deleteCanvas(db as unknown as DeleteDbParam, 'inexistente')).rejects.toThrow(
      'Canvas não encontrado.',
    )
  })

  test('bloqueia exclusão de canvas do projeto de demonstração', async () => {
    await db.workspaces.add(makeWorkspace(demoIds.workspace, 'Mar de Vidro'))
    await db.canvases.bulkAdd([
      makeCanvas(demoIds.archipelago, demoIds.workspace, 'Mapa do arquipélago', null),
      makeCanvas(demoIds.port, demoIds.workspace, 'Porto das Brumas', demoIds.archipelago),
    ])

    await expect(deleteCanvas(db as unknown as DeleteDbParam, demoIds.port)).rejects.toThrow(
      'demonstração',
    )
    expect(await db.canvases.get(demoIds.port)).toBeDefined()
  })

  test('bloqueia exclusão de canvas que possui subcanvases', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.bulkAdd([
      makeCanvas('root-1', 'ws-1', 'Início', null),
      makeCanvas('root-2', 'ws-1', 'Segundo', null),
      makeCanvas('child-1', 'ws-1', 'Filho', 'root-1'),
    ])

    await expect(deleteCanvas(db as unknown as DeleteDbParam, 'root-1')).rejects.toThrow(
      'subcanvases',
    )
    expect(await db.canvases.get('root-1')).toBeDefined()
  })

  test('bloqueia exclusão do último canvas raiz do projeto', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.add(makeCanvas('root-1', 'ws-1', 'Início', null))

    await expect(deleteCanvas(db as unknown as DeleteDbParam, 'root-1')).rejects.toThrow(
      'último canvas raiz',
    )
    expect(await db.canvases.get('root-1')).toBeDefined()
  })

  test('bloqueia exclusão de canvas com vínculos de referência apontando para ele', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.bulkAdd([
      makeCanvas('root-1', 'ws-1', 'Início', null),
      makeCanvas('child-1', 'ws-1', 'Filho', 'root-1'),
    ])
    await db.nodes.bulkAdd([
      makeSubcanvasCard('card-child-1', 'root-1', 'child-1', 'Filho'),
      makeReferenceCard('ref-child-1', 'root-1', 'child-1', 'Filho'),
    ])

    await expect(deleteCanvas(db as unknown as DeleteDbParam, 'child-1')).rejects.toThrow(
      'vínculos',
    )
    expect(await db.canvases.get('child-1')).toBeDefined()
    expect(await db.nodes.get('card-child-1')).toBeDefined()
  })

  test('exclui um canvas raiz quando há outro raiz e retorna o ID do raiz sobrevivente', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.bulkAdd([
      makeCanvas('root-1', 'ws-1', 'Início', null, stamp),
      makeCanvas('root-2', 'ws-1', 'Pesquisa', null, stamp + 10),
    ])
    await db.nodes.bulkAdd([
      makeTextNode('n1', 'root-1', 'Nota 1'),
      makeTextNode('n2', 'root-2', 'Nota 2'),
    ])
    await db.edges.add(makeEdge('e1', 'root-1', 'n1', 'n1-b'))
    await db.groups.add(makeGroup('g1', 'root-1', 'Grupo 1'))

    const survivingId = await deleteCanvas(db as unknown as DeleteDbParam, 'root-1')

    expect(survivingId).toBe('root-2')
    expect(await db.canvases.get('root-1')).toBeUndefined()
    expect(await db.nodes.where('canvasId').equals('root-1').count()).toBe(0)
    expect(await db.edges.where('canvasId').equals('root-1').count()).toBe(0)
    expect(await db.groups.where('canvasId').equals('root-1').count()).toBe(0)
    expect(await db.canvases.get('root-2')).toBeDefined()
    expect(await db.nodes.get('n2')).toBeDefined()
  })

  test('exclui subcanvas folha, remove cartão no pai, arestas incidentes e dissolve grupo com menos de 2 membros', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.bulkAdd([
      makeCanvas('root-1', 'ws-1', 'Início', null),
      makeCanvas('child-1', 'ws-1', 'Filho', 'root-1'),
    ])
    await db.groups.bulkAdd([
      makeGroup('group-two', 'root-1', 'Grupo de dois'),
      makeGroup('group-child', 'child-1', 'Grupo interno'),
    ])
    await db.nodes.bulkAdd([
      makeTextNode('note-a', 'root-1', 'Nota A', 'group-two'),
      makeSubcanvasCard('card-child', 'root-1', 'child-1', 'Filho', 'group-two'),
      makeTextNode('note-b', 'root-1', 'Nota B'),
      makeTextNode('child-note', 'child-1', 'Nota interna', 'group-child'),
    ])
    await db.edges.bulkAdd([
      makeEdge('edge-incident-1', 'root-1', 'note-a', 'card-child'),
      makeEdge('edge-incident-2', 'root-1', 'card-child', 'note-b'),
      makeEdge('edge-keep', 'root-1', 'note-a', 'note-b'),
      makeEdge('child-edge', 'child-1', 'child-note', 'child-note-2'),
    ])

    const survivingId = await deleteCanvas(db as unknown as DeleteDbParam, 'child-1')

    expect(survivingId).toBe('root-1')
    expect(await db.canvases.get('child-1')).toBeUndefined()
    expect(await db.nodes.where('canvasId').equals('child-1').count()).toBe(0)
    expect(await db.edges.where('canvasId').equals('child-1').count()).toBe(0)
    expect(await db.groups.where('canvasId').equals('child-1').count()).toBe(0)

    // Cartão subcanvas e arestas incidentes no pai removidos
    expect(await db.nodes.get('card-child')).toBeUndefined()
    expect(await db.edges.get('edge-incident-1')).toBeUndefined()
    expect(await db.edges.get('edge-incident-2')).toBeUndefined()
    expect(await db.edges.get('edge-keep')).toBeDefined()

    // Grupo de 2 membros dissolvido e groupId removido do membro restante
    expect(await db.groups.get('group-two')).toBeUndefined()
    const noteA = await db.nodes.get('note-a')
    expect(noteA).toBeDefined()
    expect(noteA?.groupId).toBeUndefined()
  })

  test('preserva grupo no pai quando restam 2 ou mais membros após remover o cartão do subcanvas', async () => {
    await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
    await db.canvases.bulkAdd([
      makeCanvas('root-1', 'ws-1', 'Início', null),
      makeCanvas('child-1', 'ws-1', 'Filho', 'root-1'),
    ])
    await db.groups.add(makeGroup('group-three', 'root-1', 'Grupo de três'))
    await db.nodes.bulkAdd([
      makeTextNode('note-a', 'root-1', 'Nota A', 'group-three'),
      makeTextNode('note-b', 'root-1', 'Nota B', 'group-three'),
      makeSubcanvasCard('card-child', 'root-1', 'child-1', 'Filho', 'group-three'),
    ])

    const survivingId = await deleteCanvas(db as unknown as DeleteDbParam, 'child-1')

    expect(survivingId).toBe('root-1')
    expect(await db.groups.get('group-three')).toBeDefined()
    expect((await db.nodes.get('note-a'))?.groupId).toBe('group-three')
    expect((await db.nodes.get('note-b'))?.groupId).toBe('group-three')
  })
})

describe('deleteWorkspace', () => {
  test('bloqueia exclusão do projeto de demonstração', async () => {
    await db.workspaces.add(makeWorkspace(demoIds.workspace, 'Mar de Vidro'))
    await db.canvases.add(makeCanvas(demoIds.archipelago, demoIds.workspace, 'Mapa', null))

    await expect(
      deleteWorkspace(db as unknown as DeleteDbParam, demoIds.workspace, 'Mar de Vidro'),
    ).rejects.toThrow('demonstração')
    expect(await db.workspaces.get(demoIds.workspace)).toBeDefined()
  })

  test('rejeita quando o projeto não existe', async () => {
    await expect(
      deleteWorkspace(db as unknown as DeleteDbParam, 'inexistente', 'Atlas'),
    ).rejects.toThrow('Projeto não encontrado.')
  })

  test.each(['atlas', 'Atlas ', ' Atlas', 'Outro', ''])(
    'exige nome exato e rejeita "%s" sem remover dados',
    async (wrongName) => {
      await db.workspaces.add(makeWorkspace('ws-1', 'Atlas'))
      await db.canvases.add(makeCanvas('root-1', 'ws-1', 'Início', null))

      await expect(
        deleteWorkspace(db as unknown as DeleteDbParam, 'ws-1', wrongName),
      ).rejects.toThrow('exatamente')
      expect(await db.workspaces.get('ws-1')).toBeDefined()
      expect(await db.canvases.get('root-1')).toBeDefined()
    },
  )

  test('exclui o projeto e todos os seus dados associados sem afetar outros projetos', async () => {
    await db.workspaces.bulkAdd([
      makeWorkspace('ws-1', 'Atlas'),
      makeWorkspace('ws-2', 'Pesquisa'),
    ])
    await db.canvases.bulkAdd([
      makeCanvas('c1-root', 'ws-1', 'Início', null),
      makeCanvas('c1-child', 'ws-1', 'Sub', 'c1-root'),
      makeCanvas('c2-root', 'ws-2', 'Início', null),
    ])
    await db.groups.bulkAdd([
      makeGroup('g1', 'c1-root', 'Grupo Atlas'),
      makeGroup('g2', 'c2-root', 'Grupo Pesquisa'),
    ])
    await db.nodes.bulkAdd([
      makeTextNode('n1', 'c1-root', 'Nota Atlas', 'g1'),
      makeSubcanvasCard('sc1', 'c1-root', 'c1-child', 'Sub', 'g1'),
      makeTextNode('n1-child', 'c1-child', 'Nota Filho'),
      makeTextNode('n2', 'c2-root', 'Nota Pesquisa', 'g2'),
    ])
    await db.edges.bulkAdd([
      makeEdge('e1', 'c1-root', 'n1', 'sc1'),
      makeEdge('e2', 'c2-root', 'n2', 'n2-b'),
    ])
    await db.metadata.add({ key: 'meta-1' })

    await deleteWorkspace(db as unknown as DeleteDbParam, 'ws-1', 'Atlas')

    // Projeto excluído e seus dados removidos
    expect(await db.workspaces.get('ws-1')).toBeUndefined()
    expect(await db.canvases.where('workspaceId').equals('ws-1').count()).toBe(0)
    expect(await db.nodes.get('n1')).toBeUndefined()
    expect(await db.nodes.get('sc1')).toBeUndefined()
    expect(await db.nodes.get('n1-child')).toBeUndefined()
    expect(await db.edges.get('e1')).toBeUndefined()
    expect(await db.groups.get('g1')).toBeUndefined()

    // Outro projeto e metadata preservados
    expect(await db.workspaces.get('ws-2')).toBeDefined()
    expect(await db.canvases.get('c2-root')).toBeDefined()
    expect(await db.nodes.get('n2')).toBeDefined()
    expect(await db.edges.get('e2')).toBeDefined()
    expect(await db.groups.get('g2')).toBeDefined()
    expect(await db.metadata.get('meta-1')).toEqual({ key: 'meta-1' })
  })
})
