// @vitest-environment node
import { describe, expect, test } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  parseWorkspaceBackup,
  remapWorkspaceBackup,
  serializeWorkspaceBackup,
} from './backup'
import {
  canvasSnapshotSchema,
  extractRichTextPlainText,
  getTextNodePlainSearchText,
  nodeSchema,
  richTextDocument,
  type CanvasSnapshot,
  type RichText,
  type TextNodeRecord,
  type WorkspaceRecord,
} from './canvas'

const STAMP = 1_766_500_000_000

function makeWorkspace(): WorkspaceRecord {
  return {
    id: 'ws-teste',
    name: 'Caderno de Testes',
    description: 'Projeto descartável para validação de contrato e legado.',
    createdAt: STAMP,
    updatedAt: STAMP,
  }
}

function makeRichDocument(): RichText {
  return {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Roteiro do Farol' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Sinal ' },
          { type: 'text', text: 'importante', marks: [{ type: 'highlight' }, { type: 'bold' }] },
          { type: 'text', text: ' em ' },
          {
            type: 'text',
            text: 'carta náutica',
            marks: [{ type: 'link', attrs: { href: 'https://exemplo.local/carta' } }],
          },
          { type: 'text', text: '.' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lanterna reserva' }] }],
          },
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'codigo_mar', marks: [{ type: 'code' }] }],
              },
            ],
          },
        ],
      },
      {
        type: 'blockquote',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Observar a maré baixa.' }] }],
      },
    ],
  }
}

