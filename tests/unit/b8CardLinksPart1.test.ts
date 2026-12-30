import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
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
  type ReferenceCard,
  type TextNodeRecord,
  type WorkspaceRecord,
} from '../../src/core/domain/canvas'
import {
  buildProjectLinkTargetIndex,
  convertEdgeToCardLink,
  filterLinkTargetOptions,
  listNodeLinkTargetOptions,
  preserveCardLinksOnDeletedEdges,
  removeCardLinkById,
  removeCardLinkOrigin,
  resolveCardLinks,
  resolveReferenceTarget,
  upsertCardLink,
} from '../../src/core/domain/cardLinks'

function makeWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-1',
    name: 'Projeto Teste',
    description: '',
    createdAt: 1000,
    updatedAt: 1000,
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
    createdAt: 1000,
    updatedAt: 1000,
  }
}

function makeTextNode(id: string, canvasId: string, title: string): TextNodeRecord {
  return {
    id,
    canvasId,
    type: 'text',
    position: { x: 10, y: 20 },
    width: 240,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 1000,
    updatedAt: 1000,
    data: {
      title,
      content: richTextDocument('Conteúdo'),
      presentation: 'note',
    },
  }
}

function makeEdge(id: string, canvasId: string, source: string, target: string, direction: EdgeRecord['direction'] = 'none'): EdgeRecord {
  return {
    id,
    canvasId,
    source,
    target,
    label: '',
    path: 'bezier',
    direction,
    color: '#878783',
    createdAt: 1000,
    updatedAt: 1000,
  }
}

