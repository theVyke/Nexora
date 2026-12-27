import { describe, expect, it } from 'vitest'
import { richTextDocument, type RichText } from '../../src/core/domain/canvas'
import { isSafeNoteLink, parseMarkdown, serializeMarkdown } from '../../src/features/tools/markdown'

describe('isSafeNoteLink', () => {
  it('aceita protocolos permitidos, âncoras e caminhos relativos', () => {
    expect(isSafeNoteLink('https://nexora.app/docs?a=1#topo')).toBe(true)
    expect(isSafeNoteLink('http://localhost:5173/canvas')).toBe(true)
    expect(isSafeNoteLink('mailto:contato@nexora.app')).toBe(true)
    expect(isSafeNoteLink('tel:+5511999999999')).toBe(true)
    expect(isSafeNoteLink('#secao-1')).toBe(true)
    expect(isSafeNoteLink('/canvas/farol')).toBe(true)
    expect(isSafeNoteLink('./nota.md')).toBe(true)
    expect(isSafeNoteLink('../indice.md')).toBe(true)
  })

  it('rejeita esquemas perigosos, ofuscados, vazios e protocol-relative', () => {
    expect(isSafeNoteLink('')).toBe(false)
    expect(isSafeNoteLink('   ')).toBe(false)
    expect(isSafeNoteLink('javascript:alert(1)')).toBe(false)
    expect(isSafeNoteLink('  JaVaScRiPt:alert(1)')).toBe(false)
    expect(isSafeNoteLink('java\tscript:alert(1)')).toBe(false)
    expect(isSafeNoteLink('vbscript:msgbox(1)')).toBe(false)
    expect(isSafeNoteLink('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeNoteLink('file:///C:/Windows/win.ini')).toBe(false)
    expect(isSafeNoteLink('blob:https://nexora.app/123')).toBe(false)
    expect(isSafeNoteLink('ftp://arquivos.exemplo.com')).toBe(false)
    expect(isSafeNoteLink('//evil.example/phish')).toBe(false)
    expect(isSafeNoteLink('https://')).toBe(false)
  })
})

describe('markdown roundtrip (parseMarkdown / serializeMarkdown)', () => {
  it('normaliza entrada vazia para documento canônico e serializa como string vazia', () => {
    expect(parseMarkdown('')).toEqual(richTextDocument(''))
    expect(parseMarkdown('   \n\n  ')).toEqual(richTextDocument(''))
    expect(serializeMarkdown(richTextDocument(''))).toBe('')
  })

  it('faz roundtrip de títulos H1 a H6', () => {
    const source = ['# H1', '## H2', '### H3', '#### H4', '##### H5', '###### H6'].join('\n\n')
    const parsed = parseMarkdown(source)

    expect(parsed.content?.map((node) => ({ type: node.type, level: node.attrs?.level }))).toEqual([
      { type: 'heading', level: 1 },
      { type: 'heading', level: 2 },
      { type: 'heading', level: 3 },
      { type: 'heading', level: 4 },
      { type: 'heading', level: 5 },
      { type: 'heading', level: 6 },
    ])
    expect(serializeMarkdown(parsed)).toBe(source)
    expect(parseMarkdown(serializeMarkdown(parsed))).toEqual(parsed)
  })

  it('faz roundtrip de listas aninhadas ordenadas e não ordenadas', () => {
    const source = [
      '- Item raiz',
      '',
      '  3. Subitem numerado',
      '     - Folha interna',
      '  4. Segundo numerado',
      '- Segundo raiz',
    ].join('\n')

    const parsed = parseMarkdown(source)
    const serialized = serializeMarkdown(parsed)

    expect(parsed).toEqual({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Item raiz' }] },
                {
                  type: 'orderedList',
                  attrs: { start: 3 },
                  content: [
                    {
                      type: 'listItem',
                      content: [
                        {
                          type: 'paragraph',
                          content: [{ type: 'text', text: 'Subitem numerado' }],
                        },
                        {
                          type: 'bulletList',
                          content: [
                            {
                              type: 'listItem',
                              content: [
                                {
                                  type: 'paragraph',
                                  content: [{ type: 'text', text: 'Folha interna' }],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      type: 'listItem',
                      content: [
                        {
                          type: 'paragraph',
                          content: [{ type: 'text', text: 'Segundo numerado' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Segundo raiz' }] }],
            },
          ],
        },
      ],
    })
    expect(serialized).toBe(source)
    expect(parseMarkdown(serialized)).toEqual(parsed)

    const compactNested = [
      '- Item raiz',
      '  1. Subitem inicial',
      '     - Folha interna',
      '  2. Segundo item',
    ].join('\n')

    const parsedCompact = parseMarkdown(compactNested)
    expect(serializeMarkdown(parsedCompact)).toBe(compactNested)
    expect(parseMarkdown(serializeMarkdown(parsedCompact))).toEqual(parsedCompact)
  })

  it('faz roundtrip de blocos de código (com linguagem e crases internas), citação e quebras', () => {
    const source = [
      '````md',
      '```ts',
      'const x = 1',
      '```',
      '````',
      '',
      '> Citação externa',
      '>',
      '> > Citação aninhada',
      '',
      'Linha 1\\',
      'Linha 2',
      '',
      '---',
    ].join('\n')

    const parsed = parseMarkdown(source)
    const serialized = serializeMarkdown(parsed)

    expect(serialized).toBe(source)
    expect(parseMarkdown(serialized)).toEqual(parsed)
  })

  it('faz roundtrip de marks inline: bold, italic, strike, code, highlight e link', () => {
    const source =
      'Texto **negrito**, *itálico*, ~~tachado~~, `código`, ==destaque== e [**link** com ==aviso==](https://nexora.app/guia).'

    const parsed = parseMarkdown(source)
    const serialized = serializeMarkdown(parsed)

    expect(serialized).toBe(source)
    expect(parseMarkdown(serialized)).toEqual(parsed)
  })

  it('escapa literais na serialização para impedir falsa interpretação no roundtrip', () => {
    const doc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: '**literal** *it* ~~st~~ ==hl== `cd` [lk](https://a.com) a\\b 2 + 2 = 4',
            },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: '# não é título' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '- não é lista' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '1. não é numerada' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '> não é citação' }] },
      ],
    }

    const serialized = serializeMarkdown(doc)
    expect(parseMarkdown(serialized)).toEqual(doc)
  })

  it('bloqueia HTML cru como texto literal e descarta links inseguros na entrada e na saída', () => {
    const fromHtml = parseMarkdown('<script>alert(1)</script> e <b>negrito</b>')
    expect(fromHtml).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '<script>alert(1)</script> e <b>negrito</b>' }],
        },
      ],
    })
    expect(parseMarkdown(serializeMarkdown(fromHtml))).toEqual(fromHtml)

    const fromBadLinks = parseMarkdown(
      '[Clique](javascript:alert(1)) e [**Dado**](data:text/html,hi) e [Local](file:///etc/passwd)',
    )
    expect(fromBadLinks).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Clique e ' },
            { type: 'text', text: 'Dado', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' e Local' },
          ],
        },
      ],
    })

    const unsafeDoc: RichText = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Perigoso',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    }
    expect(serializeMarkdown(unsafeDoc)).toBe('Perigoso')
  })
})
