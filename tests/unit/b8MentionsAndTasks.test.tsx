import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { remapWorkspaceBackup, validateWorkspaceBackup, BACKUP_FORMAT, BACKUP_SCHEMA_VERSION } from '../../src/core/domain/backup'
import {
  extractRichTextPlainText,
  richTextDocument,
  type CanvasRecord,
  type RichText,
  type TextNodeRecord,
  type WorkspaceRecord,
} from '../../src/core/domain/canvas'
import {
  buildProjectLinkTargetIndex,
  extractMentionTargetsFromRichText,
  remapRichTextMentions,
  resolveCardLinks,
  syncMentionCardLinks,
} from '../../src/core/domain/cardLinks'
import { RichTextView, toggleTaskItemAtIndex } from '../../src/features/board/richText'
import { parseMarkdown, serializeMarkdown } from '../../src/features/tools/markdown'
import { findActiveMentionQuery } from '../../src/features/tools/noteMentions'

function makeTextNode(
  id: string,
  canvasId: string,
  title: string,
  content: RichText = richTextDocument(''),
  overrides: Partial<TextNodeRecord> = {},
): TextNodeRecord {
  return {
    id,
    canvasId,
    type: 'text',
    position: { x: 0, y: 0 },
    width: 240,
    height: 140,
    zIndex: 0,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    data: {
      title,
      content,
      presentation: 'note',
    },
    ...overrides,
  }
}

