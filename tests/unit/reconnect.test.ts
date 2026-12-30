import { describe, expect, it } from 'vitest'
import {
  canvasSnapshotSchema,
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
} from '../../src/core/domain/canvas'
import { reconnectEndpoint, SIDE_HANDLES } from '../../src/features/board/edges/reconnect'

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
    groups: [],
    nodes: [
      {
        id: 'nota-1',
        canvasId: 'canvas-1',
        type: 'text',
        position: { x: 100, y: 120 },
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Origem',
          content: richTextDocument('Cartão A'),
          presentation: 'note',
        },
      },
      {
        id: 'nota-2',
        canvasId: 'canvas-1',
        type: 'text',
        position: { x: 420, y: 120 },
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Destino atual',
          content: richTextDocument('Cartão B'),
          presentation: 'note',
        },
      },
      {
        id: 'forma-1',
        canvasId: 'canvas-1',
        type: 'shape',
        position: { x: 420, y: 340 },
        width: 200,
        height: 120,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          kind: 'rectangle',
          title: 'Alternativo',
        },
      },
      {
        id: 'nota-4',
        canvasId: 'canvas-1',
        type: 'text',
        position: { x: 100, y: 340 },
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Quarto cartão',
          content: richTextDocument('Cartão D'),
          presentation: 'free',
        },
      },
    ],
    edges: [
      {
        id: 'edge-1',
        canvasId: 'canvas-1',
        source: 'nota-1',
        target: 'nota-2',
        sourceHandle: 'right',
        targetHandle: 'left',
        label: 'depende de',
        description: 'Relação principal entre os dois cartões',
        path: 'orthogonal',
        direction: 'forward',
        color: '#EF4E03',
        createdAt: 100,
        updatedAt: 150,
      },
      {
        id: 'edge-2',
        canvasId: 'canvas-1',
        source: 'nota-4',
        target: 'nota-1',
        sourceHandle: 'top',
        targetHandle: 'bottom',
        label: 'referencia',
        path: 'bezier',
        direction: 'reverse',
        color: '#878783',
        createdAt: 110,
        updatedAt: 160,
      },
      {
        id: 'edge-3',
        canvasId: 'canvas-1',
        source: 'nota-2',
        target: 'forma-1',
        label: '',
        path: 'rounded',
        direction: 'none',
        color: '#878783',
        createdAt: 120,
        updatedAt: 170,
      },
    ],
  }
}

