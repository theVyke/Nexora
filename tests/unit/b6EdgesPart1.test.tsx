import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { edgeSchema, richTextDocument, type EdgeRecord, type NodeRecord } from '@/core/domain/canvas'
import { applyEdgeStyleBatch } from '@/features/board/nodeStyle'
import {
  areEdgeLabelTypographiesEqual,
  buildHandDrawnPathFromPolyline,
  cleanEdgeLabelTypography,
  normalizeEdgeLabelTypography,
  normalizeEdgeStrokeFinish,
  normalizeEdgeStrokeOpacity,
  resolveEdgeRenderPath,
} from '@/features/board/edges/edgeStyle'
import { EdgeBatchStylePanel } from '@/features/board/overlays/BatchStylePanel'
import { buildExportScene } from '@/features/export/exportScene'
import { ConnectionInspector } from '@/features/relations/ConnectionInspector'
import {
  getDefaultEdgePath,
  setDefaultEdgePath,
} from '@/features/settings/editorPreferences'

afterEach(() => {
  cleanup()
  globalThis.localStorage?.clear()
})

function makeEdge(overrides: Partial<EdgeRecord> = {}): EdgeRecord {
  return {
    id: 'rel-1',
    canvasId: 'canvas-1',
    source: 'n-1',
    target: 'n-2',
    sourceHandle: 'right',
    targetHandle: 'left',
    label: 'Conecta',
    path: 'bezier',
    direction: 'forward',
    color: '#878783',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

function makeTextNode(id: string, x: number, y: number): NodeRecord {
  return {
    id,
    canvasId: 'canvas-1',
    type: 'text',
    position: { x, y },
    width: 200,
    height: 120,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 1000,
    updatedAt: 1000,
    data: {
      title: `Nota ${id}`,
      content: richTextDocument('Corpo'),
      presentation: 'note',
    },
  }
}

describe('B6 parte 1 · NX-26 padrão configurável de novas conexões', () => {
  it('inicia em bézier e persiste substituição por escopo demo/pessoal', () => {
    expect(getDefaultEdgePath(false)).toBe('bezier')
    expect(getDefaultEdgePath(true)).toBe('bezier')

    setDefaultEdgePath('orthogonal', false)
    expect(getDefaultEdgePath(false)).toBe('orthogonal')
    expect(getDefaultEdgePath(true)).toBe('bezier')

    setDefaultEdgePath('straight', true)
    expect(getDefaultEdgePath(true)).toBe('straight')
    expect(getDefaultEdgePath(false)).toBe('orthogonal')
  })

  it('preserva os quatro tipos legados no schema sem conversão', () => {
    for (const path of ['rounded', 'orthogonal', 'straight', 'bezier'] as const) {
      const parsed = edgeSchema.parse(makeEdge({ path }))
      expect(parsed.path).toBe(path)
      expect(parsed.strokeOpacity).toBeUndefined()
      expect(parsed.strokeFinish).toBeUndefined()
      expect(parsed.labelTypography).toBeUndefined()
    }
  })
})

describe('B6 parte 1 · NX-27 acabamento desenhado determinístico', () => {
  it('normaliza acabamento com fallback convencional para legados', () => {
    expect(normalizeEdgeStrokeFinish(undefined)).toBe('clean')
    expect(normalizeEdgeStrokeFinish('invalido')).toBe('clean')
    expect(normalizeEdgeStrokeFinish('hand-drawn')).toBe('hand-drawn')
  })

  it('gera traço determinístico preservando âncoras inicial e final exatas', () => {
    const polyline = [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 210, y: 80 },
    ]
    const first = buildHandDrawnPathFromPolyline('edge-a', polyline, 2)
    const second = buildHandDrawnPathFromPolyline('edge-a', polyline, 2)
    const other = buildHandDrawnPathFromPolyline('edge-b', polyline, 2)

    expect(first).toBe(second)
    expect(first).not.toBe(other)
    expect(first.startsWith('M 10,20 ')).toBe(true)
    expect(first.endsWith('L 210,80')).toBe(true)

    const basePath = 'M 10,20 L 210,80'
    expect(resolveEdgeRenderPath('edge-a', basePath, polyline, 'clean', 2)).toBe(basePath)
    expect(resolveEdgeRenderPath('edge-a', basePath, polyline, 'hand-drawn', 2)).toBe(first)
  })
})

describe('B6 parte 1 · NX-05 opacidade e tipografia do rótulo', () => {
  it('normaliza opacidade e tipografia com compatibilidade legada', () => {
    expect(normalizeEdgeStrokeOpacity(undefined)).toBe(1)
    expect(normalizeEdgeStrokeOpacity(Number.NaN)).toBe(1)
    expect(normalizeEdgeStrokeOpacity(-0.2)).toBe(0)
    expect(normalizeEdgeStrokeOpacity(1.8)).toBe(1)
    expect(normalizeEdgeStrokeOpacity(0.456)).toBe(0.46)

    expect(normalizeEdgeLabelTypography(undefined)).toEqual({
      fontId: 'inter',
      fontSize: 12,
      marks: [],
    })
    expect(cleanEdgeLabelTypography({ fontId: 'caveat', fontSize: 120, marks: ['bold', 'bold'] })).toEqual({
      fontId: 'caveat',
      fontSize: 100,
      marks: ['bold'],
    })
    expect(
      areEdgeLabelTypographiesEqual(
        { fontId: 'inter', fontSize: 12, marks: [] },
        undefined,
      ),
    ).toBe(true)
  })

  it('aplica lote de opacidade, acabamento e tipografia preservando campos não tocados', () => {
    const e1 = makeEdge({
      id: 'e1',
      strokeWidth: 2,
      label: 'Um',
      labelTypography: { fontId: 'inter', fontSize: 14, marks: ['italic'] },
    })
    const e2 = makeEdge({
      id: 'e2',
      strokeWidth: 5,
      label: 'Dois',
      manualRoute: { axis: 'x', position: 150 },
    })
    const snapshot = { edges: [e1, e2] }

    const withOpacity = applyEdgeStyleBatch(snapshot, ['e1', 'e2'], { strokeOpacity: 0.4 }, 2000)
    expect(withOpacity.edges[0]?.strokeOpacity).toBe(0.4)
    expect(withOpacity.edges[1]?.strokeOpacity).toBe(0.4)
    expect(withOpacity.edges[0]?.strokeWidth).toBe(2)
    expect(withOpacity.edges[1]?.strokeWidth).toBe(5)
    expect(withOpacity.edges[0]?.label).toBe('Um')
    expect(withOpacity.edges[1]?.manualRoute).toEqual({ axis: 'x', position: 150 })

    const withBold = applyEdgeStyleBatch(
      withOpacity,
      ['e1', 'e2'],
      { labelMarkToggle: { mark: 'bold', enabled: true } },
      2100,
    )
    expect(withBold.edges[0]?.labelTypography?.marks).toEqual(['italic', 'bold'])
    expect(withBold.edges[1]?.labelTypography?.marks).toEqual(['bold'])

    const withFinish = applyEdgeStyleBatch(withBold, ['e1', 'e2'], { strokeFinish: 'hand-drawn' }, 2200)
    expect(withFinish.edges[0]?.strokeFinish).toBe('hand-drawn')
    expect(withFinish.edges[1]?.strokeFinish).toBe('hand-drawn')

    // Impede aplicação parcial se algum ID não existir
    const missing = applyEdgeStyleBatch(withFinish, ['e1', 'inexistente'], { strokeOpacity: 0.1 }, 2300)
    expect(missing).toBe(withFinish)
  })

  it('prévia e confirmação única de opacidade e acabamento no ConnectionInspector', () => {
    const onChange = vi.fn()
    const onPreviewOpacity = vi.fn()

    render(
      <ConnectionInspector
        source="A"
        target="B"
        value={{
          label: 'Relação',
          path: 'bezier',
          color: '#878783',
          direction: 'forward',
          strokeOpacity: 1,
          strokeFinish: 'clean',
        }}
        onChange={onChange}
        onPreviewOpacity={onPreviewOpacity}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    const opacitySlider = screen.getByRole('slider', { name: 'Opacidade do traço' })
    fireEvent.pointerDown(opacitySlider)
    fireEvent.change(opacitySlider, { target: { value: '60' } })
    fireEvent.change(opacitySlider, { target: { value: '45' } })
    expect(onChange).not.toHaveBeenCalled()
    expect(onPreviewOpacity).toHaveBeenLastCalledWith(0.45)

    fireEvent.pointerUp(opacitySlider)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ strokeOpacity: 0.45 }))
    expect(onPreviewOpacity).toHaveBeenLastCalledWith(null)

    const handDrawnRadio = screen.getByRole('radio', { name: 'Desenhado' })
    fireEvent.click(handDrawnRadio)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ strokeFinish: 'hand-drawn' }))

    const fontSelect = screen.getByRole('combobox', { name: 'Fonte do rótulo' })
    fireEvent.change(fontSelect, { target: { value: 'caveat' } })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        labelTypography: { fontId: 'caveat' },
      }),
    )

    const sizeInput = screen.getByRole('spinbutton', { name: 'Tamanho do rótulo' })
    fireEvent.change(sizeInput, { target: { value: '20' } })
    fireEvent.keyDown(sizeInput, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        labelTypography: { fontSize: 20 },
      }),
    )
  })

  it('EdgeBatchStylePanel exibe estado misto e aplica alterações isoladas', () => {
    const onApply = vi.fn()
    render(
      <EdgeBatchStylePanel
        edges={[
          makeEdge({ id: 'e1', strokeOpacity: 1, strokeFinish: 'clean' }),
          makeEdge({
            id: 'e2',
            strokeOpacity: 0.5,
            strokeFinish: 'hand-drawn',
            labelTypography: { fontId: 'ibm-plex-mono', fontSize: 18 },
          }),
        ]}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getAllByText('Misto').length).toBeGreaterThanOrEqual(3)

    fireEvent.click(screen.getByRole('button', { name: 'Desenhado' }))
    expect(onApply).toHaveBeenCalledWith({ strokeFinish: 'hand-drawn' })

    fireEvent.change(screen.getByRole('combobox', { name: 'Fonte do rótulo em lote' }), {
      target: { value: 'source-serif-4' },
    })
    expect(onApply).toHaveBeenLastCalledWith({ labelTypography: { fontId: 'source-serif-4' } })
  })

  it('buildExportScene exporta opacidade, acabamento desenhado e tipografia do rótulo de forma coerente', () => {
    const n1 = makeTextNode('n-1', 0, 0)
    const n2 = makeTextNode('n-2', 360, 40)
    const edge = makeEdge({
      id: 'rel-exp',
      strokeOpacity: 0.55,
      strokeFinish: 'hand-drawn',
      label: 'Fluxo principal',
      labelTypography: { fontId: 'ibm-plex-mono', fontSize: 18, marks: ['bold', 'strike'] },
    })

    const scene = buildExportScene({
      scope: {
        kind: 'canvas',
        nodes: [n1, n2],
        edges: [edge],
        groups: [],
        counts: { cards: 2, groups: 0, edges: 1 },
        excluded: { edges: 0, partialGroups: 0, selectedEdgeOnly: false },
        emptyReason: null,
      },
      theme: 'dark',
      background: { mode: 'canvas', solidColor: '#191918' },
    })

    expect(scene.edges).toHaveLength(1)
    const exported = scene.edges[0]!
    expect(exported.strokeOpacity).toBe(0.55)
    expect(exported.strokeFinish).toBe('hand-drawn')
    expect(exported.renderPath).not.toBe(exported.path)
    expect(exported.labelFontFamily).toContain('IBM Plex Mono')
    expect(exported.labelFontSize).toBe(18)
    expect(exported.labelMarks).toEqual(['bold', 'strike'])
  })
})
