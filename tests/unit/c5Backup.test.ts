import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from '@/core/domain/backup'
import {
  canvasSnapshotSchema,
  edgeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type NodeRecord,
  type WorkspaceRecord,
} from '@/core/domain/canvas'

const STAMP = 1_766_600_000_000

function makeWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-c5',
    name: 'Caderno C5',
    description: 'Projeto descartável para validação do contrato de conexões C5.',
    createdAt: STAMP,
    updatedAt: STAMP,
  }
}

function makeTextNode(id: string, title: string, x: number): NodeRecord {
  return {
    id,
    canvasId: 'canvas-raiz',
    type: 'text',
    position: { x, y: 160 },
    width: 240,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    data: {
      title,
      content: richTextDocument(`Conteúdo de ${title}.`),
      presentation: 'note',
      descriptionState: 'open',
    },
  }
}

function makeEdge(overrides: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id: 'edge-c5-1',
    canvasId: 'canvas-raiz',
    source: 'nota-origem',
    target: 'nota-destino',
    sourceHandle: 'right',
    targetHandle: 'left',
    label: 'sinaliza',
    description: 'Conexão de referência do C5.',
    path: 'rounded',
    direction: 'both',
    color: '#878783',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  }
}

function makeSnapshot(edges: EdgeRecord[], nodes?: NodeRecord[]): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-raiz',
      workspaceId: 'ws-c5',
      parentCanvasId: null,
      name: 'Quadro Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    nodes: nodes ?? [
      makeTextNode('nota-origem', 'Cais Velho', 80),
      makeTextNode('nota-destino', 'Farol do Norte', 460),
      makeTextNode('nota-auxiliar', 'A última vigília', 840),
    ],
    edges,
    groups: [],
  }
}

function makeRawBackup(edges: unknown[]) {
  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: STAMP,
    workspace: makeWorkspace(),
    canvases: [
      {
        canvas: {
          id: 'canvas-raiz',
          workspaceId: 'ws-c5',
          parentCanvasId: null,
          name: 'Quadro Principal',
          description: '',
          viewport: { x: 0, y: 0, zoom: 1 },
          createdAt: STAMP,
          updatedAt: STAMP,
        },
        nodes: [
          makeTextNode('nota-origem', 'Cais Velho', 80),
          makeTextNode('nota-destino', 'Farol do Norte', 460),
          makeTextNode('nota-auxiliar', 'A última vigília', 840),
        ],
        edges,
        groups: [],
      },
    ],
  }
}

