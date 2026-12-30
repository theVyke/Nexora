import { describe, expect, it } from 'vitest'
import {
  canvasSnapshotSchema,
  richTextDocument,
  type CanvasSnapshot,
} from '../../src/core/domain/canvas'
import {
  addMembers,
  createGroup,
  moveGroup,
  removeMember,
  ungroup,
  updateGroup,
} from '../../src/features/board/groupActions'

function makeSnapshot(): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-1',
      workspaceId: 'ws-pessoal',
      parentCanvasId: null,
      name: 'Quadro Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    },
    groups: [
      {
        id: 'grupo-dupla',
        canvasId: 'canvas-1',
        name: 'Dupla',
        color: '#878783',
        fillOpacity: 0.07,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: 'grupo-trio',
        canvasId: 'canvas-1',
        name: 'Trio',
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    ],
    nodes: [
      {
        id: 'nota-1',
        canvasId: 'canvas-1',
        groupId: 'grupo-dupla',
        type: 'text',
        position: { x: 100, y: 200 },
        width: 260,
        height: 152,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Mercado das Lanternas',
          content: richTextDocument('Texto original'),
          presentation: 'note',
        },
      },
      {
        id: 'imagem-1',
        canvasId: 'canvas-1',
        groupId: 'grupo-dupla',
        type: 'image',
        position: { x: 420, y: 200 },
        width: 300,
        height: 220,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Cais Velho',
          description: 'Vista do cais',
          src: '/cais.png',
        },
      },
      {
        id: 'ref-1',
        canvasId: 'canvas-1',
        groupId: 'grupo-trio',
        type: 'reference',
        position: { x: 760, y: 200 },
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Mapa do arquipélago',
          targetCanvasId: 'canvas-mapa',
          description: 'Atalho cruzado',
        },
      },
      {
        id: 'nota-2',
        canvasId: 'canvas-1',
        groupId: 'grupo-trio',
        type: 'text',
        position: { x: 760, y: 380 },
        width: 240,
        height: 120,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota dois',
          content: richTextDocument('Corpo 2'),
          presentation: 'free',
        },
      },
      {
        id: 'forma-1',
        canvasId: 'canvas-1',
        groupId: 'grupo-trio',
        type: 'shape',
        position: { x: 1040, y: 380 },
        width: 200,
        height: 120,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          kind: 'rectangle',
          title: 'Região leste',
        },
      },
      {
        id: 'livre-1',
        canvasId: 'canvas-1',
        type: 'text',
        position: { x: 100, y: 500 },
        width: 240,
        height: 120,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota solta 1',
          content: richTextDocument('Sem grupo'),
          presentation: 'note',
        },
      },
      {
        id: 'livre-2',
        canvasId: 'canvas-1',
        type: 'subcanvas',
        position: { x: 400, y: 500 },
        width: 280,
        height: 180,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Farol do Norte',
          targetCanvasId: 'canvas-farol',
        },
      },
      {
        id: 'livre-3',
        canvasId: 'canvas-1',
        type: 'shape',
        position: { x: 720, y: 540 },
        width: 160,
        height: 160,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          kind: 'circle',
          title: 'Marco',
        },
      },
    ],
    edges: [
      {
        id: 'edge-1',
        canvasId: 'canvas-1',
        source: 'nota-1',
        target: 'imagem-1',
        label: 'liga',
        path: 'rounded',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: 'edge-2',
        canvasId: 'canvas-1',
        source: 'imagem-1',
        target: 'livre-2',
        label: 'sinaliza',
        path: 'rounded',
        direction: 'none',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: 'edge-3',
        canvasId: 'canvas-1',
        source: 'ref-1',
        target: 'nota-2',
        label: '',
        path: 'straight',
        direction: 'none',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
      {
        id: 'edge-4',
        canvasId: 'canvas-1',
        source: 'livre-1',
        target: 'livre-2',
        label: 'rota',
        path: 'bezier',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
    ],
  }
}

