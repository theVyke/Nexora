import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { Extension, type Editor } from '@tiptap/core'
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Download,
  Ellipsis,
  FileCode2,
  FileText,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Strikethrough,
} from 'lucide-react'
import { textAlignmentSchema, type RichText, type TextAlignment, type TitleMark } from '../../core/domain/canvas'
import { filterLinkTargetOptions, type LinkTargetOption } from '../../core/domain/cardLinks'
import type { CardTypography } from '../../core/domain/noteFonts'
import { CardTypographyPanel, type TypographyField } from './CardTypographyPanel'
import { cardTextStyle } from './cardTextStyle'
import type { TextDescriptionState } from '../board/progressiveNotes'
import { isSafeNoteLink, parseMarkdown, serializeMarkdown } from './markdown'
import { NoteHighlightMark, NoteLinkMark } from './noteMarks'
import { findActiveMentionQuery, NoteMentionNode, type ActiveMentionQuery } from './noteMentions'
import { NoteTaskItem, NoteTaskList } from './noteTasks'
import { getTitleMarkStyle } from './titleFormatting'
import './NoteEditor.css'

export interface NoteEditorProps {
  title: string
  content: JSONContent
  onConfirm: (title: string, content: JSONContent, titleAlignment?: TextAlignment, titleMarks?: TitleMark[], typography?: CardTypography) => void
  typography?: CardTypography
  enableTypography?: boolean
  titleAlignment?: TextAlignment
  titleMarks?: TitleMark[]
  enableAlignment?: boolean
  enableTitleMarks?: boolean
  onCancel: () => void
  descriptionState?: TextDescriptionState
  initialFocus?: 'title' | 'body'
  cardStyle?: CSSProperties
  titleStyle?: CSSProperties
  bodyStyle?: CSSProperties
  isTransparent?: boolean
  imageMode?: boolean
  requireTitle?: boolean
  titleLabel?: string
  titlePlaceholder?: string
  contentAriaLabel?: string
  allowEmptyContent?: boolean
  shapeMode?: boolean
  linkTargetOptions?: readonly LinkTargetOption[]
}

const nextAlignment: Record<TextAlignment, TextAlignment> = {
  right: 'left',
  left: 'center',
  center: 'right',
}

const alignmentDisplay = {
  left: { Icon: AlignLeft, label: 'esquerda' },
  center: { Icon: AlignCenter, label: 'centro' },
  right: { Icon: AlignRight, label: 'direita' },
}

const NoteAlignment = Extension.create({
  name: 'noteAlignment',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        textAlign: {
          default: null,
          parseHTML: (element: HTMLElement) => textAlignmentSchema.safeParse(element.style.textAlign).data ?? null,
          renderHTML: (attributes: Record<string, unknown>) => {
            const { data } = textAlignmentSchema.safeParse(attributes.textAlign)
            return data ? { style: `text-align: ${data}` } : {}
          },
        },
      },
    }]
  },
})

function extractTextFromJson(node: JSONContent | undefined): string {
  if (!node) {
    return ''
  }
  const ownText = typeof node.text === 'string' ? node.text : ''
  if (!Array.isArray(node.content) || node.content.length === 0) {
    return ownText
  }
  return ownText + node.content.map((child) => extractTextFromJson(child)).join('')
}

function isContentEmpty(content: JSONContent): boolean {
  return extractTextFromJson(content).trim().length === 0
}

function toRichText(doc: JSONContent): RichText {
  const type = typeof doc.type === 'string' && doc.type.trim().length > 0 ? doc.type : 'doc'
  const result: RichText = { type }
  if (typeof doc.text === 'string') {
    result.text = doc.text
  }
  if (doc.attrs && typeof doc.attrs === 'object') {
    result.attrs = doc.attrs
  }
  if (Array.isArray(doc.marks)) {
    const marks = doc.marks
      .filter((mark): mark is { type: string; attrs?: Record<string, unknown> } => typeof mark.type === 'string')
      .map((mark) =>
        mark.attrs !== undefined ? { type: mark.type, attrs: mark.attrs } : { type: mark.type },
      )
    if (marks.length > 0) {
      result.marks = marks
    }
  }
  if (Array.isArray(doc.content)) {
    result.content = doc.content.map(toRichText)
  }
  return result
}

function toJsonContent(doc: RichText): JSONContent {
  const result: JSONContent = { type: doc.type }
  if (doc.text !== undefined) {
    result.text = doc.text
  }
  if (doc.attrs !== undefined) {
    result.attrs = doc.attrs
  }
  if (doc.marks !== undefined) {
    result.marks = doc.marks.map((mark) =>
      mark.attrs !== undefined ? { type: mark.type, attrs: mark.attrs } : { type: mark.type },
    )
  }
  if (doc.content !== undefined) {
    result.content = doc.content.map(toJsonContent)
  }
  return result
}

