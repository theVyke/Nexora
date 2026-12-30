import MarkdownIt, {
  type Delimiter,
  type MarkdownIt as MarkdownItInstance,
  type StateInline,
  type Token,
} from 'markdown-it'
import { richTextDocument, type RichText } from '../../core/domain/canvas'

type RichTextMark = NonNullable<RichText['marks']>[number]

const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const FORBIDDEN_LINK_PREFIXES = ['javascript:', 'vbscript:', 'data:', 'file:', 'blob:', 'about:']
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/
const CONTROL_CHAR_PATTERN = /[\0-\x1f\x7f]/
const MARK_ORDER = ['link', 'highlight', 'strike', 'bold', 'italic', 'code'] as const
type SupportedMarkType = (typeof MARK_ORDER)[number]
const MARK_PRIORITY = new Map<string, number>(MARK_ORDER.map((type, index) => [type, index]))

const MARK_CHAR_CODE = 0x3d // '='

function tokenizeHighlight(state: StateInline, silent: boolean): boolean {
  const start = state.pos
  const marker = state.src.charCodeAt(start)

  if (silent || marker !== MARK_CHAR_CODE) {
    return false
  }

  const scanned = state.scanDelims(start, true)
  let length = scanned.length

  if (length < 2) {
    return false
  }

  if (length % 2 === 1) {
    const token = state.push('text', '', 0)
    token.content = '='
    length -= 1
  }

  for (let i = 0; i < length; i += 2) {
    const token = state.push('text', '', 0)
    token.content = '=='

    if (!scanned.can_open && !scanned.can_close) {
      continue
    }

    state.delimiters.push({
      marker,
      length: 0,
      token: state.tokens.length - 1,
      end: -1,
      open: scanned.can_open,
      close: scanned.can_close,
    })
  }

  state.pos += scanned.length
  return true
}

function applyHighlightDelimiters(state: StateInline, delimiters: Delimiter[]): void {
  const loneMarkers: number[] = []

  for (let i = 0; i < delimiters.length; i += 1) {
    const startDelim = delimiters[i]
    if (startDelim.marker !== MARK_CHAR_CODE || startDelim.end === -1) {
      continue
    }

    const endDelim = delimiters[startDelim.end]
    const startToken = state.tokens[startDelim.token]
    startToken.type = 'mark_open'
    startToken.tag = 'mark'
    startToken.nesting = 1
    startToken.markup = '=='
    startToken.content = ''

    const endToken = state.tokens[endDelim.token]
    endToken.type = 'mark_close'
    endToken.tag = 'mark'
    endToken.nesting = -1
    endToken.markup = '=='
    endToken.content = ''

    const prevToken = state.tokens[endDelim.token - 1]
    if (prevToken?.type === 'text' && prevToken.content === '=') {
      loneMarkers.push(endDelim.token - 1)
    }
  }

  while (loneMarkers.length > 0) {
    const index = loneMarkers.pop()!
    let target = index + 1
    while (target < state.tokens.length && state.tokens[target].type === 'mark_close') {
      target += 1
    }
    target -= 1

    if (index !== target) {
      const swap = state.tokens[target]
      state.tokens[target] = state.tokens[index]
      state.tokens[index] = swap
    }
  }
}

function postProcessHighlight(state: StateInline): void {
  applyHighlightDelimiters(state, state.delimiters)

  for (let i = 0; i < state.tokens_meta.length; i += 1) {
    const meta = state.tokens_meta[i]
    if (meta?.delimiters) {
      applyHighlightDelimiters(state, meta.delimiters)
    }
  }
}

function createMarkdownParser(): MarkdownItInstance {
  const md = new MarkdownIt('default', {
    html: false,
    linkify: false,
    breaks: false,
    typographer: false,
  })

  md.disable('table')
  md.validateLink = () => true
  md.inline.ruler.before('emphasis', 'mark', tokenizeHighlight)
  md.inline.ruler2.before('emphasis', 'mark', postProcessHighlight)

  return md
}

const markdownParser = createMarkdownParser()

export function isSafeNoteLink(href: string): boolean {
  if (typeof href !== 'string') {
    return false
  }

  const trimmed = href.trim()
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) {
    return false
  }

  const normalized = trimmed.replace(/[\s\0-\x1f\x7f]+/g, '').toLowerCase()
  if (FORBIDDEN_LINK_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false
  }

  if (normalized.startsWith('//')) {
    return false
  }

  const schemeMatch = SCHEME_PATTERN.exec(normalized)
  if (schemeMatch) {
    const protocol = schemeMatch[0]
    if (!ALLOWED_LINK_PROTOCOLS.has(protocol)) {
      return false
    }

    if (protocol === 'http:' || protocol === 'https:') {
      try {
        const parsed = new URL(trimmed)
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0
      } catch {
        return false
      }
    }

    return trimmed.slice(protocol.length).trim().length > 0
  }

  return true
}

