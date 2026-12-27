import { describe, expect, it } from 'vitest'
import { richTextDocument, type CanvasSnapshot } from '../../src/core/domain/canvas'
import {
  DEFAULT_DUPLICATE_OFFSET,
  canDeleteNode,
  canDuplicateNode,
  deleteCardInSnapshot,
  duplicateCardInSnapshot,
  isDemoSnapshot,
} from '../../src/features/board/cardActions'
import { demoIds } from '../../src/infrastructure/database/dexie/demo-data'

function makeSnapshot(workspaceId = 'ws-pessoal'): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-1',
      workspaceId,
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
        id: 'nota-3',
        canvasId: 'canvas-1',
        groupId: 'grupo-trio',
        type: 'text',
        position: { x: 1040, y: 380 },
        width: 240,
        height: 120,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota três',
          content: richTextDocument('Corpo 3'),
          presentation: 'note',
        },
      },
      {
        id: 'sub-1',
        canvasId: 'canvas-1',
        type: 'subcanvas',
        position: { x: 100, y: 480 },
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
        target: 'sub-1',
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
    ],
  }
}

describe('cardActions', () => {
  it('identifica snapshot de demonstração apenas quando workspaceId === demoIds.workspace', () => {
    expect(isDemoSnapshot(makeSnapshot(demoIds.workspace))).toBe(true)
    expect(isDemoSnapshot(makeSnapshot('ws-pessoal'))).toBe(false)
  })

  it('permite duplicar e excluir text, image e reference, bloqueando subcanvas', () => {
    const snapshot = makeSnapshot()
    for (const node of snapshot.nodes) {
      if (node.type === 'subcanvas') {
        expect(canDuplicateNode(node)).toBe(false)
        expect(canDeleteNode(node)).toBe(false)
      } else {
        expect(canDuplicateNode(node)).toBe(true)
        expect(canDeleteNode(node)).toBe(true)
      }
    }
  })

  it('duplica nota de texto com novo id, offset, sem arestas, sem groupId e com clone profundo de conteúdo', () => {
    const snapshot = makeSnapshot()
    const result = duplicateCardInSnapshot(snapshot, 'nota-1', {
      createId: () => 'nota-copia',
      now: 500,
    })

    expect(result).not.toBeNull()
    expect(result!.duplicatedNode.id).toBe('nota-copia')
    expect(result!.duplicatedNode.position).toEqual({
      x: 100 + DEFAULT_DUPLICATE_OFFSET.x,
      y: 200 + DEFAULT_DUPLICATE_OFFSET.y,
    })
    expect(result!.duplicatedNode.groupId).toBeUndefined()
    expect(result!.duplicatedNode.createdAt).toBe(500)
    expect(result!.duplicatedNode.updatedAt).toBe(500)
    expect(result!.snapshot.nodes).toHaveLength(snapshot.nodes.length + 1)
    expect(result!.snapshot.edges).toEqual(snapshot.edges)

    // Garante independência do conteúdo clonado
    if (result!.duplicatedNode.type === 'text') {
      result!.duplicatedNode.data.content.content?.[0]?.content?.[0] &&
        (result!.duplicatedNode.data.content.content[0].content[0].text = 'Editado')
    }
    const original = snapshot.nodes.find((n) => n.id === 'nota-1')
    expect(original?.type === 'text' && original.data.content.content?.[0]?.content?.[0]?.text).toBe(
      'Texto original',
    )
  })

  it('duplica imagem e referência preservando dados e sem copiar conexões', () => {
    const snapshot = makeSnapshot()

    const imgDup = duplicateCardInSnapshot(snapshot, 'imagem-1', {
      createId: () => 'imagem-copia',
      offset: { x: 40, y: 24 },
    })
    expect(imgDup).not.toBeNull()
    expect(imgDup!.duplicatedNode.type).toBe('image')
    expect(imgDup!.duplicatedNode.position).toEqual({ x: 460, y: 224 })
    if (imgDup!.duplicatedNode.type === 'image') {
      expect(imgDup!.duplicatedNode.data).toEqual({
        title: 'Cais Velho',
        description: 'Vista do cais',
        src: '/cais.png',
      })
    }
    expect(imgDup!.snapshot.edges).toHaveLength(snapshot.edges.length)

    const refDup = duplicateCardInSnapshot(snapshot, 'ref-1', {
      createId: () => 'ref-copia',
    })
    expect(refDup).not.toBeNull()
    expect(refDup!.duplicatedNode.type).toBe('reference')
    if (refDup!.duplicatedNode.type === 'reference') {
      expect(refDup!.duplicatedNode.data).toEqual({
        title: 'Mapa do arquipélago',
        targetCanvasId: 'canvas-mapa',
        description: 'Atalho cruzado',
      })
    }
    expect(refDup!.snapshot.edges).toHaveLength(snapshot.edges.length)
  })

  it('recusa duplicar ou excluir cartão de subcanvas', () => {
    const snapshot = makeSnapshot()
    expect(duplicateCardInSnapshot(snapshot, 'sub-1')).toBeNull()
    expect(deleteCardInSnapshot(snapshot, 'sub-1')).toBeNull()
  })

  it('exclui cartão, remove arestas incidentes e dissolve grupo que ficou singleton', () => {
    const snapshot = makeSnapshot()
    const result = deleteCardInSnapshot(snapshot, 'nota-1')

    expect(result).not.toBeNull()
    expect(result!.removedNode.id).toBe('nota-1')
    expect(result!.removedEdgeCount).toBe(1)
    expect(result!.dissolvedGroupIds).toEqual(['grupo-dupla'])

    // Nó removido e aresta incidente removida
    expect(result!.snapshot.nodes.some((n) => n.id === 'nota-1')).toBe(false)
    expect(result!.snapshot.edges.map((e) => e.id)).toEqual(['edge-2', 'edge-3'])

    // Grupo dupla foi dissolvido e o membro restante perdeu groupId
    expect(result!.snapshot.groups.map((g) => g.id)).toEqual(['grupo-trio'])
    const survivingMember = result!.snapshot.nodes.find((n) => n.id === 'imagem-1')
    expect(survivingMember?.groupId).toBeUndefined()
  })

  it('preserva grupo que ainda mantém dois ou mais membros após exclusão', () => {
    const snapshot = makeSnapshot()
    const result = deleteCardInSnapshot(snapshot, 'ref-1')

    expect(result).not.toBeNull()
    expect(result!.removedEdgeCount).toBe(1)
    expect(result!.dissolvedGroupIds).toEqual([])
    expect(result!.snapshot.groups.map((g) => g.id)).toEqual(['grupo-dupla', 'grupo-trio'])
    expect(result!.snapshot.nodes.find((n) => n.id === 'nota-2')?.groupId).toBe('grupo-trio')
    expect(result!.snapshot.nodes.find((n) => n.id === 'nota-3')?.groupId).toBe('grupo-trio')
  })
})
