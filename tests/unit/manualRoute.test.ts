import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
  validateWorkspaceBackup,
  type WorkspaceBackup,
} from '@/core/domain/backup'
import {
  edgeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type NodeRecord,
  type WorkspaceRecord,
} from '@/core/domain/canvas'
import { translateRoutes } from '@/features/board/edges/routeTranslation'

const NOW = 1_766_400_000_000

function createTextNode(
  id: string,
  x: number,
  y: number,
  options: { canvasId?: string; groupId?: string } = {},
): NodeRecord {
  return {
    id,
    canvasId: options.canvasId ?? 'canvas-1',
    ...(options.groupId !== undefined ? { groupId: options.groupId } : {}),
    type: 'text',
    position: { x, y },
    width: 240,
    height: 140,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    data: {
      title: `Nota ${id}`,
      content: richTextDocument(`Conteúdo ${id}`),
      presentation: 'note',
    },
  }
}

function createEdge(overrides: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id: 'edge-1',
    canvasId: 'canvas-1',
    source: 'node-a',
    target: 'node-b',
    label: 'Rota principal',
    path: 'orthogonal',
    direction: 'forward',
    color: '#6e7bf2',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function createWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-1',
    name: 'Caderno de Rotas',
    description: 'Projeto de validação de trajetos manuais',
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function createSnapshot(edges: EdgeRecord[]): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-1',
      workspaceId: 'ws-1',
      parentCanvasId: null,
      name: 'Mapa Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: NOW,
      updatedAt: NOW,
    },
    nodes: [
      createTextNode('node-a', 100, 100),
      createTextNode('node-b', 460, 260),
    ],
    edges,
    groups: [],
  }
}

describe('manualRoute · validação de schema', () => {
  it('aceita conexões sem manualRoute e com manualRoute válido em ambos os eixos', () => {
    const withoutManual = createEdge()
    const withX = createEdge({ id: 'edge-x', manualRoute: { axis: 'x', position: -120.5 } })
    const withY = createEdge({ id: 'edge-y', manualRoute: { axis: 'y', position: 0 } })

    expect(edgeSchema.parse(withoutManual).manualRoute).toBeUndefined()
    expect(edgeSchema.parse(withX).manualRoute).toEqual({ axis: 'x', position: -120.5 })
    expect(edgeSchema.parse(withY).manualRoute).toEqual({ axis: 'y', position: 0 })
  })

  it('rejeita posições não finitas ou eixo inválido no edgeSchema', () => {
    for (const invalidPosition of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const result = edgeSchema.safeParse(
        createEdge({ manualRoute: { axis: 'x', position: invalidPosition } }),
      )
      expect(result.success).toBe(false)
    }

    const invalidAxis = edgeSchema.safeParse({
      ...createEdge(),
      manualRoute: { axis: 'z', position: 100 },
    })
    expect(invalidAxis.success).toBe(false)
  })
})

