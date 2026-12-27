import { Mark, markInputRule, mergeAttributes } from '@tiptap/core'
import { isSafeNoteLink } from './markdown'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    highlight: {
      setHighlight: () => ReturnType
      toggleHighlight: () => ReturnType
      unsetHighlight: () => ReturnType
    }
    link: {
      setLink: (attributes: { href: string }) => ReturnType
      unsetLink: () => ReturnType
    }
  }
}

const HIGHLIGHT_INPUT_REGEX = /(?:^|\s)(==([^=\s][^=]*?[^=\s]|[^=\s])==)$/

export const NoteHighlightMark = Mark.create({
  name: 'highlight',

  parseHTML() {
    return [{ tag: 'mark' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes, { class: 'nexora-note-highlight' }), 0]
  },

  addCommands() {
    return {
      setHighlight:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleHighlight:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetHighlight:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-h': () => this.editor.commands.toggleHighlight(),
    }
  },

  addInputRules() {
    return [
      markInputRule({
        find: HIGHLIGHT_INPUT_REGEX,
        type: this.type,
      }),
    ]
  },
})

export const NoteLinkMark = Mark.create({
  name: 'link',
  inclusive: false,

  addAttributes() {
    return {
      href: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('href')?.trim() ?? ''
          return raw && isSafeNoteLink(raw) ? raw : null
        },
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'a[href]',
        getAttrs: (dom) => {
          if (!(dom instanceof HTMLElement)) {
            return false
          }
          const href = dom.getAttribute('href')?.trim() ?? ''
          if (!href || !isSafeNoteLink(href)) {
            return false
          }
          return { href }
        },
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    const rawHref = typeof HTMLAttributes.href === 'string' ? HTMLAttributes.href.trim() : ''
    if (!rawHref || !isSafeNoteLink(rawHref)) {
      return ['span', { class: 'nexora-note-link-invalid' }, 0]
    }
    return [
      'a',
      mergeAttributes(HTMLAttributes, {
        href: rawHref,
        target: '_blank',
        rel: 'noopener noreferrer',
        class: 'nexora-note-link',
      }),
      0,
    ]
  },

  addCommands() {
    return {
      setLink:
        (attributes) =>
        ({ commands }) => {
          const href = attributes.href.trim()
          if (!href || !isSafeNoteLink(href)) {
            return false
          }
          return commands.setMark(this.name, { href })
        },
      unsetLink:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },
})
