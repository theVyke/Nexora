import { Fragment, type ReactNode } from 'react'
import { textAlignmentSchema, type RichText } from '../../core/domain/canvas'
import { isSafeNoteLink } from '../tools/markdown'
import { findNormalizedMatchRange } from './progressiveNotes'
import './richText.css'

export function extractPlainText(node: RichText | undefined): string {
  if (!node) {
    return ''
  }
  const own = node.text ?? ''
  if (!node.content || node.content.length === 0) {
    return own
  }
  return own + node.content.map(extractPlainText).join('\n')
}

export function isRichTextEmpty(doc: RichText | undefined): boolean {
  return extractPlainText(doc).trim().length === 0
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

function renderNode(node: RichText, key: string, highlightQuery?: string): ReactNode {
  if (node.type === 'text') {
    return (
      <Fragment key={key}>
        {renderMarks(node.text ?? '', node.marks, key, highlightQuery)}
      </Fragment>
    )
  }

  const children = node.content?.map((child, idx) =>
    renderNode(child, `${key}-${idx}`, highlightQuery),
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
}: {
  document: RichText
  highlightQuery?: string
}) {
  if (isRichTextEmpty(document)) {
    return null
  }
  return <div className="nexora-rt">{renderNode(document, 'rt', highlightQuery)}</div>
}
