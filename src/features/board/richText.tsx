import { Fragment, type ReactNode } from 'react'
import { textAlignmentSchema, type LinkTargetKind, type RichText } from '../../core/domain/canvas'
import { isSafeNoteLink } from '../tools/markdown'
import { findNormalizedMatchRange } from './progressiveNotes'
import './richText.css'

export interface ResolvedMentionTarget {
  targetKind: LinkTargetKind
  targetId: string
  targetCanvasId: string
  displayName: string
  path?: string | undefined
  available: boolean
}

export function extractPlainText(node: RichText | undefined): string {
  if (!node) {
    return ''
  }
  if (node.type === 'mention') {
    return typeof node.attrs?.label === 'string' ? node.attrs.label : ''
  }
  const own = node.text ?? ''
  if (!node.content || node.content.length === 0) {
    return own
  }
  return own + node.content.map(extractPlainText).join('\n')
}

export function isRichTextEmpty(doc: RichText | undefined): boolean {
  const hasMention = (node: RichText | undefined): boolean => {
    if (!node) return false
    if (node.type === 'mention') return true
    return Array.isArray(node.content) && node.content.some(hasMention)
  }
  return extractPlainText(doc).trim().length === 0 && !hasMention(doc)
}

/**
 * Alterna o estado `checked` do enésimo `taskItem` (em ordem de varredura DFS) de um `RichText`,
 * preservando intactos todos os demais nós e listas antigas.
 */
export function toggleTaskItemAtIndex(
  document: RichText,
  targetIndex: number,
  nextChecked: boolean,
): RichText {
  let currentIndex = 0
  let changed = false

  const visit = (node: RichText): RichText => {
    if (node.type === 'taskItem') {
      const idx = currentIndex
      currentIndex += 1
      const updatedChildren = Array.isArray(node.content) ? node.content.map(visit) : undefined
      if (idx === targetIndex) {
        changed = true
        return {
          ...node,
          attrs: {
            ...(node.attrs ?? {}),
            checked: nextChecked,
          },
          ...(updatedChildren !== undefined ? { content: updatedChildren } : {}),
        }
      }
      return updatedChildren !== undefined ? { ...node, content: updatedChildren } : node
    }
    if (!Array.isArray(node.content)) {
      return node
    }
    const nextContent = node.content.map(visit)
    return changed ? { ...node, content: nextContent } : node
  }

  const next = visit(document)
  return changed ? next : document
}

function renderHighlightedText(
  text: string,
  highlightQuery: string | undefined,
  keyPrefix: string,
): ReactNode {
  if (!highlightQuery || !highlightQuery.trim() || !text) {
    return text
  }
  const parts: ReactNode[] = []
  let rest = text
  let hitIndex = 0

  while (rest.length > 0) {
    const range = findNormalizedMatchRange(rest, highlightQuery)
    if (!range || range.end <= range.start) {
      parts.push(rest)
      break
    }
    if (range.start > 0) {
      parts.push(rest.slice(0, range.start))
    }
    parts.push(
      <mark key={`${keyPrefix}-hit-${hitIndex}`} className="nexora-rt-search-hit">
        {rest.slice(range.start, range.end)}
      </mark>,
    )
    hitIndex += 1
    rest = rest.slice(range.end)
  }

  return hitIndex > 0 ? parts : text
}

function renderMarks(
  text: string,
  marks: RichText['marks'],
  keyPrefix: string,
  highlightQuery?: string,
): ReactNode {
  const base = renderHighlightedText(text, highlightQuery, keyPrefix)
  if (!marks || marks.length === 0) {
    return base
  }

  return marks.reduce<ReactNode>((acc, mark, index) => {
    const key = `${keyPrefix}-m${index}`
    switch (mark.type) {
      case 'bold':
        return <strong key={key}>{acc}</strong>
      case 'italic':
        return <em key={key}>{acc}</em>
      case 'strike':
        return <s key={key}>{acc}</s>
      case 'code':
        return (
          <code key={key} className="nexora-rt-code">
            {acc}
          </code>
        )
      case 'highlight':
        return (
          <mark key={key} className="nexora-rt-highlight">
            {acc}
          </mark>
        )
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href.trim() : ''
        if (!href || !isSafeNoteLink(href)) {
          return <Fragment key={key}>{acc}</Fragment>
        }
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="nexora-rt-link"
            onClick={(event) => event.stopPropagation()}
          >
            {acc}
          </a>
        )
      }
      default:
        return <Fragment key={key}>{acc}</Fragment>
    }
  }, base)
}

