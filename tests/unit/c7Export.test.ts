import { describe, expect, it } from 'vitest'
import {
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type GroupRecord,
  type NodeRecord,
} from '../../src/core/domain/canvas'
import {
  PNG_MAX_SIDE,
  buildExportFileName,
  computePdfLayout,
  computePngLayout,
  withMargin,
} from '../../src/features/export/exportLayout'
import { buildExportScene } from '../../src/features/export/exportScene'
import {
  describeEmptyScope,
  describeScopeCounts,
  describeScopeExclusions,
  resolveExportScope,
} from '../../src/features/export/exportScope'
import { buildPdf, rgbaToRgb } from '../../src/features/export/pdfWriter'

const NOW = 1_700_000_000_000

function makeTextNode(
  id: string,
  x: number,
  y: number,
  extra: Partial<Extract<NodeRecord, { type: 'text' }>> = {},
): Extract<NodeRecord, { type: 'text' }> {
  return {
    id,
    canvasId: 'c1',
    type: 'text',
    position: { x, y },
    width: 240,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    data: {
      title: `Nota ${id}`,
      content: richTextDocument(`Corpo da nota ${id}`),
      presentation: 'note',
      descriptionState: 'open',
    },
    ...extra,
  }
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  extra: Partial<EdgeRecord> = {},
): EdgeRecord {
  return {
    id,
    canvasId: 'c1',
    source,
    target,
    label: '',
    path: 'rounded',
    direction: 'forward',
    color: '#878783',
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  }
}

