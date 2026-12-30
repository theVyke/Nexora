import { describe, expect, it } from 'vitest'
import {
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from '@/core/domain/backup'
import {
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type ImageNodeRecord,
  type TextNodeRecord,
  type WorkspaceRecord,
} from '@/core/domain/canvas'
import {
  applyEdgeStyleBatch,
  applyExtractedNodeStyle,
  applyNodeStyleBatch,
  applyPresetToNewNode,
  extractNodeStyle,
  resolveScopedDefaultStyle,
  toNodeStylePreset,
} from '@/features/board/nodeStyle'

function makeTextNode(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'n1',
    canvasId: 'c1',
    position: { x: 10, y: 20 },
    width: 240,
    height: 160,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    type: 'text',
    data: {
      title: 'Título original',
      content: richTextDocument('Conteúdo preservado'),
      presentation: 'note',
    },
    ...overrides,
  }
}

function makeImageNode(overrides: Partial<ImageNodeRecord> = {}): ImageNodeRecord {
  return {
    id: 'img1',
    canvasId: 'c1',
    position: { x: 50, y: 60 },
    width: 320,
    height: 180,
    zIndex: 2,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    type: 'image',
    data: {
      title: 'Mapa',
      description: 'Descrição original',
      pixelWidth: 1600,
      pixelHeight: 900,
      assetId: 'asset-1',
    },
    ...overrides,
  }
}

function makeEdge(overrides: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id: 'e1',
    canvasId: 'c1',
    source: 'n1',
    target: 'n2',
    label: 'Relação',
    path: 'bezier',
    direction: 'forward',
    color: '#878783',
    strokeWidth: 1.5,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  }
}

describe('NX-02 extrair e aplicar estilo preservando conteúdo', () => {
  it('copia estilo, dimensões e tipografia sem alterar ID, texto, vínculos ou posição', () => {
    const source = makeTextNode({
      id: 'src',
      position: { x: 500, y: 400 },
      width: 360,
      height: 220,
      style: {
        backgroundColor: '#123456',
        borderColor: '#EF4E03',
        borderOpacity: 0.5,
        borderRadius: 14,
        fillOpacity: 0.8,
        titleColor: '#FFFFFF',
        bodyColor: '#DCDBDB',
      },
      data: {
        title: 'Origem',
        content: richTextDocument('Texto da origem'),
        presentation: 'free',
        titleAlignment: 'center',
        titleMarks: ['bold', 'italic'],
        typography: {
          titleFontId: 'source-serif-4',
          bodyFontId: 'ibm-plex-mono',
          titleFontSize: 28,
          bodyFontSize: 16,
        },
      },
    })

    const target = makeTextNode({
      id: 'dst',
      groupId: 'grp-1',
      position: { x: 10, y: 20 },
      data: {
        title: 'Destino intacto',
        content: richTextDocument('Texto do destino'),
        presentation: 'note',
      },
    })

    const extracted = extractNodeStyle(source)
    const applied = applyExtractedNodeStyle(target, extracted, { now: 999 })

    expect(applied).not.toBeNull()
    expect(applied!.id).toBe('dst')
    expect(applied!.groupId).toBe('grp-1')
    expect(applied!.position).toEqual({ x: 10, y: 20 })
    expect(applied!.width).toBe(360)
    expect(applied!.height).toBe(220)
    expect(applied!.style).toEqual(source.style)
    expect(applied!.type).toBe('text')
    if (applied!.type === 'text') {
      expect(applied!.data.title).toBe('Destino intacto')
      expect(applied!.data.content).toEqual(richTextDocument('Texto do destino'))
      expect(applied!.data.presentation).toBe('free')
      expect(applied!.data.titleAlignment).toBe('center')
      expect(applied!.data.titleMarks).toEqual(['bold', 'italic'])
      expect(applied!.data.typography).toEqual(source.data.typography)
    }
  })

  it('rejeita aplicar estilo em cartão de tipo diferente', () => {
    const source = makeTextNode()
    const target = makeImageNode()
    expect(applyExtractedNodeStyle(target, extractNodeStyle(source))).toBeNull()
  })

  it('preserva proporção da imagem ao aplicar preset dimensional', () => {
    const image = makeImageNode({ width: 320, height: 180 })
    const preset = { width: 480, height: 480, style: { borderRadius: 12 } }
    const updated = applyPresetToNewNode(image, preset)
    expect(updated.width).toBe(480)
    expect(updated.height).toBe(270) // 16:9 preservado
    expect(updated.style?.borderRadius).toBe(12)
  })
})