function clampHeadingLevel(level: unknown): number {
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return 1
  }
  return Math.min(6, Math.max(1, Math.trunc(level)))
}

function cloneMark(mark: RichTextMark): RichTextMark {
  if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
    return { type: 'link', attrs: { href: mark.attrs.href } }
  }
  return { type: mark.type }
}

function canonicalizeMarks(marks: RichTextMark[]): RichTextMark[] {
  const byType = new Map<string, RichTextMark>()
  for (const mark of marks) {
    if (!MARK_PRIORITY.has(mark.type)) {
      continue
    }
    if (mark.type === 'link') {
      const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href.trim() : ''
      if (!isSafeNoteLink(href)) {
        continue
      }
      byType.set('link', { type: 'link', attrs: { href } })
      continue
    }
    byType.set(mark.type, { type: mark.type })
  }

  return Array.from(byType.values()).sort(
    (left, right) => (MARK_PRIORITY.get(left.type) ?? 99) - (MARK_PRIORITY.get(right.type) ?? 99),
  )
}

function areMarksEqual(left: RichTextMark[] | undefined, right: RichTextMark[] | undefined): boolean {
  const a = left ?? []
  const b = right ?? []
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].type !== b[i].type) {
      return false
    }
    if (a[i].attrs?.href !== b[i].attrs?.href) {
      return false
    }
  }
  return true
}

function appendTextNode(target: RichText[], text: string, activeMarks: RichTextMark[], extra?: RichTextMark): void {
  if (text.length === 0) {
    return
  }

  const combined = extra ? [...activeMarks, extra] : activeMarks
  const marks = canonicalizeMarks(combined)
  const previous = target[target.length - 1]

  if (previous && previous.type === 'text' && areMarksEqual(previous.marks, marks)) {
    previous.text = `${previous.text ?? ''}${text}`
    return
  }

  target.push({
    type: 'text',
    text,
    ...(marks.length > 0 ? { marks } : {}),
  })
}

function removeLastMark(stack: RichTextMark[], type: SupportedMarkType): void {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i].type === type) {
      stack.splice(i, 1)
      return
    }
  }
}

function extractInlineAltText(tokens: Token[]): string {
  let result = ''
  for (const token of tokens) {
    if (token.type === 'text' || token.type === 'code_inline') {
      result += token.content
    } else if (token.type === 'softbreak' || token.type === 'hardbreak') {
      result += ' '
    } else if (token.children && token.children.length > 0) {
      result += extractInlineAltText(token.children)
    }
  }
  return result
}

function parseInlineTokens(tokens: Token[]): RichText[] {
  const nodes: RichText[] = []
  const activeMarks: RichTextMark[] = []
  const linkAppliedStack: boolean[] = []

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
        appendTextNode(nodes, token.content, activeMarks)
        break
      case 'code_inline':
        appendTextNode(nodes, token.content, activeMarks, { type: 'code' })
        break
      case 'softbreak':
        appendTextNode(nodes, ' ', activeMarks)
        break
      case 'hardbreak':
        nodes.push({ type: 'hardBreak' })
        break
      case 'strong_open':
        activeMarks.push({ type: 'bold' })
        break
      case 'strong_close':
        removeLastMark(activeMarks, 'bold')
        break
      case 'em_open':
        activeMarks.push({ type: 'italic' })
        break
      case 'em_close':
        removeLastMark(activeMarks, 'italic')
        break
      case 's_open':
        activeMarks.push({ type: 'strike' })
        break
      case 's_close':
        removeLastMark(activeMarks, 'strike')
        break
      case 'mark_open':
        activeMarks.push({ type: 'highlight' })
        break
      case 'mark_close':
        removeLastMark(activeMarks, 'highlight')
        break
      case 'link_open': {
        const rawHref = token.attrGet('href')
        const href = typeof rawHref === 'string' ? rawHref.trim() : ''
        if (isSafeNoteLink(href)) {
          activeMarks.push({ type: 'link', attrs: { href } })
          linkAppliedStack.push(true)
        } else {
          linkAppliedStack.push(false)
        }
        break
      }
      case 'link_close': {
        const applied = linkAppliedStack.pop()
        if (applied) {
          removeLastMark(activeMarks, 'link')
        }
        break
      }
      case 'image': {
        const alt = token.children ? extractInlineAltText(token.children) : token.content
        appendTextNode(nodes, alt, activeMarks)
        break
      }
      case 'html_inline':
        appendTextNode(nodes, token.content, activeMarks)
        break
      default:
        break
    }
  }

  return nodes
}

