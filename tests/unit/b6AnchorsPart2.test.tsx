import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import {
  edgeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type EdgeRecord,
  type TextNodeRecord,
} from '@/core/domain/canvas'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from '@/core/domain/backup'
import {
  createInternalAnchorFromPointer,
  createPerimeterAnchorFromPointer,
  normalizeEdgeAvoidObstacles,
  normalizeEdgeLayer,
  resolveAnchorGeometry,
} from '@/features/board/edges/anchorGeometry'
import { reconnectEndpoint } from '@/features/board/edges/reconnect'
import { ConnectionInspector } from '@/features/relations/ConnectionInspector'
import {
  getDefaultEdgeAnchorMode,
  setDefaultEdgeAnchorMode,
} from '@/features/settings/editorPreferences'

function makeNote(id: string, x: number, y: number, width = 200, height = 100): TextNodeRecord {
  const now = 1700000000000
  return {
    id,
    canvasId: 'c-1',
    type: 'text',
    position: { x, y },
    width,
    height,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    data: {
      title: `Nota ${id}`,
      content: richTextDocument('Texto'),
      presentation: 'note',
    },
  }
}

function makeEdge(overrides: Partial<EdgeRecord> = {}): EdgeRecord {
  const now = 1700000000000
  return {
    id: 'e-1',
    canvasId: 'c-1',
    source: 'n-1',
    target: 'n-2',
    sourceHandle: 'right',
    targetHandle: 'left',
    label: '',
    path: 'bezier',
    direction: 'forward',
    color: '#878783',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeSnapshot(nodes: TextNodeRecord[], edges: EdgeRecord[]): CanvasSnapshot {
  const now = 1700000000000
  return {
    canvas: {
      id: 'c-1',
      workspaceId: 'w-1',
      parentCanvasId: null,
      name: 'Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    },
    nodes,
    edges,
    groups: [],
  }
}

describe('B6 Parte 2 — NX-06 e NX-07 (Ancoragem, desvio e camada)', () => {
  it('mantém compatibilidade com âncoras legadas sem campos novos', () => {
    const legacy = makeEdge()
    const parsed = edgeSchema.parse(legacy)
    expect(parsed.sourceAnchor).toBeUndefined()
    expect(parsed.targetAnchor).toBeUndefined()
    expect(normalizeEdgeLayer(parsed.layer)).toBe('behind')
    expect(normalizeEdgeAvoidObstacles(parsed.avoidObstacles)).toBe(true)

    const rect = { x: 100, y: 100, width: 200, height: 100 }
    const resolved = resolveAnchorGeometry({
      kind: 'rectangle',
      rect,
      handleId: 'right',
      anchor: undefined,
      fallbackSide: 'left',
      isSource: true,
    })
    expect(resolved.point).toEqual({ x: 300, y: 150 })
    expect(resolved.side).toBe('right')
    expect(resolved.isInternal).toBe(false)
    expect(resolved.isCustom).toBe(false)
  })

  it('separa modo automático e fixo ao mover cartões', () => {
    const sourceRect = { x: 0, y: 0, width: 100, height: 100 }
    const targetBelow = { x: 0, y: 300, width: 100, height: 100 }

    const autoSrc = resolveAnchorGeometry({
      kind: 'rectangle',
      rect: sourceRect,
      handleId: 'right',
      anchor: { mode: 'auto' },
      fallbackSide: 'right',
      otherRect: targetBelow,
      isSource: true,
    })
    expect(autoSrc.side).toBe('bottom')
    expect(autoSrc.point).toEqual({ x: 50, y: 100 })

    const fixedSrc = resolveAnchorGeometry({
      kind: 'rectangle',
      rect: sourceRect,
      handleId: 'right',
      anchor: { mode: 'fixed' },
      fallbackSide: 'right',
      otherRect: targetBelow,
      isSource: true,
    })
    expect(fixedSrc.side).toBe('right')
    expect(fixedSrc.point).toEqual({ x: 100, y: 50 })
  })

  it('cria âncora livre no perímetro com e sem atração para pontos úteis', () => {
    const rect = { x: 100, y: 100, width: 200, height: 100 }

    // Próximo do topo-centro (200, 100) -> deve atrair para o ponto útil
    const snapped = createPerimeterAnchorFromPointer('rectangle', rect, { x: 205, y: 102 }, 14)
    expect(snapped.snappedToUseful).toBe(true)
    expect(snapped.point).toEqual({ x: 200, y: 100 })
    expect(snapped.anchor.mode).toBe('perimeter')
    expect(snapped.anchor.x).toBe(0.5)
    expect(snapped.anchor.y).toBe(0)

    // Distante dos pontos úteis (x=172 na borda superior) -> permanece livre
    const free = createPerimeterAnchorFromPointer('rectangle', rect, { x: 172, y: 99 }, 8)
    expect(free.snappedToUseful).toBe(false)
    expect(free.point.y).toBeCloseTo(100, 2)
    expect(free.point.x).toBeCloseTo(172, 2)
    expect(free.anchor.mode).toBe('perimeter')
  })

  it('suporta âncora interna normalizada e preserva geometria ao redimensionar', () => {
    const rectSmall = { x: 50, y: 50, width: 200, height: 100 }
    const created = createInternalAnchorFromPointer(rectSmall, { x: 130, y: 90 })
    expect(created.anchor.mode).toBe('internal')
    expect(created.anchor.x).toBe(0.4)
    expect(created.anchor.y).toBe(0.4)

    const rectLarge = { x: 50, y: 50, width: 400, height: 200 }
    const resolved = resolveAnchorGeometry({
      kind: 'rectangle',
      rect: rectLarge,
      anchor: created.anchor,
      fallbackSide: 'left',
      isSource: false,
    })
    expect(resolved.isInternal).toBe(true)
    expect(resolved.point).toEqual({ x: 210, y: 130 })
  })

  it('reconecta com âncora customizada, detecta no-op e limpa ao voltar para handle cardeal', () => {
    const snapshot = makeSnapshot(
      [makeNote('n-1', 0, 0), makeNote('n-2', 400, 0)],
      [makeEdge()],
    )
    const customAnchor = { mode: 'internal' as const, x: 0.35, y: 0.45, side: 'left' as const }

    const withInternal = reconnectEndpoint(snapshot, 'e-1', 'target', 'n-2', 'left', customAnchor)
    expect(withInternal.edges[0]?.targetAnchor).toEqual(customAnchor)

    // Mesmo destino e mesma âncora é no-op
    const noop = reconnectEndpoint(withInternal, 'e-1', 'target', 'n-2', 'left', customAnchor)
    expect(noop).toBe(withInternal)

    // Reconectar para handle cardeal sem âncora customizada remove o campo
    const backToCardinal = reconnectEndpoint(withInternal, 'e-1', 'target', 'n-2', 'top')
    expect(backToCardinal.edges[0]?.targetHandle).toBe('top')
    expect(backToCardinal.edges[0]?.targetAnchor).toBeUndefined()
  })

  it('valida, serializa e remapeia backup com âncoras, desvio e camada (e lê legado)', () => {
    const now = 1700000000000
    const workspace = { id: 'w-1', name: 'Teste', description: '', createdAt: now, updatedAt: now }
    const snapshot = makeSnapshot(
      [makeNote('n-1', 0, 0), makeNote('n-2', 400, 0)],
      [
        makeEdge({
          sourceAnchor: { mode: 'perimeter', x: 1, y: 0.25, side: 'right' },
          targetAnchor: { mode: 'internal', x: 0.4, y: 0.5, side: 'left' },
          avoidObstacles: false,
          layer: 'above',
        }),
      ],
    )

    const json = serializeWorkspaceBackup(workspace, [snapshot], now)
    const parsed = parseWorkspaceBackup(json)
    const remapped = remapWorkspaceBackup(parsed, 'Cópia')
    const edge = remapped.canvases[0]!.edges[0]!
    expect(edge.sourceAnchor).toEqual({ mode: 'perimeter', x: 1, y: 0.25, side: 'right' })
    expect(edge.targetAnchor).toEqual({ mode: 'internal', x: 0.4, y: 0.5, side: 'left' })
    expect(edge.avoidObstacles).toBe(false)
    expect(edge.layer).toBe('above')

    // Backup legado sem campos novos continua válido
    const legacyBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: now,
      workspace,
      canvases: [makeSnapshot([makeNote('n-1', 0, 0), makeNote('n-2', 400, 0)], [makeEdge()])],
    }
    const parsedLegacy = parseWorkspaceBackup(JSON.stringify(legacyBackup))
    expect(parsedLegacy.canvases[0]!.edges[0]!.layer).toBeUndefined()
  })

  it('persiste preferência global de ancoragem padrão', () => {
    setDefaultEdgeAnchorMode('fixed', true)
    expect(getDefaultEdgeAnchorMode(true)).toBe('fixed')
    setDefaultEdgeAnchorMode('auto', true)
    expect(getDefaultEdgeAnchorMode(true)).toBe('auto')
  })

  it('permite configurar camada, desvio e modo/coordenadas de ancoragem no ConnectionInspector', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <ConnectionInspector
        source="Origem"
        target="Destino"
        value={{
          label: 'Relação',
          path: 'orthogonal',
          color: '#878783',
          direction: 'forward',
          layer: 'behind',
          avoidObstacles: true,
          sourceAnchor: { mode: 'fixed' },
          targetAnchor: { mode: 'internal', x: 0.5, y: 0.5 },
        }}
        onChange={onChange}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('radio', { name: 'Acima' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ layer: 'above' }))

    await user.click(screen.getByRole('checkbox', { name: 'Desviar de obstáculos' }))
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ avoidObstacles: false }))

    const xInput = screen.getByLabelText('Ancoragem do destino X (%)')
    expect(xInput).toHaveValue(50)
  })
})