describe('contrato C5 em domínio e backup de conexões', () => {
  it('aceita e preserva direction both, strokeWidth (0.5..8), strokePattern e labelPosition nos quatro trajetos', () => {
    const edges: EdgeRecord[] = [
      makeEdge({
        id: 'edge-rounded',
        source: 'nota-origem',
        target: 'nota-destino',
        path: 'rounded',
        direction: 'both',
        strokeWidth: 0.5,
        strokePattern: 'solid',
        labelPosition: { t: 0, offset: -36.5 },
      }),
      makeEdge({
        id: 'edge-orthogonal',
        source: 'nota-destino',
        target: 'nota-auxiliar',
        path: 'orthogonal',
        direction: 'forward',
        strokeWidth: 1.5,
        strokePattern: 'dashed',
        labelPosition: { t: 0.5, offset: 0 },
        manualRoute: { axis: 'x', position: 640 },
      }),
      makeEdge({
        id: 'edge-straight',
        source: 'nota-origem',
        target: 'nota-auxiliar',
        path: 'straight',
        direction: 'reverse',
        strokeWidth: 4.25,
        strokePattern: 'dotted',
        labelPosition: { t: 1, offset: 48 },
      }),
      makeEdge({
        id: 'edge-bezier',
        source: 'nota-auxiliar',
        target: 'nota-origem',
        path: 'bezier',
        direction: 'both',
        strokeWidth: 8,
        strokePattern: 'dashed',
        labelPosition: { t: 0.25, offset: -18 },
        color: '#EF4E03',
      }),
    ]

    for (const edge of edges) {
      expect(edgeSchema.parse(edge)).toEqual(edge)
    }

    const serialized = serializeWorkspaceBackup(makeWorkspace(), [makeSnapshot(edges)], STAMP)
    const parsed = parseWorkspaceBackup(serialized)
    const validatedSnapshot = canvasSnapshotSchema.parse(parsed.canvases[0])
    expect(validatedSnapshot.edges).toEqual(edges)

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Caderno C5 Restaurado', () => `novo-${++seq}`)
    const remappedEdges = remapped.canvases[0].edges
    expect(remappedEdges).toHaveLength(4)

    expect(remappedEdges[0]).toMatchObject({
      path: 'rounded',
      direction: 'both',
      strokeWidth: 0.5,
      strokePattern: 'solid',
      labelPosition: { t: 0, offset: -36.5 },
      label: 'sinaliza',
      description: 'Conexão de referência do C5.',
    })
    expect(remappedEdges[1]).toMatchObject({
      path: 'orthogonal',
      direction: 'forward',
      strokeWidth: 1.5,
      strokePattern: 'dashed',
      labelPosition: { t: 0.5, offset: 0 },
      manualRoute: { axis: 'x', position: 640 },
    })
    expect(remappedEdges[2]).toMatchObject({
      path: 'straight',
      direction: 'reverse',
      strokeWidth: 4.25,
      strokePattern: 'dotted',
      labelPosition: { t: 1, offset: 48 },
    })
    expect(remappedEdges[3]).toMatchObject({
      path: 'bezier',
      direction: 'both',
      strokeWidth: 8,
      strokePattern: 'dashed',
      labelPosition: { t: 0.25, offset: -18 },
      color: '#EF4E03',
    })

    // Confirma que IDs de conexão, canvas e pontas foram remapeados sem perder a topologia
    const nodeIds = new Set(remapped.canvases[0].nodes.map((node) => node.id))
    for (const remappedEdge of remappedEdges) {
      expect(remappedEdge.id).not.toMatch(/^edge-/)
      expect(remappedEdge.canvasId).toBe(remapped.canvases[0].canvas.id)
      expect(nodeIds.has(remappedEdge.source)).toBe(true)
      expect(nodeIds.has(remappedEdge.target)).toBe(true)
      expect(remappedEdge.source).not.toBe(remappedEdge.target)
    }
  })

  it('mantém restauração legada de backups v1 sem strokeWidth, strokePattern ou labelPosition', () => {
    const legacyEdges = [
      {
        id: 'edge-legada-none',
        canvasId: 'canvas-raiz',
        source: 'nota-origem',
        target: 'nota-destino',
        sourceHandle: 'right',
        targetHandle: 'left',
        label: 'liga',
        path: 'rounded',
        direction: 'none',
        color: '#878783',
        createdAt: STAMP,
        updatedAt: STAMP,
      },
      {
        id: 'edge-legada-forward',
        canvasId: 'canvas-raiz',
        source: 'nota-destino',
        target: 'nota-auxiliar',
        label: 'guia',
        description: 'Registro legado antes do C5.',
        path: 'orthogonal',
        direction: 'forward',
        color: '#5A81B3',
        manualRoute: { axis: 'y', position: 240 },
        createdAt: STAMP,
        updatedAt: STAMP,
      },
      {
        id: 'edge-legada-reverse',
        canvasId: 'canvas-raiz',
        source: 'nota-origem',
        target: 'nota-auxiliar',
        label: 'retorna',
        path: 'bezier',
        direction: 'reverse',
        color: '#EF4E03',
        createdAt: STAMP,
        updatedAt: STAMP,
      },
    ]

    const parsed = parseWorkspaceBackup(JSON.stringify(makeRawBackup(legacyEdges)))
    const validatedSnapshot = canvasSnapshotSchema.parse(parsed.canvases[0])
    expect(validatedSnapshot.edges).toHaveLength(3)

    for (const edge of validatedSnapshot.edges) {
      expect(edge.strokeWidth).toBeUndefined()
      expect(edge.strokePattern).toBeUndefined()
      expect(edge.labelPosition).toBeUndefined()
      expect('strokeWidth' in edge).toBe(false)
      expect('strokePattern' in edge).toBe(false)
      expect('labelPosition' in edge).toBe(false)
    }

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Legado C5 Importado', () => `legado-${++seq}`)
    const remappedEdges = remapped.canvases[0].edges
    expect(remappedEdges).toHaveLength(3)
    expect(remappedEdges.map((edge) => edge.direction)).toEqual(['none', 'forward', 'reverse'])
    expect(remappedEdges[1].description).toBe('Registro legado antes do C5.')
    expect(remappedEdges[1].manualRoute).toEqual({ axis: 'y', position: 240 })

    for (const edge of remappedEdges) {
      expect(edge.strokeWidth).toBeUndefined()
      expect(edge.strokePattern).toBeUndefined()
      expect(edge.labelPosition).toBeUndefined()
    }
  })

  it('rejeita valores fora do contrato para direction, strokeWidth, strokePattern e labelPosition', () => {
    const invalidDirections: unknown[] = ['bidirectional', 'all', 'backward', '', 2, null]
    for (const direction of invalidDirections) {
      const candidate = { ...makeEdge(), direction }
      expect(() => edgeSchema.parse(candidate)).toThrow()
      expect(() => parseWorkspaceBackup(JSON.stringify(makeRawBackup([candidate])))).toThrow()
    }

    const invalidStrokeWidths: unknown[] = [0, -1, 0.49, 8.01, 16, '2', null]
    for (const strokeWidth of invalidStrokeWidths) {
      const candidate = { ...makeEdge(), strokeWidth }
      expect(() => edgeSchema.parse(candidate)).toThrow()
      expect(() => parseWorkspaceBackup(JSON.stringify(makeRawBackup([candidate])))).toThrow()
    }

    // Valores não finitos em strokeWidth no domínio
    expect(() => edgeSchema.parse({ ...makeEdge(), strokeWidth: Number.NaN })).toThrow()
    expect(() =>
      edgeSchema.parse({ ...makeEdge(), strokeWidth: Number.POSITIVE_INFINITY }),
    ).toThrow()
    expect(() =>
      edgeSchema.parse({ ...makeEdge(), strokeWidth: Number.NEGATIVE_INFINITY }),
    ).toThrow()

    const invalidPatterns: unknown[] = ['dash', 'dot', 'double', 'none', '', 1, null]
    for (const strokePattern of invalidPatterns) {
      const candidate = { ...makeEdge(), strokePattern }
      expect(() => edgeSchema.parse(candidate)).toThrow()
      expect(() => parseWorkspaceBackup(JSON.stringify(makeRawBackup([candidate])))).toThrow()
    }

    const invalidLabelPositions: unknown[] = [
      { t: -0.01, offset: 0 },
      { t: 1.01, offset: 0 },
      { t: 0.5 },
      { offset: 12 },
      { t: '0.5', offset: 0 },
      { t: 0.5, offset: '12' },
      { t: 0.5, offset: 12, extra: true },
      null,
      'center',
    ]
    for (const labelPosition of invalidLabelPositions) {
      const candidate = { ...makeEdge(), labelPosition }
      expect(() => edgeSchema.parse(candidate)).toThrow()
      expect(() => parseWorkspaceBackup(JSON.stringify(makeRawBackup([candidate])))).toThrow()
    }

    // Valores não finitos em labelPosition no domínio
    expect(() =>
      edgeSchema.parse({ ...makeEdge(), labelPosition: { t: Number.NaN, offset: 0 } }),
    ).toThrow()
    expect(() =>
      edgeSchema.parse({
        ...makeEdge(),
        labelPosition: { t: 0.5, offset: Number.POSITIVE_INFINITY },
      }),
    ).toThrow()
    expect(() =>
      edgeSchema.parse({
        ...makeEdge(),
        labelPosition: { t: 0.5, offset: Number.NEGATIVE_INFINITY },
      }),
    ).toThrow()
  })

  it('rejeita campos extras na conexão e versões incompatíveis no backup estrito', () => {
    const edgeWithUnknownField = {
      ...makeEdge({
        direction: 'both',
        strokeWidth: 2.5,
        strokePattern: 'dashed',
        labelPosition: { t: 0.4, offset: 16 },
      }),
      unknownAppearanceField: 'invalido',
    }

    expect(() =>
      parseWorkspaceBackup(JSON.stringify(makeRawBackup([edgeWithUnknownField]))),
    ).toThrow()

    const incompatibleVersionBackup = {
      ...makeRawBackup([makeEdge()]),
      schemaVersion: 2,
    }

    expect(() => parseWorkspaceBackup(JSON.stringify(incompatibleVersionBackup))).toThrow(
      'Versão de backup não suportada: 2.',
    )
  })
})

