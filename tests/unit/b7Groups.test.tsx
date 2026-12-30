import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  workspaceBackupSchema,
} from '../../src/core/domain/backup'
import {
  groupSchema,
  richTextDocument,
  type CanvasSnapshot,
  type GroupRecord,
} from '../../src/core/domain/canvas'
import { GroupControls } from '../../src/features/board/GroupControls'
import {
  applyGroupDragMembership,
  computeGroupResizePadding,
  computeProportionalGroupScale,
  resizeGroupFrame,
  resolveGroupDragMembership,
  scaleGroup,
  updateGroup,
} from '../../src/features/board/groupActions'
import {
  computeGroupBounds,
  DEFAULT_GROUP_PADDING,
  MIN_GROUP_PADDING,
} from '../../src/features/board/types'
import {
  getGroupDragMembership,
  setGroupDragMembership,
} from '../../src/features/settings/editorPreferences'

function makeSnapshot(): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-1',
      workspaceId: 'ws-1',
      parentCanvasId: null,
      name: 'Quadro B7',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    },
    groups: [
      {
        id: 'g-a',
        canvasId: 'canvas-1',
        name: 'Grupo A',
        color: '#5B7C99',
        fillOpacity: 0.1,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: 'g-b',
        canvasId: 'canvas-1',
        name: 'Grupo B',
        color: '#6F8F72',
        fillOpacity: 0.15,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 300,
      },
    ],
    nodes: [
      {
        id: 'n1',
        canvasId: 'canvas-1',
        groupId: 'g-a',
        type: 'text',
        position: { x: 100, y: 100 },
        width: 240,
        height: 140,
        zIndex: 0,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota Um',
          content: richTextDocument('Conteúdo preservado'),
          presentation: 'note',
          typography: { titleFontId: 'inter', bodyFontId: 'inter', titleFontSize: 18 },
        },
      },
      {
        id: 'n2',
        canvasId: 'canvas-1',
        groupId: 'g-a',
        type: 'text',
        position: { x: 400, y: 100 },
        width: 240,
        height: 140,
        zIndex: 1,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota Dois',
          content: richTextDocument('Segundo texto'),
          presentation: 'note',
          typography: { titleFontId: 'inter', bodyFontId: 'inter', titleFontSize: 16 },
        },
      },
      {
        id: 'n3',
        canvasId: 'canvas-1',
        groupId: 'g-b',
        type: 'text',
        position: { x: 160, y: 120 },
        width: 200,
        height: 100,
        zIndex: 2,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota Três',
          content: richTextDocument(''),
          presentation: 'note',
        },
      },
      {
        id: 'n4',
        canvasId: 'canvas-1',
        groupId: 'g-b',
        type: 'text',
        position: { x: 160, y: 240 },
        width: 200,
        height: 100,
        zIndex: 3,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota Quatro',
          content: richTextDocument(''),
          presentation: 'note',
        },
      },
      {
        id: 'n-free',
        canvasId: 'canvas-1',
        type: 'text',
        position: { x: 800, y: 400 },
        width: 200,
        height: 120,
        zIndex: 4,
        schemaVersion: 1,
        createdAt: 100,
        updatedAt: 100,
        data: {
          title: 'Nota Solta',
          content: richTextDocument('Solta'),
          presentation: 'note',
        },
      },
    ],
    edges: [
      {
        id: 'e1',
        canvasId: 'canvas-1',
        source: 'n1',
        target: 'n2',
        label: 'liga',
        path: 'bezier',
        direction: 'forward',
        color: '#878783',
        createdAt: 100,
        updatedAt: 100,
      },
    ],
  }
}

