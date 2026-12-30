import { mergeAttributes, Node } from '@tiptap/core'
import type { LinkTargetKind } from '../../core/domain/canvas'

export interface MentionNodeAttrs {
  targetKind: LinkTargetKind
  targetId: string
  targetCanvasId: string
  label: string
}

export const NoteMentionNode = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      targetKind: {
        default: 'node',
        parseHTML: (element) => (element.getAttribute('data-target-kind') === 'group' ? 'group' : 'node'),
        renderHTML: (attributes) => ({
          'data-target-kind': attributes.targetKind === 'group' ? 'group' : 'node',
        }),
      },
      targetId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-target-id') ?? '',
        renderHTML: (attributes) => ({
          'data-target-id': typeof attributes.targetId === 'string' ? attributes.targetId : '',
        }),
      },
      targetCanvasId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-target-canvas-id') ?? '',
        renderHTML: (attributes) => ({
          'data-target-canvas-id':
            typeof attributes.targetCanvasId === 'string' ? attributes.targetCanvasId : '',
        }),
      },
      label: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-label') ?? element.textContent?.replace(/^\[\[|\]\]$/g, '') ?? '',
        renderHTML: (attributes) => ({
          'data-label': typeof attributes.label === 'string' ? attributes.label : '',
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-type="mention"]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = typeof node.attrs.label === 'string' && node.attrs.label.trim().length > 0
      ? node.attrs.label.trim()
      : 'Destino'
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'mention',
        class: 'nexora-note-mention',
      }),
      `[[${label}]]`,
    ]
  },

  renderText({ node }) {
    const label = typeof node.attrs.label === 'string' ? node.attrs.label.trim() : ''
    return label ? `[[${label}]]` : ''
  },
})

export interface ActiveMentionQuery {
  from: number
  to: number
  query: string
}

/**
 * Detecta `[[texto` imediatamente antes do cursor no parágrafo atual.
 * Retorna `null` se não houver gatilho de menção aberto.
 */
export function findActiveMentionQuery(
  textBeforeCursor: string,
  cursorPos: number,
): ActiveMentionQuery | null {
  const openIndex = textBeforeCursor.lastIndexOf('[[')
  if (openIndex < 0) return null
  const afterOpen = textBeforeCursor.slice(openIndex + 2)
  if (afterOpen.includes(']]') || afterOpen.includes('\n')) return null
  const from = cursorPos - (textBeforeCursor.length - openIndex)
  return {
    from,
    to: cursorPos,
    query: afterOpen,
  }
}
