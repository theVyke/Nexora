import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from '../../src/core/domain/backup'
import {
  canvasSnapshotSchema,
  nodeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type ShapeNodeRecord,
  type WorkspaceRecord,
} from '../../src/core/domain/canvas'
import {
  DEFAULT_DUPLICATE_OFFSET,
  canDeleteNode,
  canDuplicateNode,
  deleteCardInSnapshot,
  duplicateCardInSnapshot,
} from '../../src/features/board/cardActions'
import { InsertMenu, type InsertMenuAction } from '../../src/features/board/overlays/InsertMenu'
import {
  computeNumericResize,
  computeResizedRect,
  getResizeLimits,
} from '../../src/features/board/resize'
import { Toolbar, type Tool } from '../../src/features/tools/Toolbar'

afterEach(() => {
  cleanup()
})

function makeWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-formas',
    name: 'Diagrama de Formas',
    description: 'Projeto de teste para formas',
    createdAt: 100,
    updatedAt: 100,
  }
}

function makeShapeNode(overrides: Partial<ShapeNodeRecord> = {}): ShapeNodeRecord {
  return {
    id: 'forma-rect-1',
    canvasId: 'canvas-1',
    type: 'shape',
    position: { x: 120, y: 160 },
    width: 180,
    height: 120,
    zIndex: 0,
    style: {
      backgroundColor: '#2B3A42',
      borderColor: '#EF4E03',
      titleColor: '#FFFFFF',
      fillOpacity: 0.6,
    },
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      kind: 'rectangle',
      title: 'Bloco inicial',
    },
    ...overrides,
  }
}