function makeBaseSnapshot(nodes: CanvasSnapshot['nodes']): CanvasSnapshot {
  return {
    canvas: {
      id: 'canvas-raiz',
      workspaceId: 'ws-teste',
      parentCanvasId: null,
      name: 'Quadro Principal',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    nodes,
    edges: [],
    groups: [],
  }
}

function makeTextNode(overrides: Partial<TextNodeRecord> = {}): TextNodeRecord {
  return {
    id: 'nota-1',
    canvasId: 'canvas-raiz',
    type: 'text',
    position: { x: 120, y: 80 },
    width: 280,
    height: 160,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    data: {
      title: 'Título da nota',
      content: richTextDocument('Corpo inicial'),
      presentation: 'note',
    },
    ...overrides,
  }
}

describe('contrato C2 em domínio e backup (compatibilidade legada)', () => {
  test('preserva fontes por nota e IDs desconhecidos ao exportar e importar', () => {
    const note = makeTextNode()
    note.data.typography = { titleFontId: 'cloister-black', bodyFontId: 'fonte-futura' }
    const json = serializeWorkspaceBackup(makeWorkspace(), [makeBaseSnapshot([note])], STAMP)
    const restored = parseWorkspaceBackup(json).canvases[0]?.nodes[0]
    expect(restored?.type).toBe('text')
    if (restored?.type === 'text') expect(restored.data.typography).toEqual(note.data.typography)
    expect(nodeSchema.parse(note)).toEqual(note)
  })
  test('preserva tamanho e família nos cards de imagem, forma e vínculo após restaurar', () => {
    const { data: _data, ...base } = makeTextNode()
    const typography = {
      titleFontId: 'cloister-black', bodyFontId: 'source-serif-4', titleFontSize: 28, bodyFontSize: 16,
    }
    const cards: CanvasSnapshot['nodes'] = [
      { ...base, id: 'foto', type: 'image', data: { title: 'Foto', description: 'Legenda legada', typography } },
      { ...base, id: 'forma', type: 'shape', data: { title: 'Nome indexado', kind: 'triangle', contentTitle: 'Título interno', typography } },
      { ...base, id: 'subcanvas', type: 'subcanvas', data: { title: 'Subcanvas', targetCanvasId: 'filho', typography } },
      { ...base, id: 'referencia', type: 'reference', data: { title: 'Referência', targetCanvasId: 'filho', description: 'Descrição', typography } },
    ]
    const parent = makeBaseSnapshot(cards)
    const child = {
      ...makeBaseSnapshot([]),
      canvas: { ...parent.canvas, id: 'filho', parentCanvasId: parent.canvas.id },
    }
    const json = serializeWorkspaceBackup(makeWorkspace(), [parent, child], STAMP)
    const restored = parseWorkspaceBackup(json)
    expect(restored.canvases[0]?.nodes).toEqual(cards)
    expect(cards.map((card) => nodeSchema.parse(card))).toEqual(cards)
  })

  test('aceita backup legado sem bodyColor, titleColor ou descriptionState sem alterar os campos ausentes', () => {
    const legacyBackup = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        {
          canvas: {
            id: 'canvas-raiz',
            workspaceId: 'ws-teste',
            parentCanvasId: null,
            name: 'Quadro Legado',
            description: '',
            viewport: { x: 0, y: 0, zoom: 1 },
            createdAt: STAMP,
            updatedAt: STAMP,
          },
          nodes: [
            {
              id: 'nota-legada',
              canvasId: 'canvas-raiz',
              type: 'text',
              position: { x: 10, y: 20 },
              width: 260,
              height: 140,
              zIndex: 1,
              style: {
                backgroundColor: '#292929',
                borderColor: '#3A3A39',
              },
              schemaVersion: 1,
              createdAt: STAMP,
              updatedAt: STAMP,
              data: {
                title: 'Nota legada',
                content: richTextDocument('Texto salvo antes da C2.'),
                presentation: 'note',
              },
            },
            {
              id: 'livre-legado',
              canvasId: 'canvas-raiz',
              type: 'text',
              position: { x: 320, y: 20 },
              width: 220,
              height: 90,
              zIndex: 2,
              schemaVersion: 1,
              createdAt: STAMP,
              updatedAt: STAMP,
              data: {
                title: 'Texto livre legado',
                content: richTextDocument(''),
                presentation: 'free',
              },
            },
          ],
          edges: [],
          groups: [],
        },
      ],
    }

    const parsed = parseWorkspaceBackup(JSON.stringify(legacyBackup))
    const snapshot = canvasSnapshotSchema.parse(parsed.canvases[0])
    const [legacyNote, legacyFree] = snapshot.nodes

    expect(legacyNote.type).toBe('text')
    expect(legacyNote.style?.titleColor).toBeUndefined()
    expect(legacyNote.style?.bodyColor).toBeUndefined()
    if (legacyNote.type === 'text') {
      expect(legacyNote.data.descriptionState).toBeUndefined()
      expect('descriptionState' in legacyNote.data).toBe(false)
    }

    expect(legacyFree.type).toBe('text')
    expect(legacyFree.style).toBeUndefined()
    if (legacyFree.type === 'text') {
      expect(legacyFree.data.descriptionState).toBeUndefined()
    }

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Caderno Legado Importado', () => `novo-${++seq}`)
    const remappedNote = remapped.canvases[0].nodes[0]
    expect(remappedNote.style?.titleColor).toBeUndefined()
    expect(remappedNote.style?.bodyColor).toBeUndefined()
    if (remappedNote.type === 'text') {
      expect(remappedNote.data.descriptionState).toBeUndefined()
    }
  })

  test('preserva formatação de imagens e texto de formas no backup estrito', () => {
    const snapshot = makeBaseSnapshot([
      { ...makeTextNode({ id: 'foto' }), type: 'image',
        data: { title: 'Foto', description: 'Porto', titleMarks: ['bold'], src: '/cais-velho.jpg' } },
      { ...makeTextNode({ id: 'forma' }), type: 'shape',
        data: { kind: 'rectangle', title: 'Índice', contentTitle: 'Cena', titleAlignment: 'center',
          titleMarks: ['italic'], content: makeRichDocument() } },
    ])
    const json = serializeWorkspaceBackup(makeWorkspace(), [snapshot], STAMP)
    expect(parseWorkspaceBackup(json).canvases[0].nodes).toEqual(snapshot.nodes)
  })

  test('preserva bodyColor, titleColor, descriptionState e rich text na ida e volta do backup', () => {
    const richContent = makeRichDocument()
    const nodes: TextNodeRecord[] = [
      makeTextNode({
        id: 'nota-so-titulo',
        style: {
          backgroundColor: '#292929',
          fillOpacity: 0,
          titleColor: '#F5EFE6',
        },
        data: {
          title: 'Somente título',
          content: richTextDocument(''),
          presentation: 'note',
          descriptionState: 'absent',
        },
      }),
      makeTextNode({
        id: 'nota-aberta',
        style: {
          backgroundColor: '#1E242B',
          titleColor: '#FFFFFF',
          bodyColor: '#D6E0EB',
        },
        data: {
          title: 'Nota aberta',
          content: richContent,
          presentation: 'note',
          descriptionState: 'open',
        },
      }),
      makeTextNode({
        id: 'nota-recolhida',
        style: {
          bodyColor: '#CBD5E1',
        },
        data: {
          title: 'Nota recolhida',
          content: richContent,
          presentation: 'note',
          descriptionState: 'collapsed',
        },
      }),
    ]

    const serialized = serializeWorkspaceBackup(makeWorkspace(), [makeBaseSnapshot(nodes)], STAMP)
    const parsed = parseWorkspaceBackup(serialized)

    let seq = 0
    const remapped = remapWorkspaceBackup(parsed, 'Cópia C2', () => `id-${++seq}`)
    const [onlyTitle, openNote, collapsedNote] = remapped.canvases[0].nodes

    expect(onlyTitle.style).toEqual({
      backgroundColor: '#292929',
      fillOpacity: 0,
      titleColor: '#F5EFE6',
    })
    expect(onlyTitle.style?.bodyColor).toBeUndefined()
    if (onlyTitle.type === 'text') {
      expect(onlyTitle.data.descriptionState).toBe('absent')
    }

    expect(openNote.style).toEqual({
      backgroundColor: '#1E242B',
      titleColor: '#FFFFFF',
      bodyColor: '#D6E0EB',
    })
    if (openNote.type === 'text') {
      expect(openNote.data.descriptionState).toBe('open')
      expect(openNote.data.content).toEqual(richContent)
    }

    expect(collapsedNote.style).toEqual({ bodyColor: '#CBD5E1' })
    expect(collapsedNote.style?.titleColor).toBeUndefined()
    if (collapsedNote.type === 'text') {
      expect(collapsedNote.data.descriptionState).toBe('collapsed')
      expect(collapsedNote.data.content).toEqual(richContent)
    }
  })

  test('preserva extração de texto puro para busca inclusive em notas recolhidas e legadas', () => {
    const richContent = makeRichDocument()
    const collapsedNode = makeTextNode({
      id: 'nota-recolhida-busca',
      data: {
        title: 'Farol Norte',
        content: richContent,
        presentation: 'note',
        descriptionState: 'collapsed',
      },
    })
    const legacyNode = makeTextNode({
      id: 'nota-legada-busca',
      data: {
        title: 'Registro antigo',
        content: richContent,
        presentation: 'note',
      },
    })

    const plainBody = extractRichTextPlainText(collapsedNode.data.content)
    expect(plainBody).toContain('Roteiro do Farol')
    expect(plainBody).toContain('Sinal importante em carta náutica.')
    expect(plainBody).toContain('Lanterna reserva')
    expect(plainBody).toContain('codigo_mar')
    expect(plainBody).toContain('Observar a maré baixa.')

    const collapsedSearchable = getTextNodePlainSearchText(collapsedNode)
    expect(collapsedSearchable).toContain('Farol Norte')
    expect(collapsedSearchable).toContain('carta náutica')
    expect(collapsedSearchable).toContain('Observar a maré baixa.')

    const legacySearchable = getTextNodePlainSearchText(legacyNode)
    expect(legacySearchable).toContain('Registro antigo')
    expect(legacySearchable).toContain('Lanterna reserva')

    // O documento Tiptap canônico continua intacto após a extração textual
    expect(collapsedNode.data.content).toEqual(richContent)
  })

  test('rejeita bodyColor, titleColor, descriptionState inválidos e links inseguros em notas recolhidas', () => {
    expect(() =>
      nodeSchema.parse(
        makeTextNode({
          style: { bodyColor: '#FFF' as `#${string}` },
        }),
      ),
    ).toThrow()

    expect(() =>
      nodeSchema.parse(
        makeTextNode({
          style: { titleColor: 'rgb(255, 255, 255)' as `#${string}` },
        }),
      ),
    ).toThrow()

    expect(() =>
      nodeSchema.parse(
        makeTextNode({
          data: {
            title: 'Estado inválido',
            content: richTextDocument('Teste'),
            presentation: 'note',
            descriptionState: 'hidden' as 'collapsed',
          },
        }),
      ),
    ).toThrow()

    const invalidBackupColor = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeBaseSnapshot([
          makeTextNode({
            style: { bodyColor: 'azul' as `#${string}` },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(invalidBackupColor))).toThrow()

    const invalidBackupState = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeBaseSnapshot([
          makeTextNode({
            data: {
              title: 'Inválido',
              content: richTextDocument('Corpo'),
              presentation: 'note',
              descriptionState: 'minimized' as 'collapsed',
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(invalidBackupState))).toThrow()

    const unsafeCollapsedLink = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: STAMP,
      workspace: makeWorkspace(),
      canvases: [
        makeBaseSnapshot([
          makeTextNode({
            data: {
              title: 'Link inseguro recolhido',
              presentation: 'note',
              descriptionState: 'collapsed',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'clique',
                        marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                      },
                    ],
                  },
                ],
              },
            },
          }),
        ]),
      ],
    }
    expect(() => parseWorkspaceBackup(JSON.stringify(unsafeCollapsedLink))).toThrow(
      'Link inseguro não é permitido no backup.',
    )
  })
})