describe('NX-05 lotes homogêneos de cartões e setas', () => {
  it('aplica patch parcial em lote de cartões homogêneos e rejeita mistos ou alvo ausente', () => {
    const n1 = makeTextNode({ id: 'n1', style: { backgroundColor: '#111111', borderRadius: 4 } })
    const n2 = makeTextNode({ id: 'n2', style: { backgroundColor: '#222222', borderRadius: 12 } })
    const img = makeImageNode({ id: 'img1' })
    const snapshot = { nodes: [n1, n2, img] }

    // Lote válido homogêneo: muda só borderColor, preserva backgroundColor e borderRadius individuais
    const next = applyNodeStyleBatch(snapshot, ['n1', 'n2'], { style: { borderColor: '#EF4E03' } }, 200)
    expect(next).not.toBe(snapshot)
    expect(next.nodes[0]?.style).toEqual({
      backgroundColor: '#111111',
      borderColor: '#EF4E03',
      borderRadius: 4,
    })
    expect(next.nodes[1]?.style).toEqual({
      backgroundColor: '#222222',
      borderColor: '#EF4E03',
      borderRadius: 12,
    })

    // Seleção mista: nenhuma alteração
    expect(applyNodeStyleBatch(snapshot, ['n1', 'img1'], { style: { borderColor: '#EF4E03' } })).toBe(snapshot)

    // Alvo ausente: impede aplicação parcial
    expect(applyNodeStyleBatch(snapshot, ['n1', 'missing'], { style: { borderColor: '#EF4E03' } })).toBe(snapshot)
  })

  it('altera apenas cor de 3 setas preservando larguras, rótulos e rotas manuais', () => {
    const e1 = makeEdge({ id: 'e1', label: 'Um', strokeWidth: 1, manualRoute: { axis: 'x', position: 100 } })
    const e2 = makeEdge({ id: 'e2', label: 'Dois', strokeWidth: 3.5 })
    const e3 = makeEdge({ id: 'e3', label: 'Três', strokeWidth: 6 })
    const snapshot = { edges: [e1, e2, e3] }

    const next = applyEdgeStyleBatch(snapshot, ['e1', 'e2', 'e3'], { color: '#EF4E03' }, 300)
    expect(next.edges.map((e) => e.color)).toEqual(['#EF4E03', '#EF4E03', '#EF4E03'])
    expect(next.edges.map((e) => e.strokeWidth)).toEqual([1, 3.5, 6])
    expect(next.edges.map((e) => e.label)).toEqual(['Um', 'Dois', 'Três'])
    expect(next.edges[0]?.manualRoute).toEqual({ axis: 'x', position: 100 })

    // Alvo ausente: impede aplicação parcial
    expect(applyEdgeStyleBatch(snapshot, ['e1', 'nao-existe'], { color: '#FFFFFF' })).toBe(snapshot)
  })

  it('aplica tipografia, reset de tamanho, titleAlignment e titleMarkToggle em lote preservando dados individuais', () => {
    const n1 = makeTextNode({
      id: 'n1',
      data: {
        title: 'Nota 1',
        content: richTextDocument('Corpo 1'),
        presentation: 'note',
        titleAlignment: 'left',
        titleMarks: ['italic'],
        typography: {
          titleFontId: 'inter',
          bodyFontId: 'inter',
          titleFontSize: 20,
          bodyFontSize: 14,
        },
      },
    })
    const n2 = makeTextNode({
      id: 'n2',
      data: {
        title: 'Nota 2',
        content: richTextDocument('Corpo 2'),
        presentation: 'note',
        titleAlignment: 'right',
        titleMarks: ['bold'],
        typography: {
          titleFontId: 'caveat',
          bodyFontId: 'ibm-plex-mono',
          titleFontSize: 32,
        },
      },
    })

    const withFont = applyNodeStyleBatch(
      { nodes: [n1, n2] },
      ['n1', 'n2'],
      { typography: { titleFontId: 'source-serif-4' } },
      400,
    )
    expect(withFont.nodes[0]?.data.typography).toEqual({
      titleFontId: 'source-serif-4',
      bodyFontId: 'inter',
      titleFontSize: 20,
      bodyFontSize: 14,
    })
    expect(withFont.nodes[1]?.data.typography).toEqual({
      titleFontId: 'source-serif-4',
      bodyFontId: 'ibm-plex-mono',
      titleFontSize: 32,
    })

    const withResetSize = applyNodeStyleBatch(
      withFont,
      ['n1', 'n2'],
      { typography: { titleFontSize: undefined } },
      410,
    )
    expect('titleFontSize' in (withResetSize.nodes[0]?.data.typography ?? {})).toBe(false)
    expect('titleFontSize' in (withResetSize.nodes[1]?.data.typography ?? {})).toBe(false)

    const withBold = applyNodeStyleBatch(
      withResetSize,
      ['n1', 'n2'],
      { titleMarkToggle: { mark: 'bold', enabled: true } },
      420,
    )
    expect(withBold.nodes[0]?.type === 'text' && withBold.nodes[0].data.titleMarks).toEqual([
      'italic',
      'bold',
    ])
    expect(withBold.nodes[1]?.type === 'text' && withBold.nodes[1].data.titleMarks).toEqual([
      'bold',
    ])

    const withAlign = applyNodeStyleBatch(
      withBold,
      ['n1', 'n2'],
      { titleAlignment: 'center' },
      430,
    )
    expect(withAlign.nodes[0]?.type === 'text' && withAlign.nodes[0].data.titleAlignment).toBe('center')
    expect(withAlign.nodes[1]?.type === 'text' && withAlign.nodes[1].data.titleAlignment).toBe('center')

    // titleAlignment e titleMarkToggle são ignorados com segurança em subcanvas
    const sc1 = {
      id: 'sc1',
      canvasId: 'c1',
      position: { x: 0, y: 0 },
      width: 200,
      height: 120,
      zIndex: 1,
      schemaVersion: 1 as const,
      createdAt: 1,
      updatedAt: 1,
      type: 'subcanvas' as const,
      data: { title: 'Sub', targetCanvasId: 'c2' },
    }
    const unchanged = applyNodeStyleBatch(
      { nodes: [sc1] },
      ['sc1'],
      { titleAlignment: 'center', titleMarkToggle: { mark: 'bold', enabled: true } },
      440,
    )
    expect(unchanged.nodes[0]).toBe(sc1)
  })
})