describe('B8 Parte 2 — NX-19 (Menções [[nome]])', () => {
  it('detecta gatilho [[consulta]] imediatamente antes do cursor', () => {
    expect(findActiveMentionQuery('Investiga com [[Lu', 18)).toEqual({
      from: 14,
      to: 18,
      query: 'Lu',
    })
    expect(findActiveMentionQuery('Investiga com [[', 16)).toEqual({
      from: 14,
      to: 16,
      query: '',
    })
    expect(findActiveMentionQuery('Fechado [[Lucia]] texto', 23)).toBeNull()
    expect(findActiveMentionQuery('Sem mencao', 10)).toBeNull()
  })

  it('extrai e deduplica menções repetidas em RichText preservando targetKind group', () => {
    const doc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'mention',
              attrs: { targetKind: 'node', targetId: 'lucia-1', targetCanvasId: 'c1', label: 'Lucia' },
            },
            { type: 'text', text: ' e novamente ' },
            {
              type: 'mention',
              attrs: { targetKind: 'node', targetId: 'lucia-1', targetCanvasId: 'c1', label: 'Lucia' },
            },
            { type: 'text', text: ' e grupo ' },
            {
              type: 'mention',
              attrs: { targetKind: 'group', targetId: 'grp-1', targetCanvasId: 'c1', label: 'Aliança' },
            },
          ],
        },
      ],
    }

    expect(extractRichTextPlainText(doc)).toBe('Lucia e novamente Lucia e grupo Aliança')
    expect(extractMentionTargetsFromRichText(doc)).toEqual([
      { targetKind: 'node', targetId: 'lucia-1', targetCanvasId: 'c1', label: 'Lucia' },
      { targetKind: 'group', targetId: 'grp-1', targetCanvasId: 'c1', label: 'Aliança' },
    ])
  })

  it('sincroniza origens de menção com deduplicação e remoção seletiva', () => {
    const initial = makeTextNode('jason', 'c1', 'Jason', richTextDocument(''), {
      cardLinks: [
        {
          id: 'l-lucia',
          targetKind: 'node',
          targetId: 'lucia',
          targetCanvasId: 'c1',
          label: 'Lucia',
          origins: ['explicit', 'mention'],
          createdAt: 100,
        },
        {
          id: 'l-edge',
          targetKind: 'node',
          targetId: 'org',
          targetCanvasId: 'c2',
          label: 'Org X',
          origins: ['edge', 'mention'],
          sourceEdgeId: 'e-1',
          createdAt: 100,
        },
        {
          id: 'l-only-mention',
          targetKind: 'node',
          targetId: 'city',
          targetCanvasId: 'c2',
          label: 'Vice City',
          origins: ['mention'],
          createdAt: 100,
        },
      ],
    })

    // Remove todas as menções do texto: mantém explicit e edge, remove apenas o que só era mention.
    const afterRemove = syncMentionCardLinks(initial, [], 200)
    expect(afterRemove.cardLinks).toHaveLength(2)
    expect(afterRemove.cardLinks?.find((l) => l.targetId === 'lucia')?.origins).toEqual(['explicit'])
    expect(afterRemove.cardLinks?.find((l) => l.targetId === 'org')?.origins).toEqual(['edge'])
    expect(afterRemove.cardLinks?.find((l) => l.targetId === 'org')?.sourceEdgeId).toBe('e-1')

    // Readiciona menção a Lucia e ao próprio ID (auto-vínculo ignorado) e a novo destino.
    const afterAdd = syncMentionCardLinks(
      afterRemove,
      [
        { targetKind: 'node', targetId: 'lucia', targetCanvasId: 'c1', label: 'Lucia Caminos' },
        { targetKind: 'node', targetId: 'jason', targetCanvasId: 'c1', label: 'Jason' },
        { targetKind: 'node', targetId: 'porto', targetCanvasId: 'c2', label: 'Porto' },
      ],
      300,
    )
    expect(afterAdd.cardLinks).toHaveLength(3)
    expect(afterAdd.cardLinks?.find((l) => l.targetId === 'lucia')?.origins).toEqual(['explicit', 'mention'])
    expect(afterAdd.cardLinks?.find((l) => l.targetId === 'lucia')?.label).toBe('Lucia Caminos')
    expect(afterAdd.cardLinks?.find((l) => l.targetId === 'porto')?.origins).toEqual(['mention'])
    expect(afterAdd.cardLinks?.find((l) => l.targetId === 'jason')).toBeUndefined()
  })

  it('remapeia menções em RichText durante importação de backup e preserva destino excluído como indisponível', () => {
    const workspace: WorkspaceRecord = {
      id: 'ws-1',
      name: 'Projeto',
      description: '',
      createdAt: 100,
      updatedAt: 100,
    }
    const c1: CanvasRecord = {
      id: 'c1',
      workspaceId: 'ws-1',
      parentCanvasId: null,
      name: 'Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: 100,
      updatedAt: 100,
    }
    const target = makeTextNode('target-id', 'c1', 'Lucia Renomeada')
    const sourceDoc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Com ' },
            {
              type: 'mention',
              attrs: { targetKind: 'node', targetId: 'target-id', targetCanvasId: 'c1', label: 'Lucia' },
            },
            { type: 'text', text: ' e ' },
            {
              type: 'mention',
              attrs: { targetKind: 'node', targetId: 'deleted-id', targetCanvasId: 'c1', label: 'Apagada' },
            },
          ],
        },
      ],
    }
    const source = makeTextNode('source-id', 'c1', 'Jason', sourceDoc, {
      cardLinks: [
        {
          id: 'link-1',
          targetKind: 'node',
          targetId: 'target-id',
          targetCanvasId: 'c1',
          label: 'Lucia',
          origins: ['mention'],
          createdAt: 100,
        },
      ],
    })

    const rawBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: 100,
      workspace,
      canvases: [{ canvas: c1, nodes: [source, target], edges: [], groups: [] }],
    }

    const validated = validateWorkspaceBackup(rawBackup)

    let seq = 0
    const remapped = remapWorkspaceBackup(validated, 'Cópia', () => `new-${++seq}`)
    const remappedNodes = remapped.canvases[0]!.nodes
    const newSource = remappedNodes.find((n) => n.type === 'text' && n.data.title === 'Jason') as TextNodeRecord
    const newTarget = remappedNodes.find((n) => n.type === 'text' && n.data.title === 'Lucia Renomeada') as TextNodeRecord
    expect(newSource.id).not.toBe('source-id')
    expect(newTarget.id).not.toBe('target-id')

    const mentions = extractMentionTargetsFromRichText(newSource.data.content)
    expect(mentions[0]?.targetId).toBe(newTarget.id)
    expect(mentions[0]?.targetCanvasId).toBe(remapped.canvases[0]!.canvas.id)
    expect(mentions[1]?.targetId).not.toBe('deleted-id')
    expect(mentions[1]?.targetId).not.toBe(newTarget.id)

    const index = buildProjectLinkTargetIndex(
      remapped.canvases.map((c) => c.canvas),
      remapped.canvases,
    )
    const resolvedLinks = resolveCardLinks(newSource.cardLinks, index)
    expect(resolvedLinks[0]?.displayName).toBe('Lucia Renomeada')
    expect(resolvedLinks[0]?.available).toBe(true)
  })

  it('remapRichTextMentions remapeia grupos quando presentes', () => {
    const doc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'mention',
              attrs: { targetKind: 'group', targetId: 'g-old', targetCanvasId: 'c-old', label: 'Time' },
            },
          ],
        },
      ],
    }
    const remapped = remapRichTextMentions(doc, {
      nodeIdMap: new Map(),
      groupIdMap: new Map([['g-old', 'g-new']]),
      canvasIdMap: new Map([['c-old', 'c-new']]),
      createId: () => 'fallback',
    })
    expect(remapped.content?.[0]?.content?.[0]?.attrs).toEqual({
      targetKind: 'group',
      targetId: 'g-new',
      targetCanvasId: 'c-new',
      label: 'Time',
    })
  })
})