describe('translateRoutes', () => {
  it('evita trabalho e retorna o mesmo array quando nenhuma conexão possui manualRoute', () => {
    const before = [createTextNode('node-a', 100, 100), createTextNode('node-b', 400, 200)]
    const after = [createTextNode('node-a', 180, 140), createTextNode('node-b', 480, 240)]
    const edges = [createEdge({ id: 'edge-auto' })]

    const result = translateRoutes(edges, before, after)

    expect(result).toBe(edges)
    expect(result[0]).toBe(edges[0])
  })

  it('mantém manualRoute fixo quando apenas uma extremidade se move', () => {
    const before = [createTextNode('node-a', 100, 100), createTextNode('node-b', 400, 200)]
    const after = [createTextNode('node-a', 160, 120), createTextNode('node-b', 400, 200)]
    const edge = createEdge({ manualRoute: { axis: 'x', position: 250 } })
    const edges = [edge]

    const result = translateRoutes(edges, before, after)

    expect(result).toBe(edges)
    expect(result[0]).toBe(edge)
    expect(result[0].manualRoute).toEqual({ axis: 'x', position: 250 })
  })

  it('mantém manualRoute fixo quando origem e destino se movem por deltas diferentes', () => {
    const before = [createTextNode('node-a', 100, 100), createTextNode('node-b', 400, 200)]
    const after = [createTextNode('node-a', 140, 130), createTextNode('node-b', 440, 250)]
    const edge = createEdge({ manualRoute: { axis: 'x', position: 250 } })
    const edges = [edge]

    const result = translateRoutes(edges, before, after)

    expect(result).toBe(edges)
    expect(result[0]).toBe(edge)
  })

  it('translada posições nos eixos x e y quando ambos os nós se movem pelo mesmo dx e dy', () => {
    const before = [createTextNode('node-a', 100, 100), createTextNode('node-b', 400, 200)]
    const after = [createTextNode('node-a', 175, 60), createTextNode('node-b', 475, 160)]
    const edgeX = createEdge({ id: 'edge-x', manualRoute: { axis: 'x', position: 250 } })
    const edgeY = createEdge({ id: 'edge-y', manualRoute: { axis: 'y', position: 150 } })
    const edgeAuto = createEdge({ id: 'edge-auto' })
    const edges = [edgeX, edgeY, edgeAuto]

    const result = translateRoutes(edges, before, after)

    expect(result).not.toBe(edges)
    expect(result[0]).not.toBe(edgeX)
    expect(result[0].manualRoute).toEqual({ axis: 'x', position: 325 })
    expect(result[1]).not.toBe(edgeY)
    expect(result[1].manualRoute).toEqual({ axis: 'y', position: 110 })
    expect(result[2]).toBe(edgeAuto)
  })

  it('acompanha movimento de grupo e preserva identidade de conexões com nós externos', () => {
    const before = [
      createTextNode('node-a', 100, 100, { groupId: 'grp-1' }),
      createTextNode('node-b', 360, 180, { groupId: 'grp-1' }),
      createTextNode('node-c', 720, 320),
    ]
    const after = [
      createTextNode('node-a', 220, 150, { groupId: 'grp-1' }),
      createTextNode('node-b', 480, 230, { groupId: 'grp-1' }),
      createTextNode('node-c', 720, 320),
    ]
    const internalEdge = createEdge({
      id: 'edge-internal',
      source: 'node-a',
      target: 'node-b',
      manualRoute: { axis: 'x', position: 230 },
    })
    const crossEdge = createEdge({
      id: 'edge-cross',
      source: 'node-b',
      target: 'node-c',
      manualRoute: { axis: 'y', position: 260 },
    })
    const edges = [internalEdge, crossEdge]

    const result = translateRoutes(edges, before, after)

    expect(result).not.toBe(edges)
    expect(result[0].manualRoute).toEqual({ axis: 'x', position: 350 })
    expect(result[1]).toBe(crossEdge)
    expect(result[1].manualRoute).toEqual({ axis: 'y', position: 260 })
  })

  it('preserva identidade quando o deslocamento ocorre apenas no eixo perpendicular ao manualRoute', () => {
    const before = [createTextNode('node-a', 100, 100), createTextNode('node-b', 400, 200)]
    const after = [createTextNode('node-a', 150, 100), createTextNode('node-b', 450, 200)]
    const edgeY = createEdge({ manualRoute: { axis: 'y', position: 180 } })
    const edges = [edgeY]

    const result = translateRoutes(edges, before, after)

    expect(result).toBe(edges)
    expect(result[0]).toBe(edgeY)
  })

  it('tolera ruído de ponto flutuante em translações iguais e ignora nós ausentes', () => {
    const before = [createTextNode('node-a', 100.1, 200.2), createTextNode('node-b', 300.3, 400.4)]
    const after = [
      createTextNode('node-a', 100.1 + 10.2, 200.2 - 5.1),
      createTextNode('node-b', 300.3 + 10.2, 400.4 - 5.1),
    ]
    const edgeMoved = createEdge({
      id: 'edge-moved',
      source: 'node-a',
      target: 'node-b',
      manualRoute: { axis: 'x', position: 200 },
    })
    const edgeMissingNode = createEdge({
      id: 'edge-missing',
      source: 'node-a',
      target: 'node-inexistente',
      manualRoute: { axis: 'y', position: 250 },
    })

    const result = translateRoutes([edgeMoved, edgeMissingNode], before, after)

    expect(result[0].manualRoute?.position).toBeCloseTo(210.2, 10)
    expect(result[1]).toBe(edgeMissingNode)
  })
})