function looksLikeMarkdown(source: string): boolean {
  const normalized = source.replace(/\r\n?/g, '\n')
  return (
    /(^|\n)#{1,6}\s+\S/.test(normalized) ||
    /(^|\n)\s*[-*+]\s+\[[ xX]\](\s|$)/.test(normalized) ||
    /(^|\n)\s*[-*+]\s+\S/.test(normalized) ||
    /(^|\n)\s*\d+\.\s+\S/.test(normalized) ||
    /(^|\n)>\s+\S/.test(normalized) ||
    /(^|\n)```/.test(normalized) ||
    /(^|\n)(?:---+|\*\*\*+|___+)\s*(\n|$)/.test(normalized) ||
    /\[[^\]]+\]\([^)\s]+\)/.test(normalized) ||
    /==[^=\n]+==/.test(normalized) ||
    /\*\*[^*\n]+\*\*/.test(normalized) ||
    /~~[^~\n]+~~/.test(normalized) ||
    /`[^`\n]+`/.test(normalized)
  )
}

function buildMarkdownFilename(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${normalized || 'nota'}.md`
}

export function NoteEditor({
  title,
  content,
  onConfirm,
  onCancel,
  descriptionState,
  initialFocus = 'title',
  titleAlignment,
  titleMarks,
  typography,
  enableTypography = false,
  enableAlignment = false,
  enableTitleMarks = false,
  cardStyle,
  titleStyle,
  bodyStyle,
  isTransparent = false,
  imageMode = false,
  requireTitle = false,
  titleLabel,
  titlePlaceholder,
  contentAriaLabel,
  allowEmptyContent = false,
  shapeMode = false,
  linkTargetOptions = [],
}: NoteEditorProps) {
  const isTitleOnly = descriptionState === 'absent'
  const containerRef = useRef<HTMLDivElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const markdownTextareaRef = useRef<HTMLTextAreaElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const initialFocusAppliedRef = useRef(false)
  const finishedRef = useRef(false)
  const isComposingRef = useRef(false)

  const [draftTitle, setDraftTitle] = useState(title)
  const [draftTypography, setDraftTypography] = useState(typography)
  const typographyRef = useRef(draftTypography)
  const [toolbarPanel, setToolbarPanel] = useState<'fonts' | 'more' | null>(null)
  const [fontField, setFontField] = useState<TypographyField | null>(null)
  const moreTrigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (toolbarPanel === 'more') {
      containerRef.current?.querySelector<HTMLButtonElement>('.nexora-note-more button:not(:disabled)')?.focus()
    }
  }, [toolbarPanel])

  useLayoutEffect(() => {
    const bar = containerRef.current?.querySelector<HTMLElement>('.nexora-note-editor-formatbar')
    const menu = bar?.querySelector<HTMLElement>(':scope > .nexora-note-popover')
    if (!shapeMode || !toolbarPanel || !bar || !menu) return

    const position = () => {
      const anchor = bar.getBoundingClientRect()
      const width = menu.getBoundingClientRect().width
      const scale = width / menu.offsetWidth || 1
      menu.dataset.side = anchor.right + width + 8 > window.innerWidth ? 'left' : 'right'
      menu.style.translate = 'none'
      const bounds = menu.getBoundingClientRect()
      const x = Math.max(4 - bounds.left, Math.min(0, window.innerWidth - bounds.right - 4))
      const y = Math.max(4 - bounds.top, Math.min(0, window.innerHeight - bounds.bottom - 4))
      menu.style.translate = `${x / scale}px ${y / scale}px`
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [shapeMode, toolbarPanel])

  const draftTitleRef = useRef(title)
  const [alignmentTarget, setAlignmentTarget] = useState(initialFocus)
  const [draftTitleAlignment, setDraftTitleAlignment] = useState(titleAlignment)
  const [alignmentAnimation, setAlignmentAnimation] = useState(0)
  const titleAlignmentRef = useRef(titleAlignment)
  const [draftTitleMarks, setDraftTitleMarks] = useState(titleMarks)
  const titleMarksRef = useRef(titleMarks)
  const editingTitle = (enableAlignment || enableTitleMarks) && (isTitleOnly || alignmentTarget === 'title')
  const [bodyEmpty, setBodyEmpty] = useState(() => isContentEmpty(content))
  const [titleError, setTitleError] = useState(false)
  const [, setFormatVersion] = useState(0)

  const [linkOpen, setLinkOpen] = useState(false)
  const linkOpenRef = useRef(false)
  const [linkDraft, setLinkDraft] = useState('')
  const [linkHasExisting, setLinkHasExisting] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  const [markdownMode, setMarkdownMode] = useState(false)
  const markdownModeRef = useRef(false)
  const [markdownDraft, setMarkdownDraft] = useState('')
  const markdownDraftRef = useRef('')

  const [mentionQuery, setMentionQuery] = useState<ActiveMentionQuery | null>(null)
  const mentionQueryRef = useRef<ActiveMentionQuery | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const mentionIndexRef = useRef(0)
  const linkTargetOptionsRef = useRef(linkTargetOptions)
  linkTargetOptionsRef.current = linkTargetOptions

  const mentionMatches = mentionQuery
    ? filterLinkTargetOptions(linkTargetOptions, mentionQuery.query).slice(0, 8)
    : []
  const mentionMatchesRef = useRef(mentionMatches)
  mentionMatchesRef.current = mentionMatches

  const updateMentionQueryFromEditor = useCallback((currentEditor: Editor) => {
    if (linkTargetOptionsRef.current.length === 0) {
      if (mentionQueryRef.current !== null) {
        mentionQueryRef.current = null
        setMentionQuery(null)
      }
      return
    }
    const { selection } = currentEditor.state
    if (!selection.empty) {
      if (mentionQueryRef.current !== null) {
        mentionQueryRef.current = null
        setMentionQuery(null)
      }
      return
    }
    const { $from } = selection
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC')
    const found = findActiveMentionQuery(textBefore, selection.from)
    if (!found) {
      if (mentionQueryRef.current !== null) {
        mentionQueryRef.current = null
        setMentionQuery(null)
      }
      return
    }
    const prev = mentionQueryRef.current
    if (!prev || prev.from !== found.from || prev.to !== found.to || prev.query !== found.query) {
      mentionQueryRef.current = found
      setMentionQuery(found)
      if (!prev || prev.query !== found.query) {
        mentionIndexRef.current = 0
        setMentionIndex(0)
      }
    }
  }, [])

  const insertMentionOption = useCallback((option: LinkTargetOption) => {
    const currentEditor = editorRef.current
    const active = mentionQueryRef.current
    if (!currentEditor || !active) return
    currentEditor
      .chain()
      .focus()
      .insertContentAt(
        { from: active.from, to: active.to },
        [
          {
            type: 'mention',
            attrs: {
              targetKind: option.targetKind,
              targetId: option.targetId,
              targetCanvasId: option.targetCanvasId,
              label: option.name,
            },
          },
          { type: 'text', text: ' ' },
        ],
      )
      .run()
    mentionQueryRef.current = null
    setMentionQuery(null)
    mentionIndexRef.current = 0
    setMentionIndex(0)
    setBodyEmpty(false)
    setFormatVersion((v) => v + 1)
  }, [])

  const onConfirmRef = useRef(onConfirm)
  const onCancelRef = useRef(onCancel)
  onConfirmRef.current = onConfirm
  onCancelRef.current = onCancel

  const editor = useEditor({
    extensions: [StarterKit, NoteHighlightMark, NoteLinkMark, NoteAlignment, NoteTaskList, NoteTaskItem, NoteMentionNode],
    content,
    immediatelyRender: true,
    editorProps: {
      attributes: {
        class: 'nexora-note-editor-content',
        'aria-label': contentAriaLabel ?? (imageMode ? 'Detalhes da imagem' : 'Conteúdo da nota'),
        role: 'textbox',
        'aria-multiline': 'true',
      },
      handlePaste: (_view, event) => {
        const clipboardData = event.clipboardData
        if (!clipboardData) {
          return false
        }
        const html = clipboardData.getData('text/html')
        const plain = clipboardData.getData('text/plain')
        if (html.trim().length > 0 || !plain || !looksLikeMarkdown(plain)) {
          return false
        }
        const currentEditor = editorRef.current
        if (!currentEditor) {
          return false
        }
        event.preventDefault()
        const parsed = toJsonContent(parseMarkdown(plain))
        if (currentEditor.getText().trim().length === 0) {
          currentEditor.commands.setContent(parsed, true)
        } else if (Array.isArray(parsed.content) && parsed.content.length > 0) {
          currentEditor.commands.insertContent(parsed.content)
        }
        setBodyEmpty(currentEditor.getText().trim().length === 0)
        setFormatVersion((v) => v + 1)
        return true
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      setBodyEmpty(currentEditor.getText().trim().length === 0)
      updateMentionQueryFromEditor(currentEditor)
      setFormatVersion((v) => v + 1)
    },
    onSelectionUpdate: ({ editor: currentEditor }) => {
      updateMentionQueryFromEditor(currentEditor)
      setFormatVersion((v) => v + 1)
    },
  })

  editorRef.current = editor

  useEffect(() => {
    if (initialFocusAppliedRef.current) {
      return
    }
    if (initialFocus === 'body' && !isTitleOnly) {
      if (!editor) {
        return
      }
      initialFocusAppliedRef.current = true
      editor.commands.focus('end')
      return
    }
    const input = titleInputRef.current
    if (!input) {
      return
    }
    initialFocusAppliedRef.current = true
    input.focus()
    const length = input.value.length
    input.setSelectionRange(length, length)
  }, [editor, initialFocus, isTitleOnly])

  useEffect(() => {
    if (linkOpen) {
      const input = linkInputRef.current
      if (input) {
        input.focus()
        input.select()
      }
    }
  }, [linkOpen])

  useEffect(() => {
    if (markdownMode) {
      const textarea = markdownTextareaRef.current
      if (textarea) {
        textarea.focus()
        const length = textarea.value.length
        textarea.setSelectionRange(length, length)
      }
    }
  }, [markdownMode])

  const closeLinkPanel = useCallback((refocusEditor: boolean) => {
    linkOpenRef.current = false
    setLinkOpen(false)
    setLinkError(null)
    if (refocusEditor) {
      editorRef.current?.commands.focus()
    }
  }, [])

  const closeMarkdownMode = useCallback((refocusEditor: boolean) => {
    markdownModeRef.current = false
    setMarkdownMode(false)
    if (refocusEditor) {
      editorRef.current?.commands.focus()
    }
  }, [])

  const commit = useCallback(() => {
    if (finishedRef.current) {
      return
    }
    const currentTitle = draftTitleRef.current.trim()
    if (requireTitle && currentTitle.length === 0) {
      setTitleError(true)
      titleInputRef.current?.focus()
      return
    }
    finishedRef.current = true
    let currentContent: JSONContent
    let hasBodyText: boolean

    if (isTitleOnly) {
      currentContent = content
      hasBodyText = false
    } else if (markdownModeRef.current) {
      currentContent = toJsonContent(parseMarkdown(markdownDraftRef.current))
      hasBodyText = !isContentEmpty(currentContent)
    } else {
      currentContent = editor ? editor.getJSON() : content
      hasBodyText = editor
        ? editor.getText().trim().length > 0
        : !isContentEmpty(currentContent)
    }

    if (currentTitle.length === 0 && !hasBodyText && !allowEmptyContent) {
      onCancelRef.current()
      return
    }

    if (enableTypography) {
      onConfirmRef.current(currentTitle, currentContent, titleAlignmentRef.current, titleMarksRef.current, typographyRef.current)
    } else if (titleAlignmentRef.current === undefined && titleMarksRef.current === undefined) {
      onConfirmRef.current(currentTitle, currentContent)
    } else {
      onConfirmRef.current(currentTitle, currentContent, titleAlignmentRef.current, titleMarksRef.current)
    }
  }, [allowEmptyContent, content, editor, enableTypography, isTitleOnly, requireTitle])

  const cancel = useCallback(() => {
    if (finishedRef.current) {
      return
    }
    finishedRef.current = true
    onCancelRef.current()
  }, [])

  useEffect(() => {
    const handleOutsideMouseDown = (event: globalThis.MouseEvent) => {
      if (finishedRef.current || isComposingRef.current) {
        return
      }
      const target = event.target
      if (target instanceof Node && containerRef.current && !containerRef.current.contains(target)) {
        commit()
      }
    }

    document.addEventListener('mousedown', handleOutsideMouseDown, true)
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown, true)
    }
  }, [commit])

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true
  }, [])

  const handleCompositionEnd = useCallback(() => {
    isComposingRef.current = false
  }, [])

  const isImeActive = useCallback((event: KeyboardEvent<HTMLElement>): boolean => {
    return isComposingRef.current || event.nativeEvent.isComposing || event.key === 'Process'
  }, [])

  const handleEditorShortcut = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (isImeActive(event)) {
        return
      }

      if (mentionQueryRef.current && !markdownModeRef.current) {
        const matches = mentionMatchesRef.current
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          mentionQueryRef.current = null
          setMentionQuery(null)
          return
        }
        if (matches.length > 0 && event.key === 'ArrowDown') {
          event.preventDefault()
          event.stopPropagation()
          const next = (mentionIndexRef.current + 1) % matches.length
          mentionIndexRef.current = next
          setMentionIndex(next)
          return
        }
        if (matches.length > 0 && event.key === 'ArrowUp') {
          event.preventDefault()
          event.stopPropagation()
          const next = (mentionIndexRef.current - 1 + matches.length) % matches.length
          mentionIndexRef.current = next
          setMentionIndex(next)
          return
        }
        if (matches.length > 0 && event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
          event.preventDefault()
          event.stopPropagation()
          const chosen = matches[mentionIndexRef.current] ?? matches[0]
          if (chosen) insertMentionOption(chosen)
          return
        }
      }

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (fontField) {
          containerRef.current?.querySelector<HTMLButtonElement>(`[data-font-field="${fontField}"]`)?.focus()
          setFontField(null)
          return
        }
        if (toolbarPanel) {
          setToolbarPanel(null)
          if (alignmentTarget === 'title') titleInputRef.current?.focus()
          else if (markdownModeRef.current) markdownTextareaRef.current?.focus()
          else editorRef.current?.commands.focus()
          return
        }
        if (linkOpenRef.current) {
          closeLinkPanel(true)
          return
        }
        cancel()
        return
      }

      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        event.stopPropagation()
        commit()
      }
    },
    [alignmentTarget, cancel, closeLinkPanel, commit, fontField, insertMentionOption, isImeActive, toolbarPanel],
  )

  const handleTitleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (isImeActive(event)) {
        return
      }
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        if (isTitleOnly) {
          commit()
          return
        }
        if (markdownModeRef.current) {
          markdownTextareaRef.current?.focus()
        } else {
          editor?.commands.focus('start')
        }
      }
    },
    [commit, editor, isImeActive, isTitleOnly],
  )

  const stopCanvasPointer = useCallback((event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) => {
    event.stopPropagation()
  }, [])

  const preventFocusLoss = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
  }, [])

  const runFormatCommand = useCallback(
    (action: () => void) => {
      if (!editor || markdownModeRef.current) {
        return
      }
      action()
      setFormatVersion((v) => v + 1)
    },
    [editor],
  )

  const handleToggleLinkPanel = useCallback(() => {
    if (!editor || markdownModeRef.current) {
      return
    }
    if (linkOpenRef.current) {
      closeLinkPanel(true)
      return
    }
    const existingHref = editor.getAttributes('link').href
    const initialHref = typeof existingHref === 'string' ? existingHref : ''
    setLinkDraft(initialHref)
    setLinkHasExisting(editor.isActive('link'))
    setLinkError(null)
    linkOpenRef.current = true
    setLinkOpen(true)
  }, [closeLinkPanel, editor])

  const handleApplyLink = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!editor) {
        return
      }
      const trimmed = linkDraft.trim()
      if (!trimmed || !isSafeNoteLink(trimmed)) {
        setLinkError('Informe um link válido (http, https ou mailto).')
        return
      }
      const isEmptySelection = editor.state.selection.empty
      if (isEmptySelection && !editor.isActive('link')) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'text',
            text: trimmed,
            marks: [{ type: 'link', attrs: { href: trimmed } }],
          })
          .run()
      } else {
        editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run()
      }
      setBodyEmpty(editor.getText().trim().length === 0)
      setFormatVersion((v) => v + 1)
      closeLinkPanel(false)
    },
    [closeLinkPanel, editor, linkDraft],
  )

  const handleRemoveLink = useCallback(() => {
    if (!editor) {
      return
    }
    editor.chain().focus().extendMarkRange('link').unsetLink().run()
    setFormatVersion((v) => v + 1)
    closeLinkPanel(false)
  }, [closeLinkPanel, editor])

  const handleToggleMarkdownMode = useCallback(() => {
    if (markdownModeRef.current) {
      closeMarkdownMode(true)
      return
    }
    closeLinkPanel(false)
    const currentDoc = editor ? editor.getJSON() : content
    const serialized = serializeMarkdown(toRichText(currentDoc))
    markdownDraftRef.current = serialized
    setMarkdownDraft(serialized)
    markdownModeRef.current = true
    setMarkdownMode(true)
  }, [closeLinkPanel, closeMarkdownMode, content, editor])

  const handleApplyMarkdown = useCallback(() => {
    const parsed = toJsonContent(parseMarkdown(markdownDraftRef.current))
    if (editor) {
      editor.commands.setContent(parsed, false)
      setBodyEmpty(editor.getText().trim().length === 0)
      setFormatVersion((v) => v + 1)
    } else {
      setBodyEmpty(isContentEmpty(parsed))
    }
    closeMarkdownMode(true)
  }, [closeMarkdownMode, editor])

  const handleCancelMarkdown = useCallback(() => {
    closeMarkdownMode(true)
  }, [closeMarkdownMode])

  const handleDownloadMarkdown = useCallback(() => {
    const bodyMarkdown = markdownModeRef.current
      ? markdownDraftRef.current
      : serializeMarkdown(toRichText(editor ? editor.getJSON() : content))
    const trimmedTitle = draftTitleRef.current.trim()
    const output =
      bodyMarkdown.trim().length > 0
        ? bodyMarkdown
        : trimmedTitle.length > 0
          ? `# ${trimmedTitle}\n`
          : ''

    const blob = new Blob([output], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    try {
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = buildMarkdownFilename(trimmedTitle)
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    } finally {
      URL.revokeObjectURL(url)
    }
  }, [content, editor])

  const editorCardStyle: CSSProperties | undefined =
    cardStyle?.backgroundColor !== undefined
      ? { backgroundColor: cardStyle.backgroundColor }
      : undefined

  const currentAlignment = (editingTitle
    ? draftTitleAlignment
    : textAlignmentSchema.safeParse(editor?.state.selection.$from.parent.attrs.textAlign).data) ?? 'left'
  const { Icon: AlignmentIcon, label: alignmentLabel } = alignmentDisplay[currentAlignment]

  return (
    <div
      ref={containerRef}
      className={`nexora-note-editor nodrag nowheel nopan${shapeMode ? ' nexora-note-editor-shape' : ''}`}
      data-description-mode={descriptionState ?? 'legacy'}
      data-transparent={isTransparent ? 'true' : 'false'}
      data-inline-shape={shapeMode ? 'true' : 'false'}
      onPointerDown={stopCanvasPointer}
      onMouseDown={stopCanvasPointer}
      onClick={stopCanvasPointer}
      onKeyDownCapture={handleEditorShortcut}
      onKeyDown={(event) => event.stopPropagation()}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
    >
      {(!isTitleOnly || enableAlignment) && <div
        className="nexora-note-editor-formatbar"
        role="toolbar"
        aria-label={editingTitle ? 'Formatação do título' : 'Formatação da nota'}
      >
        {enableTypography && <button type="button" className="nexora-note-editor-formatbtn" aria-label="Tipografia" aria-expanded={toolbarPanel === 'fonts'} onMouseDown={preventFocusLoss} onClick={() => {
          setFontField(null)
          setToolbarPanel(toolbarPanel === 'fonts' ? null : 'fonts')
        }}>Aa</button>}
        {([
          { mark: 'bold', label: 'Negrito', Icon: Bold, toggle: () => editor?.chain().focus().toggleBold().run() },
          { mark: 'italic', label: 'Itálico', Icon: Italic, toggle: () => editor?.chain().focus().toggleItalic().run() },
          { mark: 'strike', label: 'Tachado', Icon: Strikethrough, toggle: () => editor?.chain().focus().toggleStrike().run() },
        ] as const).map(({ mark, label, Icon, toggle }) => (
          <button
            key={mark}
            type="button"
            className="nexora-note-editor-formatbtn"
            aria-label={label}
            title={label}
            aria-pressed={editingTitle ? draftTitleMarks?.includes(mark) ?? false : editor?.isActive(mark) ?? false}
            disabled={!editingTitle && markdownMode}
            onMouseDown={preventFocusLoss}
            onClick={() => {
              if (!editingTitle) {
                runFormatCommand(toggle)
                return
              }
              const marks = titleMarksRef.current ?? []
              const next = marks.includes(mark) ? marks.filter((item) => item !== mark) : [...marks, mark]
              titleMarksRef.current = next.length ? next : undefined
              setDraftTitleMarks(titleMarksRef.current)
              titleInputRef.current?.focus()
            }}
          >
            <Icon size={15} strokeWidth={1.5} aria-hidden="true" />
          </button>
        ))}
        {enableAlignment && (
          <button
            type="button"
            className="nexora-note-editor-formatbtn"
            aria-label="Alinhamento"
            aria-description={`Alinhamento atual: ${alignmentLabel}`}
            title={`Alinhamento atual: ${alignmentLabel}. Clique para alternar.`}
            disabled={!editingTitle && (markdownMode || !editor)}
            onMouseDown={preventFocusLoss}
            onClick={() => {
              if (editingTitle) {
                const current = titleAlignmentRef.current
                const value = current ? nextAlignment[current] : 'right'
                titleAlignmentRef.current = value
                setDraftTitleAlignment(value)
                setAlignmentAnimation((version) => version + 1)
                titleInputRef.current?.focus()
                return
              }
              const changed = editor?.chain().focus().command(({ tr }) => {
                const { from, to, $from } = tr.selection
                const { data: current } = textAlignmentSchema.safeParse($from.parent.attrs.textAlign)
                const value = current ? nextAlignment[current] : 'right'
                tr.doc.nodesBetween(from, to, (node, position) => {
                  if (node.type.name === 'paragraph' || node.type.name === 'heading') {
                    tr.setNodeMarkup(position, undefined, { ...node.attrs, textAlign: value })
                  }
                })
                return tr.docChanged
              }).run()
              if (changed) setAlignmentAnimation((version) => version + 1)
            }}
          >
            <span
              key={alignmentAnimation}
              className="nexora-note-editor-alignment-icon"
              data-flash={alignmentAnimation > 0 ? 'true' : undefined}
            >
              <AlignmentIcon size={15} strokeWidth={1.5} aria-hidden="true" />
            </span>
          </button>
        )}
        {enableTypography && <button ref={moreTrigger} type="button" className="nexora-note-editor-formatbtn" aria-label="Mais" aria-expanded={toolbarPanel === 'more'} disabled={isTitleOnly} onMouseDown={preventFocusLoss} onClick={() => {
          setFontField(null)
          setToolbarPanel(toolbarPanel === 'more' ? null : 'more')
        }}><Ellipsis size={16} aria-hidden="true" /></button>}
        {toolbarPanel === 'fonts' && (
          <CardTypographyPanel
            value={draftTypography}
            field={fontField}
            onFieldChange={setFontField}
            bodyLabel={imageMode ? 'Legenda' : undefined}
            onChange={(next) => {
              typographyRef.current = next
              setDraftTypography(next)
            }}
          />
        )}
        {!isTitleOnly && (enableTypography ? toolbarPanel === 'more' : !editingTitle) && (
          <div className={enableTypography ? 'nexora-note-popover nexora-note-more' : 'nexora-note-inline-tools'}
            onClick={(event) => {
              if (!enableTypography) return
              if (event.currentTarget.contains(document.activeElement)) moreTrigger.current?.focus()
              setToolbarPanel(null)
            }}>
        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Link"
          title="Link"
          aria-pressed={linkOpen || (editor?.isActive('link') ?? false)}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={handleToggleLinkPanel}
        >
          <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Destaque"
          title="Destaque (Ctrl+Shift+H)"
          aria-pressed={editor?.isActive('highlight') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleHighlight().run())}
        >
          <Highlighter size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Código"
          title="Código"
          aria-pressed={editor?.isActive('code') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleCode().run())}
        >
          <Code size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        {enableTypography && <span className="nexora-note-editor-formatsep" aria-hidden="true" />}
        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label={imageMode ? 'Título' : 'Subtítulo'}
          title={imageMode ? 'Título' : 'Subtítulo'}
          aria-pressed={editor?.isActive('heading', { level: 2 }) ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() =>
            runFormatCommand(() => editor?.chain().focus().toggleHeading({ level: 2 }).run())
          }
        >
          <Heading2 size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {imageMode && <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Subtítulo"
          title="Subtítulo"
          aria-pressed={editor?.isActive('heading', { level: 3 }) ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleHeading({ level: 3 }).run())}
        >
          <Heading3 size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>}

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Lista com marcadores"
          title="Lista com marcadores"
          aria-pressed={editor?.isActive('bulletList') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleBulletList().run())}
        >
          <List size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Lista numerada"
          title="Lista numerada"
          aria-pressed={editor?.isActive('orderedList') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleOrderedList().run())}
        >
          <ListOrdered size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Lista de tarefas"
          title="Lista de tarefas"
          aria-pressed={editor?.isActive('taskList') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleTaskList().run())}
        >
          <ListTodo size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Citação"
          title="Citação"
          aria-pressed={editor?.isActive('blockquote') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleBlockquote().run())}
        >
          <Quote size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Bloco de código"
          title="Bloco de código"
          aria-pressed={editor?.isActive('codeBlock') ?? false}
          disabled={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={() => runFormatCommand(() => editor?.chain().focus().toggleCodeBlock().run())}
        >
          <FileCode2 size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <span className="nexora-note-editor-formatsep" aria-hidden="true" />

        <button
          type="button"
          className="nexora-note-editor-formatbtn nexora-note-editor-formatbtn-text"
          aria-label="Markdown"
          title="Alternar modo Markdown"
          aria-pressed={markdownMode}
          onMouseDown={preventFocusLoss}
          onClick={handleToggleMarkdownMode}
        >
          <FileText size={14} strokeWidth={1.5} aria-hidden="true" />
          <span>MD</span>
        </button>

        <button
          type="button"
          className="nexora-note-editor-formatbtn"
          aria-label="Exportar Markdown"
          title="Baixar nota em .md"
          onMouseDown={preventFocusLoss}
          onClick={handleDownloadMarkdown}
        >
          <Download size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
        </div>)}
      </div>}

      <div
        className="nexora-note-editor-card"
        style={editorCardStyle}
        onPointerDown={() => {
          if (toolbarPanel) {
            setFontField(null)
            setToolbarPanel(null)
          }
        }}
      >
        <input
          ref={titleInputRef}
          type="text"
          className="nexora-note-editor-title"
          autoComplete="off"
          data-1p-ignore
          data-bwignore="true"
          data-lpignore="true"
          data-form-type="other"
          style={{ ...titleStyle, ...getTitleMarkStyle(draftTitleMarks), textAlign: draftTitleAlignment, ...(enableTypography ? cardTextStyle(draftTypography, 'title') : undefined) }}
          onFocus={() => setAlignmentTarget('title')}
          aria-label={titleLabel ?? (imageMode ? 'Título da imagem' : 'Título da nota')}
          aria-invalid={titleError || undefined}
          placeholder={
            isTitleOnly
              ? ''
              : titlePlaceholder ?? (imageMode ? 'Título da imagem' : 'Título da nota')
          }
          value={draftTitle}
          onChange={(event) => {
            const nextValue = event.target.value
            draftTitleRef.current = nextValue
            setDraftTitle(nextValue)
            if (titleError && nextValue.trim()) setTitleError(false)
          }}
          onKeyDown={handleTitleKeyDown}
        />
        {titleError && <p className="nexora-note-editor-error" role="alert">Informe um título para a imagem.</p>}

        {!isTitleOnly && (
          <>
            <div className="nexora-note-editor-divider" role="separator" />

            {linkOpen ? (
              <form className="nexora-note-editor-linkbar" autoComplete="off" onSubmit={handleApplyLink} noValidate>
                <div className="nexora-note-editor-linkrow">
                  <input
                    ref={linkInputRef}
                    type="url"
                    className="nexora-note-editor-linkinput"
                    aria-label="URL do link"
                    placeholder="https://exemplo.com"
                    autoComplete="off"
                    data-1p-ignore
                    data-bwignore="true"
                    data-lpignore="true"
                    data-form-type="other"
                    value={linkDraft}
                    onChange={(event) => {
                      setLinkDraft(event.target.value)
                      if (linkError) {
                        setLinkError(null)
                      }
                    }}
                  />
                  <button
                    type="submit"
                    className="nexora-note-editor-actionbtn nexora-note-editor-actionbtn-primary"
                  >
                    Aplicar
                  </button>
                  {linkHasExisting ? (
                    <button
                      type="button"
                      className="nexora-note-editor-actionbtn"
                      onClick={handleRemoveLink}
                    >
                      Remover
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="nexora-note-editor-actionbtn"
                    onClick={() => closeLinkPanel(true)}
                  >
                    Cancelar
                  </button>
                </div>
                {linkError ? (
                  <p className="nexora-note-editor-error" role="alert">
                    {linkError}
                  </p>
                ) : null}
              </form>
            ) : null}

            {markdownMode ? (
              <div className="nexora-note-editor-markdown-wrap">
                <textarea
                  ref={markdownTextareaRef}
                  className="nexora-note-editor-markdown"
                  aria-label="Markdown"
                  autoComplete="off"
                  data-1p-ignore
                  data-bwignore="true"
                  data-lpignore="true"
                  data-form-type="other"
                  onFocus={() => setAlignmentTarget('body')}
                  placeholder="Escreva ou cole Markdown…"
                  rows={6}
                  value={markdownDraft}
                  onChange={(event) => {
                    const nextValue = event.target.value
                    markdownDraftRef.current = nextValue
                    setMarkdownDraft(nextValue)
                  }}
                />
                <div className="nexora-note-editor-markdown-actions">
                  <button
                    type="button"
                    className="nexora-note-editor-actionbtn nexora-note-editor-actionbtn-primary"
                    onClick={handleApplyMarkdown}
                  >
                    Aplicar Markdown
                  </button>
                  <button
                    type="button"
                    className="nexora-note-editor-actionbtn"
                    onClick={handleCancelMarkdown}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="nexora-note-editor-body-wrap" style={{ ...bodyStyle, ...(enableTypography ? cardTextStyle(draftTypography, 'body') : undefined) }}>
                {bodyEmpty ? (
                  <span className="nexora-note-editor-placeholder" aria-hidden="true">
                    Escreva uma nota…
                  </span>
                ) : null}
                <EditorContent editor={editor} onFocus={() => setAlignmentTarget('body')} />
                {mentionQuery ? (
                  <div
                    className="nexora-note-mention-menu"
                    role="listbox"
                    aria-label="Sugestões de menção"
                    data-testid="mention-suggestions"
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    {mentionMatches.length === 0 ? (
                      <div className="nexora-note-mention-empty">Nenhum destino encontrado</div>
                    ) : (
                      mentionMatches.map((option, idx) => (
                        <button
                          key={`${option.targetKind}:${option.targetId}`}
                          type="button"
                          role="option"
                          aria-selected={idx === mentionIndex}
                          className={`nexora-note-mention-option${idx === mentionIndex ? ' is-active' : ''}`}
                          data-target-kind={option.targetKind}
                          data-testid={`mention-option-${option.targetId}`}
                          onMouseEnter={() => {
                            mentionIndexRef.current = idx
                            setMentionIndex(idx)
                          }}
                          onClick={() => insertMentionOption(option)}
                        >
                          <span className="nexora-note-mention-option-name">{option.name}</span>
                          <span className="nexora-note-mention-option-path">
                            {option.targetKind === 'group' ? 'Grupo' : 'Cartão'} · {option.path}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