function makeGroup(id: string, name: string): GroupRecord {
  return {
    id,
    canvasId: 'c1',
    name,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeSnapshot(): CanvasSnapshot {
  const n1 = makeTextNode('n1', -420, -240, { groupId: 'g1' })
  const n2 = makeTextNode('n2', -100, -240, { groupId: 'g1' })
  const n3 = makeTextNode('n3', 320, 180)
  return {
    canvas: {
      id: 'c1',
      workspaceId: 'w1',
      parentCanvasId: null,
      name: 'Quadro de Teste',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: NOW,
      updatedAt: NOW,
    },
    nodes: [n1, n2, n3],
    edges: [
      makeEdge('e1', 'n1', 'n2', { label: 'Interna', strokePattern: 'dashed', strokeWidth: 3 }),
      makeEdge('e2', 'n2', 'n3', { label: 'Externa' }),
    ],
    groups: [makeGroup('g1', 'Grupo Negativo')],
  }
}

describe('C7 · M26 Escopo da exportação', () => {
  it('inclui todos os elementos no escopo canvas inteiro, inclusive coordenadas negativas', () => {
    const snap = makeSnapshot()
    const scope = resolveExportScope(snap, 'canvas', { nodeIds: [], groupId: null, edgeId: null })
    expect(scope.emptyReason).toBeNull()
    expect(scope.counts).toEqual({ cards: 3, groups: 1, edges: 2 })
    expect(describeScopeCounts(scope)).toBe('3 cartões · 1 grupo · 2 relações')
    expect(describeScopeExclusions(scope)).toEqual([])
  })

  it('na seleção parcial exclui relações com só uma ponta e moldura de grupo incompleto', () => {
    const snap = makeSnapshot()
    const scope = resolveExportScope(snap, 'selection', {
      nodeIds: ['n2', 'n3'],
      groupId: null,
      edgeId: null,
    })
    expect(scope.counts).toEqual({ cards: 2, groups: 0, edges: 1 })
    expect(scope.edges.map((e) => e.id)).toEqual(['e2'])
    expect(scope.excluded.edges).toBe(1)
    expect(scope.excluded.partialGroups).toBe(1)
    expect(describeScopeExclusions(scope).length).toBe(2)
  })

  it('inclui moldura do grupo quando todos os membros estão selecionados ou o grupo é selecionado', () => {
    const snap = makeSnapshot()
    const scopeByGroup = resolveExportScope(snap, 'selection', {
      nodeIds: [],
      groupId: 'g1',
      edgeId: null,
    })
    expect(scopeByGroup.counts).toEqual({ cards: 2, groups: 1, edges: 1 })
    expect(scopeByGroup.excluded.edges).toBe(1)
    expect(scopeByGroup.excluded.partialGroups).toBe(0)
  })

  it('trata canvas vazio, seleção vazia e relação selecionada sozinha sem gerar saída vazia', () => {
    const snap = makeSnapshot()
    const emptyCanvas = resolveExportScope(
      { nodes: [], edges: [], groups: [] },
      'canvas',
      { nodeIds: [], groupId: null, edgeId: null },
    )
    expect(emptyCanvas.emptyReason).toBe('empty-canvas')
    expect(describeEmptyScope(emptyCanvas.emptyReason)).toContain('não tem cartões')

    const emptySel = resolveExportScope(snap, 'selection', {
      nodeIds: [],
      groupId: null,
      edgeId: null,
    })
    expect(emptySel.emptyReason).toBe('empty-selection')

    const edgeOnly = resolveExportScope(snap, 'selection', {
      nodeIds: [],
      groupId: null,
      edgeId: 'e1',
    })
    expect(edgeOnly.emptyReason).toBe('edge-only')
    expect(edgeOnly.excluded.selectedEdgeOnly).toBe(true)
    expect(describeEmptyScope(edgeOnly.emptyReason)).toContain('sozinha')
  })
})

describe('C7 · M27/M28/M30 Limites, escalas, contraste e paginação', () => {
  it('recalcula contraste automático no fundo sólido final e preserva cores manuais', () => {
    const snap = makeSnapshot()
    const autoNode = makeTextNode('auto', 0, 0, {
      style: { fillOpacity: 0 },
    })
    const manualNode = makeTextNode('manual', 300, 0, {
      style: { fillOpacity: 0, titleColor: '#123456', bodyColor: '#654321' },
    })
    const scope = resolveExportScope(
      { ...snap, nodes: [autoNode, manualNode], edges: [], groups: [] },
      'canvas',
      { nodeIds: [], groupId: null, edgeId: null },
    )

    const onLight = buildExportScene({
      scope,
      theme: 'dark',
      background: { mode: 'solid', solidColor: '#FFFFFF' },
    })
    const autoOnLight = onLight.nodes.find((n) => n.record.id === 'auto')!
    expect(autoOnLight.contrast?.tone).toBe('dark')

    const onDark = buildExportScene({
      scope,
      theme: 'light',
      background: { mode: 'solid', solidColor: '#1C1C1B' },
    })
    const autoOnDark = onDark.nodes.find((n) => n.record.id === 'auto')!
    expect(autoOnDark.contrast?.tone).toBe('light')

    const manualOnLight = onLight.nodes.find((n) => n.record.id === 'manual')!
    expect(manualOnLight.contrast?.hasManualTitle).toBe(true)
    expect(manualOnLight.contrast?.hasManualBody).toBe(true)
  })

  it('inclui coordenadas negativas, grupo, curva Bézier manual e rótulo deslocado nos limites', () => {
    const snap = makeSnapshot()
    snap.edges.push(
      makeEdge('e-bezier', 'n1', 'n3', {
        path: 'bezier',
        direction: 'both',
        strokeWidth: 6,
        strokePattern: 'dotted',
        label: 'Rótulo deslocado',
        labelPosition: { t: 0.5, offset: 180 },
        bezierControls: {
          source: { x: 0, y: -320 },
          target: { x: 0, y: 260 },
        },
      }),
    )
    const scope = resolveExportScope(snap, 'canvas', { nodeIds: [], groupId: null, edgeId: null })
    const scene = buildExportScene({
      scope,
      theme: 'dark',
      background: { mode: 'canvas', solidColor: '#1C1C1B' },
    })
    expect(scene.contentBounds).not.toBeNull()
    expect(scene.contentBounds!.x).toBeLessThan(-420)
    expect(scene.contentBounds!.y).toBeLessThan(-300)
    const bezierEdge = scene.edges.find((e) => e.record.id === 'e-bezier')!
    expect(bezierEdge.showStartArrow).toBe(true)
    expect(bezierEdge.showEndArrow).toBe(true)
    expect(bezierEdge.labelBox).not.toBeNull()
    expect(scene.contentBounds!.y).toBeLessThanOrEqual(bezierEdge.labelBox!.y + 1)
  })

  it('avisa acima de 40 MP e bloqueia acima de 16.384 px ou 120 MP no PNG', () => {
    const warnLayout = computePngLayout({ x: 0, y: 0, width: 4000, height: 4000 }, 2)
    expect(warnLayout.pixels).toBe(64_000_000)
    expect(warnLayout.status).toBe('warn')

    const blockedSide = computePngLayout({ x: 0, y: 0, width: 9000, height: 2000 }, 2)
    expect(blockedSide.width).toBeGreaterThan(PNG_MAX_SIDE)
    expect(blockedSide.status).toBe('blocked')
    expect(blockedSide.largestAllowedScale).toBe(1)
  })

  it('pagina PDF por linhas com continuidade exata entre colunas e linhas', () => {
    const region = withMargin({ x: -200, y: -100, width: 2200, height: 1500 }, 16)
    const layout = computePdfLayout({
      region,
      paper: 'A4',
      orientation: 'landscape',
      mode: 'scale',
      printScale: 1,
    })
    expect(layout.columns).toBeGreaterThan(1)
    expect(layout.rows).toBeGreaterThan(1)
    expect(layout.pages.length).toBe(layout.columns * layout.rows)

    // Ordem de leitura por linhas: página 0 (r0,c0), página 1 (r0,c1)
    expect(layout.pages[0]!.row).toBe(0)
    expect(layout.pages[0]!.column).toBe(0)
    expect(layout.pages[1]!.row).toBe(0)
    expect(layout.pages[1]!.column).toBe(1)

    // Continuidade sem lacunas nem sobreposição entre páginas adjacentes
    const p0 = layout.pages[0]!
    const p1 = layout.pages[1]!
    expect(p0.region.x + p0.region.width).toBeCloseTo(p1.region.x, 4)

    const pNextRow = layout.pages[layout.columns]!
    expect(p0.region.y + p0.region.height).toBeCloseTo(pNextRow.region.y, 4)
  })

  it('gera PDF 1.4 estruturalmente válido com contagem de páginas e nomes seguros', () => {
    const rgb = rgbaToRgb(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]))
    expect(Array.from(rgb)).toEqual([255, 0, 0, 0, 255, 0])

    const pdfBytes = buildPdf(
      [
        {
          widthPt: 595.276,
          heightPt: 841.89,
          placement: { x: 28.346, y: 28.346, width: 200, height: 100 },
          image: { width: 2, height: 1, filter: 'FlateDecode', data: new Uint8Array([1, 2, 3]) },
        },
        {
          widthPt: 595.276,
          heightPt: 841.89,
          placement: { x: 28.346, y: 28.346, width: 200, height: 100 },
          image: { width: 2, height: 1, filter: 'FlateDecode', data: new Uint8Array([4, 5, 6]) },
        },
      ],
      { title: 'Quadro Ação', date: new Date('2026-12-23T12:00:00Z') },
    )

    const text = new TextDecoder('latin1').decode(pdfBytes)
    expect(text.startsWith('%PDF-1.4\n')).toBe(true)
    expect(text).toContain('/Count 2')
    expect(text).toContain('xref\n')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)

    const fname = buildExportFileName('Quadro Ação #1', 'selection', 'pdf', new Date(2026, 11, 23, 13, 30))
    expect(fname).toBe('nexora-quadro-acao-1-selecao-20261223-1330.pdf')
  })
})