describe('backup · roundtrip e validação de manualRoute', () => {
  it('preserva manualRoute opcional e conexões sem manualRoute no roundtrip e no remapeamento', () => {
    const workspace = createWorkspace()
    const edgeWithX = createEdge({
      id: 'edge-x',
      description: 'Desvia do cartão central',
      manualRoute: { axis: 'x', position: 280.25 },
    })
    const edgeWithY = createEdge({
      id: 'edge-y',
      direction: 'reverse',
      manualRoute: { axis: 'y', position: -40 },
    })
    const edgeWithoutManual = createEdge({
      id: 'edge-auto',
      direction: 'none',
    })

    const json = serializeWorkspaceBackup(
      workspace,
      [createSnapshot([edgeWithX, edgeWithY, edgeWithoutManual])],
      NOW,
    )
    const parsed = parseWorkspaceBackup(json)

    const [parsedX, parsedY, parsedAuto] = parsed.canvases[0].edges
    expect(parsedX.manualRoute).toEqual({ axis: 'x', position: 280.25 })
    expect(parsedX.description).toBe('Desvia do cartão central')
    expect(parsedY.manualRoute).toEqual({ axis: 'y', position: -40 })
    expect(parsedY.direction).toBe('reverse')
    expect(parsedAuto.manualRoute).toBeUndefined()
    expect('manualRoute' in parsedAuto).toBe(false)

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Caderno de Rotas (cópia)', () => `id-${++seq}`)
    const [remappedX, remappedY, remappedAuto] = remapped.canvases[0].edges

    expect(remappedX.manualRoute).toEqual({ axis: 'x', position: 280.25 })
    expect(remappedX.manualRoute).not.toBe(parsedX.manualRoute)
    expect(remappedY.manualRoute).toEqual({ axis: 'y', position: -40 })
    expect(remappedAuto.manualRoute).toBeUndefined()
    expect('manualRoute' in remappedAuto).toBe(false)
  })

  it('rejeita manualRoute com posição não finita ou campos extras no backup', () => {
    const baseBackup: WorkspaceBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: NOW,
      workspace: createWorkspace(),
      canvases: [createSnapshot([createEdge({ manualRoute: { axis: 'x', position: 240 } })])],
    }

    for (const invalidPosition of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const invalidBackup: WorkspaceBackup = {
        ...baseBackup,
        canvases: [
          createSnapshot([createEdge({ manualRoute: { axis: 'x', position: invalidPosition } })]),
        ],
      }
      expect(() => validateWorkspaceBackup(invalidBackup)).toThrow()
    }

    const withNullPosition = JSON.stringify({
      ...baseBackup,
      canvases: [
        createSnapshot([
          {
            ...createEdge(),
            manualRoute: { axis: 'y', position: null },
          } as unknown as EdgeRecord,
        ]),
      ],
    })
    expect(() => parseWorkspaceBackup(withNullPosition)).toThrow()

    const withExtraField = JSON.stringify({
      ...baseBackup,
      canvases: [
        createSnapshot([
          {
            ...createEdge(),
            manualRoute: { axis: 'x', position: 240, extra: true },
          } as unknown as EdgeRecord,
        ]),
      ],
    })
    expect(() => parseWorkspaceBackup(withExtraField)).toThrow()
  })
})
