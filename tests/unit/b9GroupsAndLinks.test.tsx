import { describe, expect, it } from 'vitest'
import {
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
  validateWorkspaceBackup,
} from '../../src/core/domain/backup'
import {
  richTextDocument,
  type CanvasRecord,
  type CanvasSnapshot,
  type EdgeRecord,
  type GroupRecord,
  type ReferenceCard,
  type TextNodeRecord,
  type WorkspaceRecord,
} from '../../src/core/domain/canvas'
import {
  buildProjectLinkTargetIndex,
  convertEdgeToCardLink,
  extractMentionTargetsFromRichText,
  listNodeLinkTargetOptions,
  resolveCardLinks,
  resolveReferenceTarget,
  syncMentionCardLinks,
} from '../../src/core/domain/cardLinks'
import { reconnectEndpoint } from '../../src/features/board/edges/reconnect'
import { removeMember, ungroup } from '../../src/features/board/groupActions'
import { resolveExportScope } from '../../src/features/export/exportScope'

const NOW = 1_700_000_000_000

function makeWorkspace(id = 'ws-1'): WorkspaceRecord {
  return {
    id,
    name: 'Projeto B9',
    description: '',
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeCanvas(id: string, name: string, parentCanvasId: string | null = null): CanvasRecord {
  return {
    id,
    workspaceId: 'ws-1',
    parentCanvasId,
    name,
    description: '',
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeNote(
  id: string,
  canvasId: string,
  title: string,
  x: number,
  y: number,
  groupId?: string,
  extra?: Partial<TextNodeRecord>,
): TextNodeRecord {
  return {
    id,
    canvasId,
    type: 'text',
    ...(groupId ? { groupId } : {}),
    position: { x, y },
    width: 220,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    data: {
      title,
      content: richTextDocument(''),
      presentation: 'note',
    },
    ...extra,
  }
}

function makeGroup(id: string, canvasId: string, name: string): GroupRecord {
  return {
    id,
    canvasId,
    name,
    color: '#ef4e03',
    fillOpacity: 0.08,
    schemaVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeEdge(
  id: string,
  canvasId: string,
  source: string,
  target: string,
  overrides?: Partial<EdgeRecord>,
): EdgeRecord {
  return {
    id,
    canvasId,
    source,
    target,
    sourceHandle: 'right',
    targetHandle: 'left',
    label: '',
    path: 'bezier',
    direction: 'forward',
    color: '#878783',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeBaseSnapshot(): CanvasSnapshot {
  const canvas = makeCanvas('c-root', 'Principal')
  const g1 = makeGroup('g-alpha', canvas.id, 'Aliança')
  const g2 = makeGroup('g-beta', canvas.id, 'Facção')
  const n1 = makeNote('n-1', canvas.id, 'Membro A1', 0, 0, g1.id)
  const n2 = makeNote('n-2', canvas.id, 'Membro A2', 260, 0, g1.id)
  const n3 = makeNote('n-3', canvas.id, 'Membro B1', 600, 0, g2.id)
  const n4 = makeNote('n-4', canvas.id, 'Membro B2', 860, 0, g2.id)
  const nFree = makeNote('n-free', canvas.id, 'Aliança', 0, 320) // homônimo ao grupo g-alpha

  return {
    canvas,
    nodes: [n1, n2, n3, n4, nFree],
    groups: [g1, g2],
    edges: [
      makeEdge('e-gg', canvas.id, g1.id, g2.id),
      makeEdge('e-ng', canvas.id, nFree.id, g1.id),
      makeEdge('e-nn', canvas.id, n1.id, n2.id),
    ],
  }
}

describe('B9 / NX-16 — Grupos em conexões, vínculos, menções, dissolução e backup', () => {
  it('permite reconectar setas para grupo↔grupo e grupo↔cartão e rejeita self-loop/duplicata', () => {
    const snap = makeBaseSnapshot()
    const free2 = makeNote('n-free-2', snap.canvas.id, 'Livre 2', 320, 320)
    const withExtra: CanvasSnapshot = {
      ...snap,
      nodes: [...snap.nodes, free2],
    }

    // Reconectar e-ng (n-free -> g-alpha) para n-free-2 -> g-alpha
    const reconnected = reconnectEndpoint(withExtra, 'e-ng', 'source', free2.id, 'right')
    expect(reconnected.edges.find((e) => e.id === 'e-ng')?.source).toBe(free2.id)
    expect(reconnected.edges.find((e) => e.id === 'e-ng')?.target).toBe('g-alpha')

    // Self-loop em grupo deve falhar
    expect(() =>
      reconnectEndpoint(withExtra, 'e-gg', 'target', 'g-alpha', 'right'),
    ).toThrow(/ele mesmo/i)

    // Par duplicado envolvendo grupo deve falhar
    expect(() =>
      reconnectEndpoint(withExtra, 'e-ng', 'source', 'g-beta', 'right'),
    ).toThrow(/Já existe/i)
  })

  it('dissolve grupo via ungroup removendo setas incidentes atomicamente, preservando membros, setas alheias e vínculos indisponíveis', () => {
    let snap = makeBaseSnapshot()
    // Converte seta e-ng (n-free -> g-alpha) em vínculo explícito no cartão n-free
    snap = {
      ...snap,
      nodes: convertEdgeToCardLink(snap.nodes, 'n-free', 'g-alpha', snap.edges[1]!, {
        targetKind: 'group',
        targetLabel: 'Aliança',
        targetCanvasId: snap.canvas.id,
        createdAt: NOW,
        linkId: 'link-g-alpha',
      }),
    }

    const dissolved = ungroup(snap, 'g-alpha')

    // Grupo removido
    expect(dissolved.groups.map((g) => g.id)).toEqual(['g-beta'])
    // Setas incidentes a g-alpha removidas; seta alheia cartão↔cartão preservada
    expect(dissolved.edges.map((e) => e.id)).toEqual(['e-nn'])
    // Membros preservados sem groupId
    expect(dissolved.nodes.find((n) => n.id === 'n-1')?.groupId).toBeUndefined()
    expect(dissolved.nodes.find((n) => n.id === 'n-2')?.groupId).toBeUndefined()

    // Vínculo salvo em n-free foi preservado como explicit (sem sourceEdgeId) e está indisponível,
    // SEM redirecionar para o cartão homônimo n-free!
    const sourceNode = dissolved.nodes.find((n) => n.id === 'n-free')!
    expect(sourceNode.cardLinks).toHaveLength(1)
    expect(sourceNode.cardLinks![0]!.sourceEdgeId).toBeUndefined()
    expect(sourceNode.cardLinks![0]!.origins).toEqual(['explicit'])

    const index = buildProjectLinkTargetIndex([dissolved.canvas], [dissolved])
    const resolved = resolveCardLinks(sourceNode.cardLinks, index)
    expect(resolved).toHaveLength(1)
    expect(resolved[0]!.targetKind).toBe('group')
    expect(resolved[0]!.available).toBe(false)
    expect(resolved[0]!.displayName).toContain('indisponível')
  })

  it('ao remover o penúltimo membro, dissolve grupo e trata setas incidentes de forma atômica', () => {
    const snap = makeBaseSnapshot()
    const afterRemove = removeMember(snap, 'n-1')

    expect(afterRemove.groups.map((g) => g.id)).toEqual(['g-beta'])
    expect(afterRemove.edges.map((e) => e.id)).toEqual(['e-nn'])
    expect(afterRemove.nodes.find((n) => n.id === 'n-1')?.groupId).toBeUndefined()
    expect(afterRemove.nodes.find((n) => n.id === 'n-2')?.groupId).toBeUndefined()
    // Membros do outro grupo permanecem intactos
    expect(afterRemove.nodes.find((n) => n.id === 'n-3')?.groupId).toBe('g-beta')
  })

  it('lista grupo e cartão homônimos em subcanvases distintos pelo tipo e caminho, sem backlinks', () => {
    const root = makeCanvas('c-root', 'Projeto')
    const sub = makeCanvas('c-sub', 'Facções', root.id)
    const subGroup = makeGroup('g-sub', sub.id, 'Aliança')
    const rootCard = makeNote('n-root-hom', root.id, 'Aliança', 0, 0)
    const subCard1 = makeNote('n-s1', sub.id, 'A', 0, 0, subGroup.id)
    const subCard2 = makeNote('n-s2', sub.id, 'B', 240, 0, subGroup.id)

    const rootSnap: CanvasSnapshot = { canvas: root, nodes: [rootCard], groups: [], edges: [] }
    const subSnap: CanvasSnapshot = { canvas: sub, nodes: [subCard1, subCard2], groups: [subGroup], edges: [] }
    const index = buildProjectLinkTargetIndex([root, sub], [rootSnap, subSnap])

    const options = listNodeLinkTargetOptions(index, { includeGroups: true })
    const homs = options.filter((opt) => opt.name === 'Aliança')
    expect(homs).toHaveLength(2)
    expect(homs.map((h) => ({ kind: h.targetKind, path: h.path }))).toEqual(
      expect.arrayContaining([
        { kind: 'node', path: 'Projeto' },
        { kind: 'group', path: 'Projeto / Facções' },
      ]),
    )

    // Menção a grupo sincroniza origem 'mention' sem criar backlink nem auto-alterar grupo
    const docWithMention = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'mention',
              attrs: {
                targetKind: 'group',
                targetId: subGroup.id,
                targetCanvasId: sub.id,
                label: 'Aliança',
              },
            },
          ],
        },
      ],
    }
    const mentioned = extractMentionTargetsFromRichText(docWithMention)
    expect(mentioned).toEqual([
      { targetKind: 'group', targetId: subGroup.id, targetCanvasId: sub.id, label: 'Aliança' },
    ])
    const updatedSource = syncMentionCardLinks(rootCard, mentioned, NOW)
    expect(updatedSource.cardLinks).toHaveLength(1)
    expect(updatedSource.cardLinks![0]!.targetKind).toBe('group')
    expect(updatedSource.cardLinks![0]!.origins).toEqual(['mention'])

    // Nenhuma referência reversa/backlink é adicionada aos membros do grupo
    expect(subCard1.cardLinks).toBeUndefined()
    expect(subCard2.cardLinks).toBeUndefined()
  })

  it('valida, serializa, restaura e remapeia IDs de backup com setas, vínculos e menções a grupos', () => {
    const ws = makeWorkspace()
    const root = makeCanvas('c-root', 'Projeto')
    const sub = makeCanvas('c-sub', 'Sub', root.id)
    const g1 = makeGroup('g-1', root.id, 'G1')
    const g2 = makeGroup('g-2', root.id, 'G2')
    const n1 = makeNote('n-1', root.id, 'N1', 0, 0, g1.id)
    const n2 = makeNote('n-2', root.id, 'N2', 250, 0, g1.id)
    const n3 = makeNote('n-3', root.id, 'N3', 550, 0, g2.id)
    const n4 = makeNote('n-4', root.id, 'N4', 800, 0, g2.id)
    const gSub = makeGroup('g-sub', sub.id, 'Grupo Sub')
    const ns1 = makeNote('n-s1', sub.id, 'S1', 0, 0, gSub.id)
    const ns2 = makeNote('n-s2', sub.id, 'S2', 250, 0, gSub.id)

    const refToGroup: ReferenceCard = {
      id: 'ref-g-sub',
      canvasId: root.id,
      type: 'reference',
      position: { x: 0, y: 240 },
      width: 220,
      height: 56,
      zIndex: 2,
      schemaVersion: 1,
      createdAt: NOW,
      updatedAt: NOW,
      data: {
        title: 'Grupo Sub',
        targetCanvasId: sub.id,
        targetKind: 'group',
        targetId: gSub.id,
      },
    }

    const noteWithMention: TextNodeRecord = {
      ...makeNote('n-origin', root.id, 'Origem', 300, 240),
      cardLinks: [
        {
          id: 'lnk-1',
          targetKind: 'group',
          targetId: gSub.id,
          targetCanvasId: sub.id,
          label: 'Grupo Sub',
          origins: ['mention', 'explicit'],
          createdAt: NOW,
        },
      ],
      data: {
        title: 'Origem',
        presentation: 'note',
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'mention',
                  attrs: {
                    targetKind: 'group',
                    targetId: gSub.id,
                    targetCanvasId: sub.id,
                    label: 'Grupo Sub',
                  },
                },
              ],
            },
          ],
        },
      },
    }

    const json = serializeWorkspaceBackup(ws, [
      {
        canvas: root,
        nodes: [n1, n2, n3, n4, refToGroup, noteWithMention],
        groups: [g1, g2],
        edges: [
          makeEdge('e-gg', root.id, g1.id, g2.id),
          makeEdge('e-ng', root.id, noteWithMention.id, g1.id),
        ],
      },
      {
        canvas: sub,
        nodes: [ns1, ns2],
        groups: [gSub],
        edges: [],
      },
    ])

    const parsed = parseWorkspaceBackup(json)
    let counter = 0
    const remapped = remapWorkspaceBackup(parsed, 'Cópia B9', () => `new-${++counter}`)

    const newRoot = remapped.canvases.find((c) => c.canvas.name === 'Projeto')!
    const newSub = remapped.canvases.find((c) => c.canvas.name === 'Sub')!
    const newSubGroup = newSub.groups[0]!
    expect(newSubGroup.id).not.toBe(gSub.id)

    // Setas grupo↔grupo e cartão↔grupo foram remapeadas para IDs novos válidos
    expect(() =>
      validateWorkspaceBackup({
        format: 'nexora-workspace-backup',
        schemaVersion: 1,
        exportedAt: NOW,
        workspace: remapped.workspace,
        canvases: remapped.canvases,
      }),
    ).not.toThrow()

    const remappedRef = newRoot.nodes.find((n): n is ReferenceCard => n.type === 'reference')!
    expect(remappedRef.data.targetKind).toBe('group')
    expect(remappedRef.data.targetId).toBe(newSubGroup.id)
    expect(remappedRef.data.targetCanvasId).toBe(newSub.canvas.id)

    const remappedOrigin = newRoot.nodes.find((n): n is TextNodeRecord => n.type === 'text' && n.data.title === 'Origem')!
    expect(remappedOrigin.cardLinks![0]!.targetId).toBe(newSubGroup.id)
    const mentionTargets = extractMentionTargetsFromRichText(remappedOrigin.data.content)
    expect(mentionTargets[0]!.targetId).toBe(newSubGroup.id)

    // Resolução na cópia encontra o novo grupo
    const remappedIndex = buildProjectLinkTargetIndex(
      remapped.canvases.map((c) => c.canvas),
      remapped.canvases,
    )
    expect(resolveReferenceTarget(remappedRef, remappedIndex).available).toBe(true)
  })

  it('resolveExportScope inclui setas incidentes a grupos quando todos os membros estão no escopo', () => {
    const snap = makeBaseSnapshot()
    const fullScope = resolveExportScope(snap, 'canvas', {
      nodeIds: [],
      groupId: null,
      edgeId: null,
    })
    expect(fullScope.edges.map((e) => e.id).sort()).toEqual(['e-gg', 'e-ng', 'e-nn'])

    // Selecionar apenas um grupo inclui apenas setas entre membros do grupo (não e-gg nem e-ng)
    const singleGroupScope = resolveExportScope(snap, 'selection', {
      nodeIds: [],
      groupId: 'g-alpha',
      edgeId: null,
    })
    expect(singleGroupScope.groups.map((g) => g.id)).toEqual(['g-alpha'])
    expect(singleGroupScope.edges.map((e) => e.id)).toEqual(['e-nn'])
    expect(singleGroupScope.excluded.edges).toBe(2)
  })
})