describe('groupActions', () => {
  describe('createGroup', () => {
    it('cria grupo ao final da lista, vincula membros livres e preserva conexões', () => {
      const snapshot = makeSnapshot()
      const next = createGroup(snapshot, ['livre-1', 'livre-2'], '  Rota Norte  ', '#ef4e03', 0.15)

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.groups).toHaveLength(snapshot.groups.length + 1)
      expect(next.groups.slice(0, 2)).toEqual(snapshot.groups)

      const created = next.groups[next.groups.length - 1]
      expect(created.canvasId).toBe('canvas-1')
      expect(created.name).toBe('Rota Norte')
      expect(created.color).toBe('#EF4E03')
      expect(created.fillOpacity).toBe(0.15)
      expect(created.schemaVersion).toBe(1)

      expect(next.nodes.find((n) => n.id === 'livre-1')?.groupId).toBe(created.id)
      expect(next.nodes.find((n) => n.id === 'livre-2')?.groupId).toBe(created.id)
      expect(next.nodes.find((n) => n.id === 'livre-3')?.groupId).toBeUndefined()
      expect(next.edges).toEqual(snapshot.edges)

      // Imutabilidade do snapshot original
      expect(snapshot.groups).toHaveLength(2)
      expect(snapshot.nodes.find((n) => n.id === 'livre-1')?.groupId).toBeUndefined()
    })

    it('recusa criar grupo com menos de dois cartões distintos', () => {
      const snapshot = makeSnapshot()
      expect(() => createGroup(snapshot, [], 'Vazio', '#878783', 0.07)).toThrow(/pelo menos dois/i)
      expect(() => createGroup(snapshot, ['livre-1'], 'Um só', '#878783', 0.07)).toThrow(
        /pelo menos dois/i,
      )
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-1'], 'Repetido', '#878783', 0.07),
      ).toThrow(/pelo menos dois/i)
    })

    it('impede participação simultânea ao rejeitar cartão que já pertence a outro grupo', () => {
      const snapshot = makeSnapshot()
      expect(() =>
        createGroup(snapshot, ['nota-1', 'livre-1'], 'Conflito', '#878783', 0.07),
      ).toThrow(/apenas um grupo por vez/i)
    })

    it('valida existência de cartões, nome, cor hexadecimal e opacidade', () => {
      const snapshot = makeSnapshot()
      expect(() =>
        createGroup(snapshot, ['livre-1', 'inexistente'], 'Grupo', '#878783', 0.07),
      ).toThrow(/não existem/i)
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-2'], '   ', '#878783', 0.07),
      ).toThrow(/nome do grupo/i)
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-2'], 'Grupo', 'laranja', 0.07),
      ).toThrow(/hexadecimal/i)
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-2'], 'Grupo', '#878783', -0.01),
      ).toThrow(/opacidade/i)
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-2'], 'Grupo', '#878783', 1.1),
      ).toThrow(/opacidade/i)
      expect(() =>
        createGroup(snapshot, ['livre-1', 'livre-2'], 'Grupo', '#878783', Number.NaN),
      ).toThrow(/opacidade/i)
    })
  })

  describe('updateGroup', () => {
    it('atualiza nome, cor e opacidade preservando ordem e conexões', () => {
      const snapshot = makeSnapshot()
      const next = updateGroup(snapshot, 'grupo-dupla', {
        name: '  Rota do Sal  ',
        color: '#3a7bd5',
        fillOpacity: 0,
      })

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.groups.map((g) => g.id)).toEqual(['grupo-dupla', 'grupo-trio'])
      expect(next.groups[0]).toMatchObject({
        id: 'grupo-dupla',
        name: 'Rota do Sal',
        color: '#3A7BD5',
        fillOpacity: 0,
      })
      expect(next.edges).toEqual(snapshot.edges)
      expect(next.nodes).toEqual(snapshot.nodes)
    })

    it('permite limpar cor e opacidade personalizadas para restaurar padrão', () => {
      const snapshot = makeSnapshot()
      const next = updateGroup(snapshot, 'grupo-dupla', {
        color: undefined,
        fillOpacity: undefined,
      })

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.groups[0].color).toBeUndefined()
      expect(next.groups[0].fillOpacity).toBeUndefined()
      expect('color' in next.groups[0]).toBe(false)
      expect('fillOpacity' in next.groups[0]).toBe(false)
    })

    it('retorna o mesmo snapshot quando nenhum campo do grupo mudou', () => {
      const snapshot = makeSnapshot()
      const current = snapshot.groups[0]
      const next = updateGroup(snapshot, current.id, {
        name: `  ${current.name}  `,
        color: current.color?.toLowerCase(),
        fillOpacity: current.fillOpacity,
      })

      expect(next).toBe(snapshot)
    })

    it('lança erro para grupo inexistente ou campos inválidos', () => {
      const snapshot = makeSnapshot()
      expect(() => updateGroup(snapshot, 'nao-existe', { name: 'Novo' })).toThrow(
        /não encontrado/i,
      )
      expect(() => updateGroup(snapshot, 'grupo-dupla', { name: '  ' })).toThrow(/nome do grupo/i)
      expect(() => updateGroup(snapshot, 'grupo-dupla', { color: '#123' })).toThrow(/hexadecimal/i)
      expect(() => updateGroup(snapshot, 'grupo-dupla', { fillOpacity: 2 })).toThrow(/opacidade/i)
    })
  })

  describe('addMembers', () => {
    it('adiciona cartões livres ao grupo existente preservando conexões e membros atuais', () => {
      const snapshot = makeSnapshot()
      const next = addMembers(snapshot, 'grupo-dupla', ['livre-1', 'livre-3'])

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.nodes.find((n) => n.id === 'livre-1')?.groupId).toBe('grupo-dupla')
      expect(next.nodes.find((n) => n.id === 'livre-3')?.groupId).toBe('grupo-dupla')
      expect(next.nodes.find((n) => n.id === 'nota-1')?.groupId).toBe('grupo-dupla')
      expect(next.nodes.find((n) => n.id === 'imagem-1')?.groupId).toBe('grupo-dupla')
      expect(next.edges).toEqual(snapshot.edges)
    })

    it('mantém operação segura quando inclui cartão que já integra o mesmo grupo', () => {
      const snapshot = makeSnapshot()
      const next = addMembers(snapshot, 'grupo-dupla', ['nota-1', 'livre-1'])

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.nodes.find((n) => n.id === 'nota-1')?.groupId).toBe('grupo-dupla')
      expect(next.nodes.find((n) => n.id === 'livre-1')?.groupId).toBe('grupo-dupla')
    })

    it('impede participação simultânea ao rejeitar cartão pertencente a outro grupo', () => {
      const snapshot = makeSnapshot()
      expect(() => addMembers(snapshot, 'grupo-dupla', ['ref-1'])).toThrow(
        /apenas um grupo por vez/i,
      )
      expect(snapshot.nodes.find((n) => n.id === 'ref-1')?.groupId).toBe('grupo-trio')
    })

    it('lança erro para grupo inexistente, lista vazia ou cartão inexistente', () => {
      const snapshot = makeSnapshot()
      expect(() => addMembers(snapshot, 'inexistente', ['livre-1'])).toThrow(/não encontrado/i)
      expect(() => addMembers(snapshot, 'grupo-dupla', [])).toThrow(/pelo menos um cartão/i)
      expect(() => addMembers(snapshot, 'grupo-dupla', ['fantasma'])).toThrow(/não existem/i)
    })
  })

  describe('removeMember', () => {
    it('remove membro de grupo com 3 cartões mantendo o grupo e preservando cartões e conexões', () => {
      const snapshot = makeSnapshot()
      const next = removeMember(snapshot, 'ref-1')

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.nodes).toHaveLength(snapshot.nodes.length)
      expect(next.edges).toEqual(snapshot.edges)
      expect(next.groups.map((g) => g.id)).toEqual(['grupo-dupla', 'grupo-trio'])

      const removed = next.nodes.find((n) => n.id === 'ref-1')
      expect(removed?.groupId).toBeUndefined()
      expect(removed && 'groupId' in removed).toBe(false)
      expect(next.nodes.find((n) => n.id === 'nota-2')?.groupId).toBe('grupo-trio')
      expect(next.nodes.find((n) => n.id === 'forma-1')?.groupId).toBe('grupo-trio')
    })

    it('dissolve o grupo automaticamente quando restar menos de dois membros e limpa groupId do remanescente', () => {
      const snapshot = makeSnapshot()
      const next = removeMember(snapshot, 'nota-1')

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.nodes).toHaveLength(snapshot.nodes.length)
      expect(next.edges).toEqual(snapshot.edges)
      expect(next.groups.map((g) => g.id)).toEqual(['grupo-trio'])

      expect(next.nodes.find((n) => n.id === 'nota-1')?.groupId).toBeUndefined()
      expect(next.nodes.find((n) => n.id === 'imagem-1')?.groupId).toBeUndefined()
      expect(next.nodes.find((n) => n.id === 'ref-1')?.groupId).toBe('grupo-trio')
    })

    it('lança erro quando cartão não existe ou não pertence a nenhum grupo', () => {
      const snapshot = makeSnapshot()
      expect(() => removeMember(snapshot, 'inexistente')).toThrow(/não encontrado/i)
      expect(() => removeMember(snapshot, 'livre-1')).toThrow(/não pertence a nenhum grupo/i)
    })
  })

  describe('ungroup', () => {
    it('remove o grupo, desvincula todos os seus membros e preserva cartões e conexões', () => {
      const snapshot = makeSnapshot()
      const next = ungroup(snapshot, 'grupo-trio')

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.groups.map((g) => g.id)).toEqual(['grupo-dupla'])
      expect(next.nodes).toHaveLength(snapshot.nodes.length)
      expect(next.edges).toEqual(snapshot.edges)

      for (const id of ['ref-1', 'nota-2', 'forma-1']) {
        const node = next.nodes.find((n) => n.id === id)
        expect(node?.groupId).toBeUndefined()
      }
      // Outro grupo permanece intacto
      expect(next.nodes.find((n) => n.id === 'nota-1')?.groupId).toBe('grupo-dupla')
      expect(next.nodes.find((n) => n.id === 'imagem-1')?.groupId).toBe('grupo-dupla')
    })

    it('lança erro ao tentar desagrupar grupo inexistente', () => {
      const snapshot = makeSnapshot()
      expect(() => ungroup(snapshot, 'grupo-inexistente')).toThrow(/não encontrado/i)
    })
  })

  describe('moveGroup', () => {
    it('desloca apenas os membros do grupo pelo delta informado preservando conexões e demais cartões', () => {
      const snapshot = makeSnapshot()
      const next = moveGroup(snapshot, 'grupo-dupla', { x: 45, y: -30 })

      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.nodes.find((n) => n.id === 'nota-1')?.position).toEqual({ x: 145, y: 170 })
      expect(next.nodes.find((n) => n.id === 'imagem-1')?.position).toEqual({ x: 465, y: 170 })

      // Cartões fora do grupo não se movem
      expect(next.nodes.find((n) => n.id === 'ref-1')?.position).toEqual({ x: 760, y: 200 })
      expect(next.nodes.find((n) => n.id === 'livre-1')?.position).toEqual({ x: 100, y: 500 })
      expect(next.edges).toEqual(snapshot.edges)

      // Snapshot original permanece inalterado
      expect(snapshot.nodes.find((n) => n.id === 'nota-1')?.position).toEqual({ x: 100, y: 200 })
    })

    it('lança erro para grupo inexistente, delta inválido ou grupo sem membros', () => {
      const snapshot = makeSnapshot()
      expect(() => moveGroup(snapshot, 'inexistente', { x: 10, y: 10 })).toThrow(/não encontrado/i)
      expect(() => moveGroup(snapshot, 'grupo-dupla', { x: Number.NaN, y: 10 })).toThrow(
        /coordenadas numéricas válidas/i,
      )
      expect(() =>
        moveGroup(snapshot, 'grupo-dupla', { x: 10, y: Number.POSITIVE_INFINITY }),
      ).toThrow(/coordenadas numéricas válidas/i)

      const emptyGroupSnapshot: CanvasSnapshot = {
        ...snapshot,
        groups: [
          ...snapshot.groups,
          {
            id: 'grupo-vazio',
            canvasId: 'canvas-1',
            name: 'Vazio',
            schemaVersion: 1,
            createdAt: 100,
            updatedAt: 100,
          },
        ],
      }
      expect(() => moveGroup(emptyGroupSnapshot, 'grupo-vazio', { x: 10, y: 10 })).toThrow(
        /não possui cartões/i,
      )
    })
  })
})