describe('C6 · trajetos no backup', () => {
  it('mantém a dobra F07 e a sequência de eixos na cópia importada', () => {
    const manualRoute = { axis: 'x', position: 350, bends: [{ axis: 'y', position: -48 }, { axis: 'x', position: 512 }] } as const
    const bezierControls = { source: { x: -50, y: 35 }, target: { x: 22, y: -60 } }
    const edge = makeEdge({ bezierControls, manualRoute: { ...manualRoute, bends: [...manualRoute.bends] } })
    const backup = parseWorkspaceBackup(serializeWorkspaceBackup(makeWorkspace(), [makeSnapshot([edge])], STAMP))
    let id = 0
    const imported = remapWorkspaceBackup(backup, 'C6', () => 'c6-' + ++id)
    expect(imported.canvases[0].edges[0].bezierControls).toEqual(bezierControls)
    expect(imported.canvases[0].edges[0].manualRoute).toEqual(manualRoute)
    expect(imported.canvases[0].edges[0].manualRoute?.bends).not.toBe(backup.canvases[0].edges[0].manualRoute?.bends)
    const legacy = { axis: 'y', position: 120 } as const
    expect(edgeSchema.parse(makeEdge({ manualRoute: legacy })).manualRoute).toEqual(legacy)
    const invalid = { ...edge, manualRoute: { ...manualRoute, bends: [{ axis: 'z', position: 90 }] } }
    expect(() => parseWorkspaceBackup(JSON.stringify(makeRawBackup([invalid])))).toThrow()
  })
})