describe('B7 — Grupos (NX-14, NX-25, NX-29)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
  })

  describe('NX-14: prévia imediata, confirmação única e cancelamento limpo', () => {
    it('emite prévia ao digitar/alterar cor/opacidade e cancela limpo com Esc sem commit', () => {
      const snapshot = makeSnapshot()
      const onCommit = vi.fn()
      const onPreview = vi.fn()

      render(
        <GroupControls
          snapshot={snapshot}
          selectedNodeIds={[]}
          selectedGroupId="g-a"
          onCommit={onCommit}
          onSelectGroup={vi.fn()}
          onClear={vi.fn()}
          onPreviewGroupStyle={onPreview}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Editar grupo' }))

      const nameInput = screen.getByLabelText('Nome do grupo')
      fireEvent.change(nameInput, { target: { value: 'Grupo A Renomeado' } })
      expect(onPreview).toHaveBeenLastCalledWith(
        'g-a',
        expect.objectContaining({ name: 'Grupo A Renomeado' }),
      )

      fireEvent.click(screen.getByRole('button', { name: 'Laranja Nexora (#EF4E03)' }))
      expect(onPreview).toHaveBeenLastCalledWith(
        'g-a',
        expect.objectContaining({ name: 'Grupo A Renomeado', color: '#EF4E03' }),
      )

      fireEvent.click(screen.getByRole('button', { name: '50%' }))
      expect(onPreview).toHaveBeenLastCalledWith(
        'g-a',
        expect.objectContaining({ fillOpacity: 0.5 }),
      )

      expect(onCommit).not.toHaveBeenCalled()

      fireEvent.keyDown(nameInput, { key: 'Escape' })
      expect(onPreview).toHaveBeenLastCalledWith(null, null)
      expect(onCommit).not.toHaveBeenCalled()
    })

    it('confirma em uma única operação e não grava histórico se voltar ao valor inicial', () => {
      const snapshot = makeSnapshot()
      const onCommit = vi.fn()
      const onPreview = vi.fn()

      const { rerender } = render(
        <GroupControls
          snapshot={snapshot}
          selectedNodeIds={[]}
          selectedGroupId="g-a"
          onCommit={onCommit}
          onSelectGroup={vi.fn()}
          onClear={vi.fn()}
          onPreviewGroupStyle={onPreview}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Editar grupo' }))
      const nameInput = screen.getByLabelText('Nome do grupo')
      fireEvent.change(nameInput, { target: { value: 'Temporário' } })
      fireEvent.change(nameInput, { target: { value: 'Grupo A' } })
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
      expect(onCommit).not.toHaveBeenCalled()
      expect(onPreview).toHaveBeenLastCalledWith(null, null)

      rerender(
        <GroupControls
          snapshot={snapshot}
          selectedNodeIds={[]}
          selectedGroupId="g-a"
          onCommit={onCommit}
          onSelectGroup={vi.fn()}
          onClear={vi.fn()}
          onPreviewGroupStyle={onPreview}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Editar grupo' }))
      fireEvent.change(screen.getByLabelText('Nome do grupo'), {
        target: { value: 'Grupo A Final' },
      })
      fireEvent.click(screen.getByRole('button', { name: '25%' }))
      fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

      expect(onCommit).toHaveBeenCalledTimes(1)
      const committed = onCommit.mock.calls[0][0] as CanvasSnapshot
      const updated = committed.groups.find((g) => g.id === 'g-a')
      expect(updated?.name).toBe('Grupo A Final')
      expect(updated?.fillOpacity).toBe(0.25)
      expect(updated?.color).toBe('#5B7C99')
    })

    it('preserva padding customizado ao atualizar propriedades do grupo', () => {
      const snapshot = makeSnapshot()
      const withPadding = resizeGroupFrame(snapshot, 'g-a', {
        top: 64,
        right: 40,
        bottom: 56,
        left: 36,
      })
      const renamed = updateGroup(withPadding, 'g-a', { name: 'Novo Nome' })
      expect(renamed.groups.find((g) => g.id === 'g-a')?.padding).toEqual({
        top: 64,
        right: 40,
        bottom: 56,
        left: 36,
      })
    })
  })

  describe('NX-25: moldura, escala proporcional e persistência retrocompatível', () => {
    it('usa padding padrão para grupos legados e respeita padding explícito', () => {
      const snapshot = makeSnapshot()
      const group = snapshot.groups[0]
      const legacyBounds = computeGroupBounds(group, snapshot.nodes)
      expect(legacyBounds).toEqual({
        x: 100 - DEFAULT_GROUP_PADDING.left,
        y: 100 - DEFAULT_GROUP_PADDING.top,
        width: 540 + DEFAULT_GROUP_PADDING.left + DEFAULT_GROUP_PADDING.right,
        height: 140 + DEFAULT_GROUP_PADDING.top + DEFAULT_GROUP_PADDING.bottom,
      })

      const resized = resizeGroupFrame(snapshot, 'g-a', {
        top: 70,
        right: 40,
        bottom: 60,
        left: 50,
      })
      expect(resized.nodes).toEqual(snapshot.nodes)
      const customBounds = computeGroupBounds(resized.groups[0], resized.nodes)
      expect(customBounds).toEqual({
        x: 50,
        y: 30,
        width: 630,
        height: 270,
      })
    })

    it('respeita mínimos de padding ao encolher moldura', () => {
      const next = computeGroupResizePadding({
        startPadding: DEFAULT_GROUP_PADDING,
        handle: 'nw',
        dx: 500,
        dy: 500,
      })
      expect(next.left).toBe(MIN_GROUP_PADDING.left)
      expect(next.top).toBe(MIN_GROUP_PADDING.top)
      expect(next.right).toBe(DEFAULT_GROUP_PADDING.right)
      expect(next.bottom).toBe(DEFAULT_GROUP_PADDING.bottom)
    })

    it('escala posições e dimensões proporcionalmente preservando conteúdo e tipografia', () => {
      const snapshot = makeSnapshot()
      const group = snapshot.groups[0]
      const members = snapshot.nodes.filter((n) => n.groupId === 'g-a')
      const startBounds = computeGroupBounds(group, snapshot.nodes)!

      const scaled = computeProportionalGroupScale({
        group,
        members,
        startBounds,
        handle: 'se',
        dx: startBounds.width * 0.5,
        dy: startBounds.height * 0.5,
      })

      expect(scaled.scale).toBeCloseTo(1.5, 2)
      const nextSnapshot = scaleGroup(snapshot, 'g-a', scaled.members, scaled.padding)
      const n1Before = snapshot.nodes.find((n) => n.id === 'n1')!
      const n1After = nextSnapshot.nodes.find((n) => n.id === 'n1')!
      expect(n1After.width).toBe(Math.round(n1Before.width * 1.5))
      expect(n1After.height).toBe(Math.round(n1Before.height * 1.5))
      expect(n1After.type === 'text' && n1After.data.title).toBe('Nota Um')
      expect(n1After.type === 'text' && n1After.data.typography).toEqual({
        titleFontId: 'inter',
        bodyFontId: 'inter',
        titleFontSize: 18,
      })
    })

    it('respeita dimensões mínimas dos membros ao reduzir escala proporcional', () => {
      const snapshot = makeSnapshot()
      const group = snapshot.groups[0]
      const members = snapshot.nodes.filter((n) => n.groupId === 'g-a')
      const startBounds = computeGroupBounds(group, snapshot.nodes)!

      const scaled = computeProportionalGroupScale({
        group,
        members,
        startBounds,
        handle: 'se',
        dx: -500,
        dy: -500,
      })

      for (const rect of Object.values(scaled.members)) {
        expect(rect.width).toBeGreaterThanOrEqual(180)
        expect(rect.height).toBeGreaterThanOrEqual(96)
      }
    })

    it('valida grupos legados sem padding e grupos novos com padding no backup', () => {
      const snapshot = makeSnapshot()
      expect(groupSchema.safeParse(snapshot.groups[0]).success).toBe(true)

      const withPadding: GroupRecord = {
        ...snapshot.groups[0],
        padding: { top: 60, right: 32, bottom: 52, left: 28 },
      }
      expect(groupSchema.safeParse(withPadding).success).toBe(true)

      const backup = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        exportedAt: 1000,
        workspace: {
          id: 'ws-1',
          name: 'Projeto B7',
          description: '',
          createdAt: 100,
          updatedAt: 100,
        },
        canvases: [
          {
            ...snapshot,
            groups: [withPadding, snapshot.groups[1]],
          },
        ],
      }
      expect(workspaceBackupSchema.safeParse(backup).success).toBe(true)
    })
  })

  describe('NX-29: preferência de associação por arraste e desempate determinístico', () => {
    it('usa padrão manual e persiste modos enter e enter-exit', () => {
      expect(getGroupDragMembership(false)).toBe('manual')
      setGroupDragMembership('enter', false)
      expect(getGroupDragMembership(false)).toBe('enter')
      setGroupDragMembership('enter-exit', false)
      expect(getGroupDragMembership(false)).toBe('enter-exit')
      expect(getGroupDragMembership(true)).toBe('manual')
    })

    it('em modo manual nunca retorna prévia nem altera associação', () => {
      const snapshot = makeSnapshot()
      const res = resolveGroupDragMembership({
        snapshot,
        nodeId: 'n-free',
        position: { x: 180, y: 120 },
        mode: 'manual',
      })
      expect(res).toBeNull()
    })

    it('desempata molduras sobrepostas pela menor área de forma determinística', () => {
      const snapshot = makeSnapshot()
      // g-b é menor e fica dentro da área de g-a; ambos contêm (260, 180).
      const res = resolveGroupDragMembership({
        snapshot,
        nodeId: 'n-free',
        position: { x: 160, y: 120 },
        mode: 'enter',
      })
      expect(res).toEqual({
        action: 'enter',
        nodeId: 'n-free',
        targetGroupId: 'g-b',
      })
    })

    it('modo somente entrada preserva cartão já agrupado e evita dupla associação', () => {
      const snapshot = makeSnapshot()
      const res = resolveGroupDragMembership({
        snapshot,
        nodeId: 'n1',
        position: { x: 1200, y: 1200 },
        mode: 'enter',
      })
      expect(res).toBeNull()
    })

    it('modo entrada e saída dissolve grupo com menos de 2 membros preservando cartões e conexões', () => {
      const snapshot = makeSnapshot()
      const res = resolveGroupDragMembership({
        snapshot,
        nodeId: 'n1',
        position: { x: 1400, y: 1400 },
        mode: 'enter-exit',
      })
      expect(res).toEqual({
        action: 'exit',
        nodeId: 'n1',
        sourceGroupId: 'g-a',
        willDissolve: true,
      })

      const next = applyGroupDragMembership(snapshot, res!)
      expect(next.groups.some((g) => g.id === 'g-a')).toBe(false)
      expect(next.nodes.find((n) => n.id === 'n1')?.groupId).toBeUndefined()
      expect(next.nodes.find((n) => n.id === 'n2')?.groupId).toBeUndefined()
      expect(next.edges).toHaveLength(1)
    })
  })
})