interface RenderContext {
  highlightQuery?: string | undefined
  onToggleTask?: ((taskIndex: number, nextChecked: boolean) => void) | undefined
  resolveMention?: ((targetKind: LinkTargetKind, targetId: string, targetCanvasId: string, fallbackLabel?: string) => ResolvedMentionTarget) | undefined
  onOpenMention?: ((targetCanvasId: string, targetId: string, targetKind: LinkTargetKind) => void) | undefined
  taskCounter: { value: number }
}

function renderNode(node: RichText, key: string, ctx: RenderContext): ReactNode {
  if (node.type === 'text') {
    return (
      <Fragment key={key}>
        {renderMarks(node.text ?? '', node.marks, key, ctx.highlightQuery)}
      </Fragment>
    )
  }

  if (node.type === 'mention') {
    const targetKind: LinkTargetKind = node.attrs?.targetKind === 'group' ? 'group' : 'node'
    const targetId = typeof node.attrs?.targetId === 'string' ? node.attrs.targetId : ''
    const targetCanvasId =
      typeof node.attrs?.targetCanvasId === 'string' ? node.attrs.targetCanvasId : ''
    const fallbackLabel = typeof node.attrs?.label === 'string' ? node.attrs.label.trim() : ''
    const resolved =
      targetId && ctx.resolveMention
        ? ctx.resolveMention(targetKind, targetId, targetCanvasId, fallbackLabel || undefined)
        : {
            targetKind,
            targetId,
            targetCanvasId,
            displayName: fallbackLabel || 'Destino indisponível',
            available: Boolean(targetId && !ctx.resolveMention),
          }

    const canOpen = resolved.available && Boolean(ctx.onOpenMention)
    const labelText = `[[${resolved.displayName}]]`

    return (
      <button
        key={key}
        type="button"
        className="nexora-rt-mention nodrag nopan"
        disabled={!resolved.available || !ctx.onOpenMention}
        data-unavailable={!resolved.available ? 'true' : 'false'}
        data-target-kind={resolved.targetKind}
        data-target-id={resolved.targetId}
        data-testid={`mention-chip-${resolved.targetId || key}`}
        aria-label={
          resolved.available
            ? `Abrir menção ${resolved.displayName}${resolved.path ? ` em ${resolved.path}` : ''}`
            : `${resolved.displayName} (indisponível)`
        }
        title={
          resolved.available
            ? `${resolved.displayName}${resolved.path ? ` · ${resolved.path}` : ''}`
            : 'Destino indisponível'
        }
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation()
          }
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (!canOpen) return
          ctx.onOpenMention?.(resolved.targetCanvasId, resolved.targetId, resolved.targetKind)
        }}
      >
        {labelText}
      </button>
    )
  }

  if (node.type === 'taskItem') {
    const taskIndex = ctx.taskCounter.value
    ctx.taskCounter.value += 1
    const checked = node.attrs?.checked === true
    const itemText = extractPlainText(node).replace(/\s+/g, ' ').trim()
    const ariaLabel = itemText
      ? `${checked ? 'Desmarcar' : 'Marcar'} tarefa: ${itemText}`
      : checked
        ? 'Desmarcar tarefa'
        : 'Marcar tarefa'
    const children = node.content?.map((child, idx) =>
      renderNode(child, `${key}-${idx}`, ctx),
    )

    return (
      <li
        key={key}
        className="nexora-rt-task-item"
        data-type="taskItem"
        data-checked={checked ? 'true' : 'false'}
        data-testid={`task-item-${taskIndex}`}
      >
        <label
          className="nexora-rt-task-checkbox-wrap nodrag nopan"
          onMouseDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <input
            type="checkbox"
            className="nexora-rt-task-checkbox nodrag nopan"
            checked={checked}
            disabled={!ctx.onToggleTask}
            aria-label={ariaLabel}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === ' ' || event.key === 'Enter') {
                event.stopPropagation()
              }
              if (event.key === 'Enter' && ctx.onToggleTask) {
                event.preventDefault()
                ctx.onToggleTask(taskIndex, !checked)
              }
            }}
            onChange={(event) => {
              event.stopPropagation()
              ctx.onToggleTask?.(taskIndex, event.target.checked)
            }}
          />
        </label>
        <div className="nexora-rt-task-content">{children}</div>
      </li>
    )
  }

  const children = node.content?.map((child, idx) =>
    renderNode(child, `${key}-${idx}`, ctx),
  )
  const textAlign = textAlignmentSchema.safeParse(node.attrs?.textAlign).data

  switch (node.type) {
    case 'doc':
      return <>{children}</>
    case 'paragraph':
      return (
        <p key={key} className="nexora-rt-p" style={{ textAlign }}>
          {children && children.length > 0 ? children : <br />}
        </p>
      )
    case 'heading': {
      const level = typeof node.attrs?.level === 'number' ? node.attrs.level : 2
      if (level === 1) {
        return (
          <h3 key={key} className="nexora-rt-h1" style={{ textAlign }}>
            {children}
          </h3>
        )
      }
      if (level === 2) {
        return (
          <h4 key={key} className="nexora-rt-h2" style={{ textAlign }}>
            {children}
          </h4>
        )
      }
      return (
        <h5 key={key} className="nexora-rt-h3" style={{ textAlign }}>
          {children}
        </h5>
      )
    }
    case 'bulletList':
      return (
        <ul key={key} className="nexora-rt-ul">
          {children}
        </ul>
      )
    case 'taskList':
      return (
        <ul key={key} className="nexora-rt-task-list" data-type="taskList">
          {children}
        </ul>
      )
    case 'orderedList':
      return (
        <ol
          key={key}
          className="nexora-rt-ol"
          start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}
        >
          {children}
        </ol>
      )
    case 'listItem':
      return <li key={key}>{children}</li>
    case 'blockquote':
      return (
        <blockquote key={key} className="nexora-rt-quote">
          {children}
        </blockquote>
      )
    case 'codeBlock': {
      const language = typeof node.attrs?.language === 'string' ? node.attrs.language : undefined
      return (
        <pre key={key} className="nexora-rt-pre" data-language={language}>
          <code>{children}</code>
        </pre>
      )
    }
    case 'horizontalRule':
      return <hr key={key} className="nexora-rt-hr" />
    case 'hardBreak':
      return <br key={key} />
    default:
      return <Fragment key={key}>{children}</Fragment>
  }
}

export function RichTextView({
  document,
  highlightQuery,
  onToggleTask,
  resolveMention,
  onOpenMention,
}: {
  document: RichText
  highlightQuery?: string
  onToggleTask?: (taskIndex: number, nextChecked: boolean) => void
  resolveMention?: (
    targetKind: LinkTargetKind,
    targetId: string,
    targetCanvasId: string,
    fallbackLabel?: string,
  ) => ResolvedMentionTarget
  onOpenMention?: (targetCanvasId: string, targetId: string, targetKind: LinkTargetKind) => void
}) {
  if (isRichTextEmpty(document)) {
    return null
  }
  const ctx: RenderContext = {
    highlightQuery,
    onToggleTask,
    resolveMention,
    onOpenMention,
    taskCounter: { value: 0 },
  }
  return <div className="nexora-rt">{renderNode(document, 'rt', ctx)}</div>
}