function extractTaskPrefixFromListItem(
  item: RichText,
): { checked: boolean; item: RichText } | null {
  if (item.type !== 'listItem' || !Array.isArray(item.content) || item.content.length === 0) {
    return null
  }
  const first = item.content[0]
  if (!first || first.type !== 'paragraph' || !Array.isArray(first.content) || first.content.length === 0) {
    return null
  }
  const firstInline = first.content[0]
  if (!firstInline || firstInline.type !== 'text' || (firstInline.marks && firstInline.marks.length > 0)) {
    return null
  }
  const text = firstInline.text ?? ''
  const match = /^\[([ xX])\](?:\s+(.*)|$)/.exec(text)
  if (!match) {
    return null
  }
  const checked = match[1].toLowerCase() === 'x'
  const remainder = match[2] ?? ''
  const nextInlineContent = [...first.content]
  if (remainder.length > 0) {
    nextInlineContent[0] = { ...firstInline, text: remainder }
  } else {
    nextInlineContent.shift()
  }
  const nextFirst: RichText =
    nextInlineContent.length > 0
      ? { ...first, content: nextInlineContent }
      : { type: 'paragraph' }
  return {
    checked,
    item: {
      type: 'taskItem',
      attrs: { checked },
      content: [nextFirst, ...item.content.slice(1)],
    },
  }
}

function convertTaskBulletLists(nodes: RichText[]): RichText[] {
  const result: RichText[] = []
  for (const node of nodes) {
    if (node.type === 'bulletList' && Array.isArray(node.content) && node.content.length > 0) {
      const processedItems = node.content.map((child) => {
        const task = extractTaskPrefixFromListItem(child)
        if (task) {
          return {
            kind: 'task' as const,
            node: {
              ...task.item,
              content: task.item.content ? convertTaskBulletLists(task.item.content) : [{ type: 'paragraph' }],
            },
          }
        }
        return {
          kind: 'bullet' as const,
          node: {
            ...child,
            ...(child.content ? { content: convertTaskBulletLists(child.content) } : {}),
          },
        }
      })

      const hasAnyTask = processedItems.some((entry) => entry.kind === 'task')
      if (!hasAnyTask) {
        result.push({
          ...node,
          content: processedItems.map((entry) => entry.node),
        })
        continue
      }

      // Agrupa itens contíguos do mesmo tipo (taskList vs bulletList) sem perder listas antigas.
      let currentKind: 'task' | 'bullet' | null = null
      let currentGroup: RichText[] = []
      const flush = () => {
        if (!currentKind || currentGroup.length === 0) return
        result.push({
          type: currentKind === 'task' ? 'taskList' : 'bulletList',
          content: currentGroup,
        })
        currentGroup = []
      }
      for (const entry of processedItems) {
        if (currentKind !== entry.kind) {
          flush()
          currentKind = entry.kind
        }
        currentGroup.push(entry.node)
      }
      flush()
      continue
    }

    if (Array.isArray(node.content)) {
      result.push({
        ...node,
        content: convertTaskBulletLists(node.content),
      })
    } else {
      result.push(node)
    }
  }
  return result
}

