import { mergeAttributes, Node, wrappingInputRule } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    taskList: {
      toggleTaskList: () => ReturnType
    }
  }
}

const TASK_ITEM_INPUT_REGEX = /^\s*(\[([ xX])\])\s$/

export const NoteTaskList = Node.create({
  name: 'taskList',
  group: 'block list',
  content: 'taskItem+',

  parseHTML() {
    return [{ tag: 'ul[data-type="taskList"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'ul',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'taskList',
        class: 'nexora-rt-task-list',
      }),
      0,
    ]
  },

  addCommands() {
    return {
      toggleTaskList:
        () =>
        ({ commands }) => {
          return commands.toggleList(this.name, 'taskItem')
        },
    }
  },
})

export const NoteTaskItem = Node.create({
  name: 'taskItem',
  content: 'paragraph block*',
  defining: true,

  addAttributes() {
    return {
      checked: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-checked') === 'true',
        renderHTML: (attributes) => ({
          'data-checked': attributes.checked ? 'true' : 'false',
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'li[data-type="taskItem"]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'li',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'taskItem',
        'data-checked': node.attrs.checked ? 'true' : 'false',
        class: 'nexora-rt-task-item',
      }),
      0,
    ]
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('li')
      dom.setAttribute('data-type', 'taskItem')
      dom.setAttribute('data-checked', node.attrs.checked ? 'true' : 'false')
      dom.className = 'nexora-rt-task-item'

      const label = document.createElement('label')
      label.className = 'nexora-rt-task-checkbox-wrap'
      label.contentEditable = 'false'

      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.className = 'nexora-rt-task-checkbox'
      checkbox.checked = Boolean(node.attrs.checked)
      checkbox.setAttribute('aria-label', 'Marcar tarefa')

      checkbox.addEventListener('change', () => {
        if (typeof getPos !== 'function') return
        const pos = getPos()
        if (typeof pos !== 'number') return
        const nextChecked = checkbox.checked
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          checked: nextChecked,
        })
        editor.view.dispatch(tr)
      })

      label.appendChild(checkbox)

      const contentDOM = document.createElement('div')
      contentDOM.className = 'nexora-rt-task-content'

      dom.appendChild(label)
      dom.appendChild(contentDOM)

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false
          node = updatedNode
          const checked = Boolean(updatedNode.attrs.checked)
          dom.setAttribute('data-checked', checked ? 'true' : 'false')
          if (checkbox.checked !== checked) {
            checkbox.checked = checked
          }
          return true
        },
        stopEvent(event) {
          return event.target === checkbox || event.target === label
        },
        ignoreMutation(mutation) {
          return !contentDOM.contains(mutation.target)
        },
      }
    }
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name),
    }
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: TASK_ITEM_INPUT_REGEX,
        type: this.type,
        getAttributes: (match) => ({
          checked: match[2]?.toLowerCase() === 'x',
        }),
      }),
    ]
  },
})