describe('Estilos padrão escopados (canvas > project > global > system)', () => {
  it('resolve precedência estrita sem mesclar campos entre níveis', () => {
    const canvasPreset = toNodeStylePreset(extractNodeStyle(makeTextNode({ style: { borderRadius: 20 } })))
    const projectPreset = toNodeStylePreset(extractNodeStyle(makeTextNode({ style: { backgroundColor: '#123456' } })))
    const globalPreset = toNodeStylePreset(extractNodeStyle(makeTextNode({ style: { borderColor: '#EF4E03' } })))

    expect(
      resolveScopedDefaultStyle('text', {
        canvasDefaults: { text: canvasPreset },
        projectDefaults: { text: projectPreset },
        globalDefaults: { text: globalPreset },
      }),
    ).toEqual({ scope: 'canvas', preset: canvasPreset })

    expect(
      resolveScopedDefaultStyle('text', {
        projectDefaults: { text: projectPreset },
        globalDefaults: { text: globalPreset },
      }),
    ).toEqual({ scope: 'project', preset: projectPreset })

    expect(
      resolveScopedDefaultStyle('text', {
        globalDefaults: { text: globalPreset },
      }),
    ).toEqual({ scope: 'global', preset: globalPreset })

    expect(resolveScopedDefaultStyle('text', {})).toEqual({ scope: 'system', preset: null })
  })

  it('preserva defaultStyles de projeto e canvas no backup e no remapeamento', () => {
    const preset = { style: { borderRadius: 12, backgroundColor: '#20201F' }, width: 280, height: 180 }
    const workspace: WorkspaceRecord = {
      id: 'ws-1',
      name: 'Projeto Teste',
      description: '',
      defaultStyles: { text: preset },
      createdAt: 1,
      updatedAt: 1,
    }
    const snapshot: CanvasSnapshot = {
      canvas: {
        id: 'c-1',
        workspaceId: 'ws-1',
        parentCanvasId: null,
        name: 'Principal',
        description: '',
        viewport: { x: 0, y: 0, zoom: 1 },
        defaultStyles: { text: preset },
        createdAt: 1,
        updatedAt: 1,
      },
      nodes: [makeTextNode({ id: 'n-1', canvasId: 'c-1' })],
      edges: [],
      groups: [],
    }
    const json = serializeWorkspaceBackup(workspace, [snapshot], 1000)
    const parsed = parseWorkspaceBackup(json)
    expect(parsed.workspace.defaultStyles?.text).toEqual(preset)
    expect(parsed.canvases[0]?.canvas.defaultStyles?.text).toEqual(preset)

    let counter = 0
    const remapped = remapWorkspaceBackup(parsed, 'Cópia', () => `new-${++counter}`)
    expect(remapped.workspace.defaultStyles?.text).toEqual(preset)
    expect(remapped.canvases[0]?.canvas.defaultStyles?.text).toEqual(preset)
  })
})