describe('reconnectEndpoint', () => {
  it('reconecta a ponta target para outro cartão e conector preservando identidade e metadados', () => {
    const snapshot = makeSnapshot()
    const next = reconnectEndpoint(snapshot, 'edge-1', 'target', 'forma-1', 'top')

    expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
    expect(next).not.toBe(snapshot)
    expect(next.nodes).toBe(snapshot.nodes)
    expect(next.groups).toBe(snapshot.groups)
    expect(next.edges).toHaveLength(snapshot.edges.length)

    const updated = next.edges[0]
    expect(updated).toMatchObject({
      id: 'edge-1',
      canvasId: 'canvas-1',
      source: 'nota-1',
      sourceHandle: 'right',
      target: 'forma-1',
      targetHandle: 'top',
      label: 'depende de',
      description: 'Relação principal entre os dois cartões',
      path: 'orthogonal',
      direction: 'forward',
      color: '#EF4E03',
      createdAt: 100,
    })
    expect(updated.updatedAt).toBeGreaterThanOrEqual(150)

    // Outras conexões e snapshot original permanecem intactos
    expect(next.edges[1]).toBe(snapshot.edges[1])
    expect(next.edges[2]).toBe(snapshot.edges[2])
    expect(snapshot.edges[0].target).toBe('nota-2')
    expect(snapshot.edges[0].targetHandle).toBe('left')
  })

  it('reconecta a ponta source sem inverter source e target mesmo com direção reverse', () => {
    const snapshot = makeSnapshot()
    const next = reconnectEndpoint(snapshot, 'edge-2', 'source', 'forma-1', 'left')

    expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
    const updated = next.edges.find((edge) => edge.id === 'edge-2')
    expect(updated).toMatchObject({
      id: 'edge-2',
      source: 'forma-1',
      sourceHandle: 'left',
      target: 'nota-1',
      targetHandle: 'bottom',
      label: 'referencia',
      path: 'bezier',
      direction: 'reverse',
      color: '#878783',
      createdAt: 110,
    })
  })

  it('aceita os quatro conectores laterais válidos e permite trocar apenas o conector no mesmo par', () => {
    let current = makeSnapshot()
    for (const side of SIDE_HANDLES) {
      const next = reconnectEndpoint(current, 'edge-1', 'target', 'nota-2', side)
      expect(() => canvasSnapshotSchema.parse(next)).not.toThrow()
      expect(next.edges[0].source).toBe('nota-1')
      expect(next.edges[0].target).toBe('nota-2')
      expect(next.edges[0].targetHandle).toBe(side)
      current = next
    }
  })

  it('preserva campos extras desconhecidos de rota presentes na conexão', () => {
    type EdgeWithRouteFields = EdgeRecord & {
      waypoints?: Array<{ x: number; y: number }>
      routeOffset?: number
    }

    const snapshot = makeSnapshot()
    const edgeWithRoute: EdgeWithRouteFields = {
      ...snapshot.edges[0],
      waypoints: [
        { x: 260, y: 190 },
        { x: 340, y: 260 },
      ],
      routeOffset: 42,
    }
    const snapshotWithRoute: CanvasSnapshot = {
      ...snapshot,
      edges: [edgeWithRoute, ...snapshot.edges.slice(1)],
    }

    const next = reconnectEndpoint(snapshotWithRoute, 'edge-1', 'target', 'forma-1', 'bottom')
    const updated = next.edges[0] as EdgeWithRouteFields

    expect(updated.target).toBe('forma-1')
    expect(updated.targetHandle).toBe('bottom')
    expect(updated.waypoints).toEqual([
      { x: 260, y: 190 },
      { x: 340, y: 260 },
    ])
    expect(updated.routeOffset).toBe(42)
  })

  it('retorna o mesmo snapshot por referência em no-op compatível com histórico', () => {
    const snapshot = makeSnapshot()

    const sameSource = reconnectEndpoint(snapshot, 'edge-1', 'source', 'nota-1', 'right')
    expect(sameSource).toBe(snapshot)

    const sameTarget = reconnectEndpoint(snapshot, 'edge-1', 'target', 'nota-2', 'left')
    expect(sameTarget).toBe(snapshot)
  })

  it('atualiza a conexão quando o cartão é o mesmo mas o conector anterior estava ausente', () => {
    const snapshot = makeSnapshot()
    const next = reconnectEndpoint(snapshot, 'edge-3', 'source', 'nota-2', 'bottom')

    expect(next).not.toBe(snapshot)
    const updated = next.edges.find((edge) => edge.id === 'edge-3')
    expect(updated?.source).toBe('nota-2')
    expect(updated?.sourceHandle).toBe('bottom')
    expect(updated?.target).toBe('forma-1')
  })

  it('rejeita autoenlace ao reconectar origem ou destino no mesmo cartão da outra ponta', () => {
    const snapshot = makeSnapshot()

    expect(() => reconnectEndpoint(snapshot, 'edge-1', 'target', 'nota-1', 'left')).toThrow(
      /ele mesmo/i,
    )
    expect(() => reconnectEndpoint(snapshot, 'edge-1', 'source', 'nota-2', 'right')).toThrow(
      /ele mesmo/i,
    )
  })

  it('rejeita duplicação do mesmo par não ordenado excluindo apenas a conexão atual', () => {
    const snapshot = makeSnapshot()

    // edge-2 já conecta nota-4 -> nota-1; mover target de edge-1 para nota-4 gera nota-1 -> nota-4 (par inverso)
    expect(() => reconnectEndpoint(snapshot, 'edge-1', 'target', 'nota-4', 'top')).toThrow(
      /já existe uma conexão/i,
    )

    // edge-3 já conecta nota-2 -> forma-1; mover source de edge-1 para forma-1 gera forma-1 -> nota-2 (par inverso)
    expect(() => reconnectEndpoint(snapshot, 'edge-1', 'source', 'forma-1', 'top')).toThrow(
      /já existe uma conexão/i,
    )

    // edge-1 já conecta nota-1 -> nota-2; mover source de edge-3 para nota-1 gera nota-1 -> forma-1 (válido),
    // mas mover target de edge-2 (nota-4 -> nota-1) com source=nota-2 seria duplicata se já existir nota-1 <-> nota-2
    expect(() => reconnectEndpoint(snapshot, 'edge-2', 'source', 'nota-2', 'left')).toThrow(
      /já existe uma conexão/i,
    )
  })

  it('rejeita conectores fora de top, bottom, left e right', () => {
    const snapshot = makeSnapshot()

    for (const invalidHandle of ['', 'center', 'TOP', ' right ', 'top-left', 'north']) {
      expect(() =>
        reconnectEndpoint(snapshot, 'edge-1', 'target', 'forma-1', invalidHandle),
      ).toThrow(/conector inválido/i)
    }
  })

  it('rejeita conexão inexistente, cartão inexistente, IDs vazios e extremidade inválida', () => {
    const snapshot = makeSnapshot()

    expect(() => reconnectEndpoint(snapshot, '', 'target', 'forma-1', 'top')).toThrow(
      /identificador da conexão/i,
    )
    expect(() => reconnectEndpoint(snapshot, 'edge-inexistente', 'target', 'forma-1', 'top')).toThrow(
      /conexão não encontrada/i,
    )
    expect(() => reconnectEndpoint(snapshot, 'edge-1', 'target', '', 'top')).toThrow(
      /identificador do cartão/i,
    )
    expect(() =>
      reconnectEndpoint(snapshot, 'edge-1', 'target', 'cartao-inexistente', 'top'),
    ).toThrow(/elemento de destino não encontrado/i)
    expect(() =>
      reconnectEndpoint(snapshot, 'edge-1', 'middle' as 'target', 'forma-1', 'top'),
    ).toThrow(/extremidade da conexão inválida/i)
  })

  it('valida que a conexão e ambos os cartões pertencem ao mesmo canvas do snapshot', () => {
    const snapshot = makeSnapshot()

    const foreignEdgeSnapshot: CanvasSnapshot = {
      ...snapshot,
      edges: [
        { ...snapshot.edges[0], canvasId: 'canvas-outro' },
        ...snapshot.edges.slice(1),
      ],
    }
    expect(() =>
      reconnectEndpoint(foreignEdgeSnapshot, 'edge-1', 'target', 'forma-1', 'top'),
    ).toThrow(/não pertence a este canvas/i)

    const foreignTargetSnapshot: CanvasSnapshot = {
      ...snapshot,
      nodes: snapshot.nodes.map((node) =>
        node.id === 'forma-1' ? { ...node, canvasId: 'canvas-outro' } : node,
      ),
    }
    expect(() =>
      reconnectEndpoint(foreignTargetSnapshot, 'edge-1', 'target', 'forma-1', 'top'),
    ).toThrow(/não pertence a este canvas/i)

    const foreignFixedEndSnapshot: CanvasSnapshot = {
      ...snapshot,
      nodes: snapshot.nodes.map((node) =>
        node.id === 'nota-1' ? { ...node, canvasId: 'canvas-outro' } : node,
      ),
    }
    expect(() =>
      reconnectEndpoint(foreignFixedEndSnapshot, 'edge-1', 'target', 'forma-1', 'top'),
    ).toThrow(/outra extremidade da conexão/i)

    const missingFixedEndSnapshot: CanvasSnapshot = {
      ...snapshot,
      nodes: snapshot.nodes.filter((node) => node.id !== 'nota-1'),
    }
    expect(() =>
      reconnectEndpoint(missingFixedEndSnapshot, 'edge-1', 'target', 'forma-1', 'top'),
    ).toThrow(/outra extremidade da conexão/i)
  })
})