describe('B8 Parte 1 — Vínculos entre cartões (NX-18)', () => {
  it('distingue homônimos pelo caminho completo e filtra por nome ou caminho', () => {
    const root = makeCanvas('c-root', 'Universo')
    const subA = makeCanvas('c-sub-a', 'Personagens', root.id)
    const subB = makeCanvas('c-sub-b', 'Organizações', root.id)

    const alpha = makeTextNode('n-a', subA.id, 'Agente X')
    const beta = makeTextNode('n-b', subB.id, 'Agente X')

    const index = buildProjectLinkTargetIndex(
      [root, subA, subB],
      [
        { canvas: root, nodes: [], edges: [], groups: [] },
        { canvas: subA, nodes: [alpha], edges: [], groups: [] },
        { canvas: subB, nodes: [beta], edges: [], groups: [] },
      ],
    )

    const options = listNodeLinkTargetOptions(index)
    expect(options).toHaveLength(2)
    expect(options[0]?.path).toBe('Universo / Organizações')
    expect(options[1]?.path).toBe('Universo / Personagens')

    const filtered = filterLinkTargetOptions(options, 'personagens')
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.targetId).toBe('n-a')
  })

  it('deduplica destinos distintos combinando origens e reflete renomeações sem backlink automático', () => {
    const root = makeCanvas('c-root', 'Universo')
    const source = makeTextNode('n-source', root.id, 'Jason')
    const target = makeTextNode('n-target', root.id, 'Lucia')

    let links = upsertCardLink(source.cardLinks, {
      id: 'l-1',
      targetKind: 'node',
      targetId: target.id,
      targetCanvasId: root.id,
      label: 'Lucia',
      origin: 'explicit',
      createdAt: 1100,
    })
    links = upsertCardLink(links, {
      targetKind: 'node',
      targetId: target.id,
      targetCanvasId: root.id,
      label: 'Lucia',
      origin: 'mention',
      createdAt: 1200,
    })
    links = upsertCardLink(links, {
      targetKind: 'node',
      targetId: target.id,
      targetCanvasId: root.id,
      label: 'Lucia',
      origin: 'mention',
      createdAt: 1300,
    })

    expect(links).toHaveLength(1)
    expect(links[0]?.origins).toEqual(['explicit', 'mention'])

    // Renomear o destino deve refletir na resolução pelo ID estável
    const renamedTarget: TextNodeRecord = {
      ...target,
      data: { ...target.data, title: 'Lucia Caminos' },
    }
    const index = buildProjectLinkTargetIndex(
      [root],
      [{ canvas: root, nodes: [{ ...source, cardLinks: links }, renamedTarget], edges: [], groups: [] }],
    )

    const resolvedSource = resolveCardLinks(links, index)
    expect(resolvedSource).toHaveLength(1)
    expect(resolvedSource[0]?.displayName).toBe('Lucia Caminos')
    expect(resolvedSource[0]?.available).toBe(true)

    // Sem backlink automático na direção reversa
    const resolvedTarget = resolveCardLinks(renamedTarget.cardLinks, index)
    expect(resolvedTarget).toHaveLength(0)

    // Remover apenas uma origem ('mention') mantém 'explicit'
    const afterRemoveMention = removeCardLinkOrigin(links, 'node', target.id, 'mention')
    expect(afterRemoveMention).toHaveLength(1)
    expect(afterRemoveMention[0]?.origins).toEqual(['explicit'])

    // Remover vínculo explícito pelo ID limpa o registro
    expect(removeCardLinkById(afterRemoveMention, 'l-1')).toHaveLength(0)
  })

  it('mostra destino excluído como indisponível sem resolver por nome', () => {
    const root = makeCanvas('c-root', 'Universo')
    const source = makeTextNode('n-source', root.id, 'Jason')
    const homonym = makeTextNode('n-new-lucia', root.id, 'Lucia')

    const links = upsertCardLink(source.cardLinks, {
      id: 'l-missing',
      targetKind: 'node',
      targetId: 'n-deleted-lucia',
      targetCanvasId: root.id,
      label: 'Lucia',
      origin: 'explicit',
      createdAt: 1100,
    })

    const refCard: ReferenceCard = {
      id: 'ref-1',
      canvasId: root.id,
      type: 'reference',
      position: { x: 0, y: 0 },
      width: 220,
      height: 56,
      zIndex: 2,
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 1000,
      data: {
        title: 'Lucia',
        targetCanvasId: root.id,
        targetKind: 'node',
        targetId: 'n-deleted-lucia',
      },
    }

    const index = buildProjectLinkTargetIndex(
      [root],
      [{ canvas: root, nodes: [{ ...source, cardLinks: links }, homonym, refCard], edges: [], groups: [] }],
    )

    const resolved = resolveCardLinks(links, index)
    expect(resolved).toHaveLength(1)
    expect(resolved[0]?.available).toBe(false)
    expect(resolved[0]?.targetId).toBe('n-deleted-lucia')
    expect(resolved[0]?.displayName).toContain('indisponível')

    const resolvedRef = resolveReferenceTarget(refCard, index)
    expect(resolvedRef.isStableTarget).toBe(true)
    expect(resolvedRef.available).toBe(false)
    expect(resolvedRef.displayName).toBe('Destino indisponível')
  })

  it('converte seta (inclusive sem ponta ou bidirecional) em vínculo unidirecional e preserva vínculo ao excluir seta', () => {
    const root = makeCanvas('c-root', 'Universo')
    const a = makeTextNode('n-a', root.id, 'Jason')
    const b = makeTextNode('n-b', root.id, 'Lucia')
    const edge = makeEdge('e-1', root.id, a.id, b.id, 'both')

    // Conversão explícita B -> A (não infere reciprocidade!)
    const afterConvert = convertEdgeToCardLink([a, b], b.id, a.id, edge, {
      createdAt: 2000,
      linkId: 'l-edge',
    })
    const convertedA = afterConvert.find((n) => n.id === a.id)!
    const convertedB = afterConvert.find((n) => n.id === b.id)!

    expect(convertedA.cardLinks).toBeUndefined()
    expect(convertedB.cardLinks).toHaveLength(1)
    expect(convertedB.cardLinks?.[0]?.origins).toEqual(['edge'])
    expect(convertedB.cardLinks?.[0]?.sourceEdgeId).toBe(edge.id)

    // Proposta operacional: apagar seta preserva vínculo como explícito e remove sourceEdgeId
    const afterDeleteEdge = preserveCardLinksOnDeletedEdges(afterConvert, new Set([edge.id]))
    const preservedB = afterDeleteEdge.find((n) => n.id === b.id)!
    expect(preservedB.cardLinks).toHaveLength(1)
    expect(preservedB.cardLinks?.[0]?.targetId).toBe(a.id)
    expect(preservedB.cardLinks?.[0]?.origins).toEqual(['explicit'])
    expect(preservedB.cardLinks?.[0]?.sourceEdgeId).toBeUndefined()
  })

  it('suporta compatibilidade legada e remapeia IDs de vínculos, setas e referências avulsas no backup', () => {
    const workspace = makeWorkspace()
    const root = makeCanvas('c-root', 'Universo')
    const sub = makeCanvas('c-sub', 'Personagens', root.id)
    const nSource = makeTextNode('n-source', root.id, 'Mapa')
    const nTarget = makeTextNode('n-target', sub.id, 'Lucia')
    const nSameCanvas = makeTextNode('n-local', root.id, 'Base')
    const edge = makeEdge('e-1', root.id, nSource.id, nSameCanvas.id, 'forward')

    const sourceWithLinks: TextNodeRecord = {
      ...nSource,
      cardLinks: [
        {
          id: 'l-valid',
          targetKind: 'node',
          targetId: nTarget.id,
          targetCanvasId: sub.id,
          label: 'Lucia',
          origins: ['explicit'],
          createdAt: 1000,
        },
        {
          id: 'l-edge',
          targetKind: 'node',
          targetId: nSameCanvas.id,
          targetCanvasId: root.id,
          label: 'Base',
          origins: ['edge'],
          sourceEdgeId: edge.id,
          createdAt: 1000,
        },
        {
          id: 'l-missing',
          targetKind: 'node',
          targetId: 'n-deleted',
          targetCanvasId: sub.id,
          label: 'Fantasma',
          origins: ['explicit'],
          createdAt: 1000,
        },
      ],
    }

    const refCard: ReferenceCard = {
      id: 'ref-card-link',
      canvasId: root.id,
      type: 'reference',
      position: { x: 50, y: 50 },
      width: 220,
      height: 56,
      zIndex: 2,
      schemaVersion: 1,
      createdAt: 1000,
      updatedAt: 1000,
      data: {
        title: 'Base',
        targetCanvasId: root.id,
        targetKind: 'node',
        targetId: nSameCanvas.id,
      },
    }

    const canvases: CanvasSnapshot[] = [
      { canvas: root, nodes: [sourceWithLinks, nSameCanvas, refCard], edges: [edge], groups: [] },
      { canvas: sub, nodes: [nTarget], edges: [], groups: [] },
    ]

    const json = serializeWorkspaceBackup(workspace, canvases, 5000)
    const parsed = parseWorkspaceBackup(json)

    let counter = 0
    const nextId = () => `new-${++counter}`
    const remapped = remapWorkspaceBackup(parsed, 'Projeto Cópia', nextId)

    const remappedRoot = remapped.canvases.find((c) => c.canvas.name === 'Universo')!
    const remappedSub = remapped.canvases.find((c) => c.canvas.name === 'Personagens')!
    const remappedSource = remappedRoot.nodes.find((n) => n.type === 'text' && n.data.title === 'Mapa')!
    const remappedTarget = remappedSub.nodes.find((n) => n.type === 'text' && n.data.title === 'Lucia')!
    const remappedLocal = remappedRoot.nodes.find((n) => n.type === 'text' && n.data.title === 'Base')!
    const remappedEdge = remappedRoot.edges[0]!
    const remappedRef = remappedRoot.nodes.find((n) => n.type === 'reference') as ReferenceCard

    const links = remappedSource.cardLinks ?? []
    expect(links).toHaveLength(3)

    const linkValid = links.find((l) => l.label === 'Lucia')!
    expect(linkValid.targetId).toBe(remappedTarget.id)
    expect(linkValid.targetCanvasId).toBe(remappedSub.canvas.id)

    const linkEdge = links.find((l) => l.label === 'Base')!
    expect(linkEdge.targetId).toBe(remappedLocal.id)
    expect(linkEdge.sourceEdgeId).toBe(remappedEdge.id)

    const linkMissing = links.find((l) => l.label === 'Fantasma')!
    expect(linkMissing.targetId).not.toBe('n-deleted')
    expect(linkMissing.targetId).not.toBe(remappedTarget.id)

    expect(remappedRef.data.targetId).toBe(remappedLocal.id)
    expect(remappedRef.data.targetCanvasId).toBe(remappedRoot.canvas.id)

    // Compatibilidade legada: backup sem cardLinks nem targetId em reference continua válido
    const legacyBackup = validateWorkspaceBackup({
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: 5000,
      workspace,
      canvases: [
        {
          canvas: root,
          nodes: [
            nSource,
            {
              ...refCard,
              data: {
                title: 'Personagens',
                targetCanvasId: sub.id,
              },
            },
          ],
          edges: [],
          groups: [],
        },
        { canvas: sub, nodes: [nTarget], edges: [], groups: [] },
      ],
    })
    expect(legacyBackup.canvases).toHaveLength(2)
  })
})