describe('B8 Parte 2 — NX-15 (Listas de tarefas e checkbox no canvas)', () => {
  it('parseMarkdown e serializeMarkdown preservam tarefas e listas antigas', () => {
    const md = [
      '- [ ] Comprar mapa',
      '- [x] Revisar rota',
      '- [X] Avisar porto',
      '',
      '- Item comum antigo',
    ].join('\n')

    const parsed = parseMarkdown(md)
    expect(parsed.content).toHaveLength(2)
    expect(parsed.content?.[0]?.type).toBe('taskList')
    expect(parsed.content?.[0]?.content?.map((item) => item.attrs?.checked)).toEqual([false, true, true])
    expect(parsed.content?.[1]?.type).toBe('bulletList')

    const serialized = serializeMarkdown(parsed)
    expect(serialized).toContain('- [ ] Comprar mapa')
    expect(serialized).toContain('- [x] Revisar rota')
    expect(serialized).toContain('- [x] Avisar porto')
    expect(serialized).toContain('- Item comum antigo')
  })

  it('toggleTaskItemAtIndex alterna apenas o item alvo', () => {
    const doc = parseMarkdown('- [ ] Primeiro\n- [x] Segundo\n- [ ] Terceiro')
    const toggled = toggleTaskItemAtIndex(doc, 0, true)
    expect(toggled.content?.[0]?.content?.map((item) => item.attrs?.checked)).toEqual([true, true, false])
    const untoggled = toggleTaskItemAtIndex(toggled, 1, false)
    expect(untoggled.content?.[0]?.content?.map((item) => item.attrs?.checked)).toEqual([true, false, false])
  })

  it('RichTextView renderiza checkboxes acessíveis, alterna por clique e Enter, e isola eventos', () => {
    const onToggleTask = vi.fn()
    const doc = parseMarkdown('- [ ] Pendente\n- [x] Concluída')

    render(<RichTextView document={doc} onToggleTask={onToggleTask} />)

    const items = screen.getAllByRole('checkbox')
    expect(items).toHaveLength(2)
    expect(items[0]).not.toBeChecked()
    expect(items[1]).toBeChecked()

    expect(screen.getByTestId('task-item-0')).toHaveAttribute('data-checked', 'false')
    expect(screen.getByTestId('task-item-1')).toHaveAttribute('data-checked', 'true')

    fireEvent.click(items[0]!)
    expect(onToggleTask).toHaveBeenCalledWith(0, true)

    fireEvent.keyDown(items[1]!, { key: 'Enter' })
    expect(onToggleTask).toHaveBeenCalledWith(1, false)
  })
})