function makeSnapshot(): CanvasSnapshot {
  const rect = makeShapeNode({
    id: 'forma-rect-1',
    groupId: 'grupo-formas',
  })
  const circle = makeShapeNode({
    id: 'forma-circ-1',
    groupId: 'grupo-formas',
    position: { x: 420, y: 180 },
    width: 140,
    height: 140,
    data: {
      kind: 'circle',
      title: '',
    },
  })

  return {
    canvas: {
      id: 'canvas-1',
      workspaceId: 'ws-formas',
      parentCanvasId: null,
      name: 'Quadro Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    },
    groups: [
      {
        id: 'grupo-formas',
        canvasId: 'canvas-1',
        name: 'Grupo de formas',
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    ],
    nodes: [rect, circle],
    edges: [
      {
        id: 'edge-forma-1',
        canvasId: 'canvas-1',
        source: 'forma-rect-1',
        target: 'forma-circ-1',
        label: 'fluxo',
        path: 'rounded',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
    ],
  }
}

describe('F04.3/F04.4 · Formas no domínio, backup, ações, redimensionamento e menus', () => {
  it('valida retângulo e círculo no nodeSchema com e sem título ou estilo', () => {
    const rect = makeShapeNode()
    const circle = makeShapeNode({
      id: 'forma-circ-sem-estilo',
      width: 140,
      height: 140,
      style: undefined,
      data: { kind: 'circle', title: '' },
    })

    expect(nodeSchema.parse(rect)).toEqual(rect)
    expect(nodeSchema.parse(circle)).toEqual(circle)
    expect(canvasSnapshotSchema.parse(makeSnapshot()).nodes).toHaveLength(2)

    expect(() =>
      nodeSchema.parse({
        ...rect,
        data: { kind: 'pentagon', title: 'Inválida' },
      }),
    ).toThrow()
  })

  it('aceita conteúdo rico separado do nome indexável da forma', () => {
    const shape = makeShapeNode({
      data: {
        kind: 'rectangle',
        title: 'zona-de-aclimatacao',
        contentTitle: 'Zona de Aclimatação',
        content: richTextDocument('Temperatura e umidade controladas.'),
        titleAlignment: 'center',
        titleMarks: ['bold'],
      },
    })

    expect(nodeSchema.parse(shape)).toEqual(shape)
  })

  it('C3 preserva triângulo e elipse no projeto, backup e cópia importada', () => {
    const snapshot = makeSnapshot()
    snapshot.nodes.push(
      makeShapeNode({ id: 'tri', width: 210, height: 85, data: { kind: 'triangle', title: 'Pico' } }),
      makeShapeNode({ id: 'oval', width: 90, height: 183, data: { kind: 'circle', title: 'Ilha' } }),
    )
    const parsed = parseWorkspaceBackup(serializeWorkspaceBackup(makeWorkspace(), [snapshot], 200))
    expect(parsed.canvases[0]?.nodes).toEqual(snapshot.nodes)
    let serial = 0
    const restored = remapWorkspaceBackup(parsed, 'Cópia', () => 'copy-' + ++serial)
    for (const { data, style, width, height } of snapshot.nodes) {
      expect(restored.canvases[0]?.nodes).toContainEqual(expect.objectContaining({ data, width, height, ...(style ? { style } : {}) }))
    }
  })

  it('preserva formas, estilos e conexões no backup e no remapeamento', () => {
    const workspace = makeWorkspace()
    const snapshot = makeSnapshot()

    const json = serializeWorkspaceBackup(workspace, [snapshot], 200)
    const parsed = parseWorkspaceBackup(json)

    expect(parsed.format).toBe(BACKUP_FORMAT)
    expect(parsed.schemaVersion).toBe(BACKUP_SCHEMA_VERSION)
    expect(parsed.canvases[0]?.nodes).toEqual(snapshot.nodes)

    let counter = 0
    const remapped = remapWorkspaceBackup(parsed, 'Diagrama Importado', () => `novo-${++counter}`)
    const remappedNodes = remapped.canvases[0]?.nodes ?? []
    expect(remappedNodes).toHaveLength(2)

    const remappedRect = remappedNodes.find(
      (node): node is ShapeNodeRecord => node.type === 'shape' && node.data.kind === 'rectangle',
    )
    const remappedCircle = remappedNodes.find(
      (node): node is ShapeNodeRecord => node.type === 'shape' && node.data.kind === 'circle',
    )

    expect(remappedRect).toBeDefined()
    expect(remappedCircle).toBeDefined()
    expect(remappedRect?.id).not.toBe('forma-rect-1')
    expect(remappedRect?.style).toEqual(snapshot.nodes[0]?.style)
    expect(remappedRect?.data).toEqual({ kind: 'rectangle', title: 'Bloco inicial' })
    expect(remappedCircle?.data).toEqual({ kind: 'circle', title: '' })
    expect(remapped.canvases[0]?.edges[0]?.source).toBe(remappedRect?.id)
    expect(remapped.canvases[0]?.edges[0]?.target).toBe(remappedCircle?.id)
  })

  it('mantém compatibilidade com backups antigos sem estilo ou formas', () => {
    const workspace = makeWorkspace()
    const legacySnapshot: CanvasSnapshot = {
      canvas: makeSnapshot().canvas,
      groups: [],
      edges: [],
      nodes: [
        {
          id: 'nota-antiga',
          canvasId: 'canvas-1',
          type: 'text',
          position: { x: 40, y: 60 },
          width: 240,
          height: 120,
          zIndex: 0,
          schemaVersion: 1,
          createdAt: 100,
          updatedAt: 100,
          data: {
            title: 'Nota legada',
            content: richTextDocument('Conteúdo antigo'),
            presentation: 'note',
          },
        },
      ],
    }

    const json = serializeWorkspaceBackup(workspace, [legacySnapshot], 200)
    const parsed = parseWorkspaceBackup(json)
    expect(parsed.canvases[0]?.nodes[0]?.style).toBeUndefined()
  })

  it('duplica e exclui formas preservando estilo, removendo arestas e dissolvendo grupo singleton', () => {
    const snapshot = makeSnapshot()
    const rect = snapshot.nodes[0]!

    expect(canDuplicateNode(rect)).toBe(true)
    expect(canDeleteNode(rect)).toBe(true)

    const duplicated = duplicateCardInSnapshot(snapshot, rect.id, { now: 500 })
    expect(duplicated).not.toBeNull()
    expect(duplicated!.duplicatedNode.type).toBe('shape')
    expect(duplicated!.duplicatedNode.id.startsWith('forma-')).toBe(true)
    expect(duplicated!.duplicatedNode.groupId).toBeUndefined()
    expect(duplicated!.duplicatedNode.position).toEqual({
      x: rect.position.x + DEFAULT_DUPLICATE_OFFSET.x,
      y: rect.position.y + DEFAULT_DUPLICATE_OFFSET.y,
    })
    expect(duplicated!.duplicatedNode.style).toEqual(rect.style)
    if (duplicated!.duplicatedNode.type === 'shape') {
      expect(duplicated!.duplicatedNode.data).toEqual({
        kind: 'rectangle',
        title: 'Bloco inicial',
      })
    }
    expect(duplicated!.snapshot.edges).toHaveLength(1)

    const deleted = deleteCardInSnapshot(snapshot, rect.id)
    expect(deleted).not.toBeNull()
    expect(deleted!.removedEdgeCount).toBe(1)
    expect(deleted!.dissolvedGroupIds).toEqual(['grupo-formas'])
    expect(deleted!.snapshot.edges).toHaveLength(0)
    expect(deleted!.snapshot.groups).toHaveLength(0)
    expect(deleted!.snapshot.nodes.find((n) => n.id === 'forma-circ-1')?.groupId).toBeUndefined()
  })

  it('redimensiona retângulo livremente e permite elipse livre ou trava 1:1', () => {
    const rect = makeShapeNode({ width: 180, height: 120 })
    const circle = makeShapeNode({
      id: 'forma-circ-1',
      width: 140,
      height: 140,
      data: { kind: 'circle', title: '' },
    })

    const rectLimits = getResizeLimits(rect)
    expect(rectLimits.proportional).toBe(false)
    expect(rectLimits.minWidth).toBe(32)
    expect(rectLimits.minHeight).toBe(32)

    const resizedRect = computeResizedRect({
      startRect: { x: 100, y: 100, width: 180, height: 120 },
      handle: 'se',
      dx: 60,
      dy: -20,
      limits: rectLimits,
    })
    expect(resizedRect).toEqual({ x: 100, y: 100, width: 240, height: 100 })

    const circleLimits = getResizeLimits(circle)
    expect(circleLimits.proportional).toBe(false)
    expect(circleLimits.aspectRatio).toBeUndefined()

    const resizedCircleDrag = computeResizedRect({
      startRect: { x: 100, y: 100, width: 140, height: 140 },
      handle: 'e',
      dx: 40,
      dy: 0,
      limits: circleLimits,
    })
    expect(resizedCircleDrag.width).toBe(180)
    expect(resizedCircleDrag.height).toBe(140)

    const resizedCircleFromNonSquare = computeResizedRect({
      startRect: { x: 100, y: 100, width: 160, height: 120 },
      handle: 's',
      dx: 0,
      dy: 30,
      lockSquare: true,
      limits: circleLimits,
    })
    expect(resizedCircleFromNonSquare.width).toBe(resizedCircleFromNonSquare.height)

    const resizedCircleNumeric = computeNumericResize({
      node: circle,
      requestedWidth: 200,
      requestedHeight: 90,
      changedAxis: 'width',
    })
    expect(resizedCircleNumeric).toEqual({ width: 200, height: 90 })

    const resizedCircleNumericHeight = computeNumericResize({
      node: circle,
      requestedWidth: 200,
      requestedHeight: 20,
      lockSquare: true,
      changedAxis: 'height',
    })
    expect(resizedCircleNumericHeight).toEqual({ width: 32, height: 32 })
  })

  it('habilita Forma na Toolbar e no InsertMenu disparando os callbacks esperados', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    render(<Toolbar tool="select" onTool={onTool} />)

    fireEvent.click(screen.getByRole('button', { name: 'Forma' }))
    expect(onTool).toHaveBeenCalledWith('shape')

    const onSelect = vi.fn<(action: InsertMenuAction) => void>()
    render(<InsertMenu anchor={{ x: 120, y: 120 }} onSelect={onSelect} onClose={vi.fn()} />)

    const shapeMenuItem = screen.getByRole('menuitem', { name: 'Forma' })
    expect(shapeMenuItem).not.toBeDisabled()
    fireEvent.click(shapeMenuItem)
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Triângulo' }))
    expect(onSelect).toHaveBeenCalledWith('shape:triangle')
  })
})