export function parseMarkdown(source: string): RichText {
  if (!source || source.trim().length === 0) {
    return richTextDocument('')
  }

  const tokens = markdownParser.parse(source, {})
  const root: RichText = { type: 'doc', content: [] }
  const stack: RichText[] = [root]

  const current = (): RichText => stack[stack.length - 1]
  const pushToCurrent = (node: RichText): void => {
    const parent = current()
    if (!parent.content) {
      parent.content = []
    }
    parent.content.push(node)
  }

  for (const token of tokens) {
    switch (token.type) {
      case 'paragraph_open': {
        const node: RichText = { type: 'paragraph', content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'paragraph_close': {
        const closed = stack.pop()
        if (closed && closed.content && closed.content.length === 0) {
          delete closed.content
        }
        break
      }
      case 'heading_open': {
        const level = clampHeadingLevel(Number.parseInt(token.tag.slice(1), 10))
        const node: RichText = { type: 'heading', attrs: { level }, content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'heading_close': {
        const closed = stack.pop()
        if (closed && closed.content && closed.content.length === 0) {
          delete closed.content
        }
        break
      }
      case 'bullet_list_open': {
        const node: RichText = { type: 'bulletList', content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'bullet_list_close':
        stack.pop()
        break
      case 'ordered_list_open': {
        const rawStart = token.attrGet('start')
        const start =
          typeof rawStart === 'number'
            ? rawStart
            : typeof rawStart === 'string'
              ? Number.parseInt(rawStart, 10)
              : 1
        const node: RichText =
          Number.isInteger(start) && start !== 1
            ? { type: 'orderedList', attrs: { start }, content: [] }
            : { type: 'orderedList', content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'ordered_list_close':
        stack.pop()
        break
      case 'list_item_open': {
        const node: RichText = { type: 'listItem', content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'list_item_close': {
        const closed = stack.pop()
        if (closed && (!closed.content || closed.content.length === 0)) {
          closed.content = [{ type: 'paragraph' }]
        }
        break
      }
      case 'blockquote_open': {
        const node: RichText = { type: 'blockquote', content: [] }
        pushToCurrent(node)
        stack.push(node)
        break
      }
      case 'blockquote_close': {
        const closed = stack.pop()
        if (closed && (!closed.content || closed.content.length === 0)) {
          closed.content = [{ type: 'paragraph' }]
        }
        break
      }
      case 'fence':
      case 'code_block': {
        const language = token.type === 'fence' ? (token.info.trim().split(/\s+/)[0] ?? '') : ''
        const code = token.content.replace(/\r?\n$/, '')
        const node: RichText = {
          type: 'codeBlock',
          ...(language ? { attrs: { language } } : {}),
          ...(code.length > 0 ? { content: [{ type: 'text', text: code }] } : {}),
        }
        pushToCurrent(node)
        break
      }
      case 'hr':
        pushToCurrent({ type: 'horizontalRule' })
        break
      case 'inline': {
        const inlineNodes = parseInlineTokens(token.children ?? [])
        for (const inlineNode of inlineNodes) {
          pushToCurrent(inlineNode)
        }
        break
      }
      case 'html_block': {
        const literal = token.content.replace(/\r?\n$/, '')
        if (literal.length > 0) {
          pushToCurrent({
            type: 'paragraph',
            content: [{ type: 'text', text: literal }],
          })
        }
        break
      }
      default:
        break
    }
  }

  if (!root.content || root.content.length === 0) {
    return richTextDocument('')
  }

  root.content = convertTaskBulletLists(root.content)
  return root
}

function escapeInlineText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/([*_~`[\]<>])/g, '\\$1')
    .replace(/={2,}/g, (match) => match.replace(/=/g, '\\='))
}

function escapeBlockLineStart(line: string): string {
  return line
    .replace(/^(\s*)(#{1,6})(?=\s|$)/, '$1\\$2')
    .replace(/^(\s*)([-+])(?=\s|$)/, '$1\\$2')
    .replace(/^(\s*)(-{3,})(?=\s*$)/, '$1\\$2')
    .replace(/^(\s*)(\d+)([.)])(?=\s|$)/, '$1$2\\$3')
}

function formatInlineCode(text: string): string {
  const matches = text.match(/`+/g)
  const maxRun = matches ? Math.max(...matches.map((item) => item.length)) : 0
  const fence = '`'.repeat(maxRun + 1)
  const needsPadding =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim().length > 0)

  return needsPadding ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`
}

function formatLinkDestination(href: string): string {
  if (/[\s()]/.test(href) && !/[<>]/.test(href)) {
    return `<${href}>`
  }
  return href.replace(/([()\\])/g, '\\$1')
}

function wrapEmphasis(content: string, marker: string): string {
  if (content.trim().length === 0) {
    return content
  }
  const leading = content.match(/^\s*/)?.[0] ?? ''
  const trailing = content.match(/\s*$/)?.[0] ?? ''
  const core = content.slice(leading.length, content.length - trailing.length)
  return `${leading}${marker}${core}${marker}${trailing}`
}

interface NormalizedInlinePiece {
  kind: 'text' | 'hardBreak'
  text: string
  marks: RichTextMark[]
}

function normalizeInlinePieces(nodes: RichText[] | undefined): NormalizedInlinePiece[] {
  if (!nodes || nodes.length === 0) {
    return []
  }

  const pieces: NormalizedInlinePiece[] = []
  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      pieces.push({ kind: 'hardBreak', text: '', marks: [] })
      continue
    }
    if (node.type === 'mention') {
      const label = typeof node.attrs?.label === 'string' ? node.attrs.label.trim() : ''
      const value = label ? `[[${label}]]` : ''
      if (value.length === 0) {
        continue
      }
      const previous = pieces[pieces.length - 1]
      if (previous && previous.kind === 'text' && areMarksEqual(previous.marks, [])) {
        previous.text += value
      } else {
        pieces.push({ kind: 'text', text: value, marks: [] })
      }
      continue
    }
    if (node.type === 'text') {
      const value = node.text ?? ''
      if (value.length === 0) {
        continue
      }
      const marks = canonicalizeMarks((node.marks ?? []).map(cloneMark))
      const previous = pieces[pieces.length - 1]
      if (previous && previous.kind === 'text' && areMarksEqual(previous.marks, marks)) {
        previous.text += value
      } else {
        pieces.push({ kind: 'text', text: value, marks })
      }
    }
  }

  return pieces
}

function getMarkKey(piece: NormalizedInlinePiece, markType: SupportedMarkType): string | null {
  if (piece.kind !== 'text') {
    return null
  }
  const found = piece.marks.find((mark) => mark.type === markType)
  if (!found) {
    return null
  }
  if (markType === 'link') {
    return typeof found.attrs?.href === 'string' ? found.attrs.href : null
  }
  return markType
}

function serializeInlineRange(pieces: NormalizedInlinePiece[], markIndex: number, isLineStart: boolean): string {
  if (pieces.length === 0) {
    return ''
  }

  if (markIndex >= MARK_ORDER.length) {
    let result = ''
    let atLineStart = isLineStart
    for (const piece of pieces) {
      if (piece.kind === 'hardBreak') {
        result += '\\\n'
        atLineStart = true
      } else {
        const escaped = escapeInlineText(piece.text)
        result += atLineStart ? escapeBlockLineStart(escaped) : escaped
        atLineStart = false
      }
    }
    return result
  }

  const markType = MARK_ORDER[markIndex]
  let output = ''
  let atLineStart = isLineStart
  let index = 0

  while (index < pieces.length) {
    const key = getMarkKey(pieces[index], markType)
    let end = index + 1
    while (end < pieces.length && getMarkKey(pieces[end], markType) === key) {
      end += 1
    }

    const slice = pieces.slice(index, end)
    if (key === null) {
      output += serializeInlineRange(slice, markIndex + 1, atLineStart)
    } else if (markType === 'code') {
      const raw = slice.map((piece) => piece.text).join('')
      output += formatInlineCode(raw)
    } else {
      const inner = serializeInlineRange(slice, markIndex + 1, false)
      switch (markType) {
        case 'link':
          output += `[${inner}](${formatLinkDestination(key)})`
          break
        case 'highlight':
          output += wrapEmphasis(inner, '==')
          break
        case 'strike':
          output += wrapEmphasis(inner, '~~')
          break
        case 'bold':
          output += wrapEmphasis(inner, '**')
          break
        case 'italic':
          output += wrapEmphasis(inner, '*')
          break
      }
    }

    atLineStart = slice[slice.length - 1]?.kind === 'hardBreak'
    index = end
  }

  return output
}

function serializeInlineNodes(nodes: RichText[] | undefined, escapeStart: boolean): string {
  const pieces = normalizeInlinePieces(nodes)
  return serializeInlineRange(pieces, 0, escapeStart)
}

function extractRawCodeText(nodes: RichText[] | undefined): string {
  if (!nodes || nodes.length === 0) {
    return ''
  }
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        return node.text ?? ''
      }
      if (node.type === 'hardBreak') {
        return '\n'
      }
      return extractRawCodeText(node.content)
    })
    .join('')
}

function serializeCodeBlock(node: RichText): string {
  const rawCode = extractRawCodeText(node.content)
  const language =
    typeof node.attrs?.language === 'string'
      ? node.attrs.language.trim().replace(/\s+/g, '')
      : ''
  const backtickMatches = rawCode.match(/`+/g)
  const maxBackticks = backtickMatches ? Math.max(...backtickMatches.map((item) => item.length)) : 0
  const fence = '`'.repeat(Math.max(3, maxBackticks + 1))

  if (rawCode.length === 0) {
    return `${fence}${language}\n${fence}`
  }
  return `${fence}${language}\n${rawCode}\n${fence}`
}

function serializeBlockquote(node: RichText): string {
  const inner = serializeBlockList(node.content ?? [])
  if (inner.length === 0) {
    return '>'
  }
  return inner
    .split('\n')
    .map((line) => (line.length > 0 ? `> ${line}` : '>'))
    .join('\n')
}

function isListNode(node: RichText): boolean {
  return node.type === 'bulletList' || node.type === 'orderedList' || node.type === 'taskList'
}

function getOrderedListStart(node: RichText): number {
  const rawStart = node.attrs?.start
  return typeof rawStart === 'number' && Number.isInteger(rawStart) && rawStart >= 0
    ? rawStart
    : 1
}

function needsBlankLineBeforeListItemChild(current: RichText): boolean {
  if (!isListNode(current)) {
    return true
  }
  return current.type === 'orderedList' && getOrderedListStart(current) !== 1
}

function serializeListItem(node: RichText, marker: string): string {
  const children = node.content ?? []
  const indent = ' '.repeat(marker.length)

  if (children.length === 0) {
    return marker.trimEnd()
  }

  const renderedBlocks: Array<{ node: RichText; text: string }> = children.map((child) => ({
    node: child,
    text: serializeBlock(child),
  }))

  let combined = ''
  for (let i = 0; i < renderedBlocks.length; i += 1) {
    const current = renderedBlocks[i]
    if (i === 0) {
      combined = current.text
      continue
    }
    const separator = needsBlankLineBeforeListItemChild(current.node) ? '\n\n' : '\n'
    combined += `${separator}${current.text}`
  }

  const lines = combined.split('\n')
  return lines
    .map((line, lineIndex) => {
      if (lineIndex === 0) {
        return line.length > 0 ? `${marker}${line}` : marker.trimEnd()
      }
      return line.length > 0 ? `${indent}${line}` : ''
    })
    .join('\n')
}

function serializeList(node: RichText, ordered: boolean): string {
  const items = (node.content ?? []).filter((child) => child.type === 'listItem')
  if (items.length === 0) {
    return ''
  }

  const start = ordered ? getOrderedListStart(node) : 1

  return items
    .map((item, index) => {
      const marker = ordered ? `${start + index}. ` : '- '
      return serializeListItem(item, marker)
    })
    .join('\n')
}

function serializeTaskList(node: RichText): string {
  const items = (node.content ?? []).filter((child) => child.type === 'taskItem')
  if (items.length === 0) {
    return ''
  }

  return items
    .map((item) => {
      const checked = item.attrs?.checked === true
      const marker = checked ? '- [x] ' : '- [ ] '
      return serializeListItem(item, marker)
    })
    .join('\n')
}

function serializeBlock(node: RichText): string {
  switch (node.type) {
    case 'paragraph':
      return serializeInlineNodes(node.content, true)
    case 'heading': {
      const level = clampHeadingLevel(node.attrs?.level)
      const text = serializeInlineNodes(node.content, false)
      return text.length > 0 ? `${'#'.repeat(level)} ${text}` : '#'.repeat(level)
    }
    case 'bulletList':
      return serializeList(node, false)
    case 'orderedList':
      return serializeList(node, true)
    case 'taskList':
      return serializeTaskList(node)
    case 'taskItem': {
      const checked = node.attrs?.checked === true
      return serializeListItem(node, checked ? '- [x] ' : '- [ ] ')
    }
    case 'listItem':
      return serializeListItem(node, '- ')
    case 'blockquote':
      return serializeBlockquote(node)
    case 'codeBlock':
      return serializeCodeBlock(node)
    case 'horizontalRule':
      return '---'
    case 'doc':
      return serializeBlockList(node.content ?? [])
    default:
      if (node.content && node.content.length > 0) {
        return serializeBlockList(node.content)
      }
      return node.text ? escapeInlineText(node.text) : ''
  }
}

function serializeBlockList(blocks: RichText[]): string {
  if (blocks.length === 0) {
    return ''
  }
  if (
    blocks.length === 1 &&
    blocks[0].type === 'paragraph' &&
    (!blocks[0].content || blocks[0].content.length === 0)
  ) {
    return ''
  }
  return blocks.map(serializeBlock).join('\n\n')
}

export function serializeMarkdown(doc: RichText): string {
  if (!doc) {
    return ''
  }
  if (doc.type === 'doc') {
    return serializeBlockList(doc.content ?? [])
  }
  return serializeBlock(doc)
}
