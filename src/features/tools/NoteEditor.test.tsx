import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { JSONContent } from '@tiptap/react'
import { NoteEditor } from './NoteEditor'

function emptyDoc(): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph' }],
  }
}

function docWithText(text: string): JSONContent {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  }
}

afterEach(() => {
  cleanup()
})

describe('NoteEditor', () => {
  it('aplica fontes separadas e confirma as escolhas com a nota', () => {
    const onConfirm = vi.fn()
    render(<NoteEditor title="Farol" content={docWithText('Mar')} enableAlignment enableTypography onConfirm={onConfirm} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Tipografia' }))
    fireEvent.click(screen.getByRole('button', { name: 'Título Inter' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cloister Black' }))
    fireEvent.click(screen.getByRole('button', { name: 'Corpo Inter' }))
    fireEvent.click(screen.getByRole('button', { name: 'Source Serif 4' }))
    const title = screen.getByRole('textbox', { name: 'Título da nota' })
    expect(title).toHaveStyle({ fontFamily: '"Cloister Black", Georgia, serif' })
    fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true })
    expect(onConfirm).toHaveBeenCalledWith('Farol', expect.any(Object), undefined, undefined, {
      titleFontId: 'cloister-black', bodyFontId: 'source-serif-4',
    })
  })
  it('permite criar somente o título sem oferecer descrição durante a criação', () => {
    const onConfirm = vi.fn()
    render(
      <NoteEditor
        title=""
        content={emptyDoc()}
        descriptionState="absent"
        enableAlignment
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Adicionar descrição' })).not.toBeInTheDocument()
    expect(screen.getByRole('toolbar')).toBeInTheDocument()
    const title = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.change(title, { target: { value: 'Título isolado' } })
    fireEvent.keyDown(title, { key: 'Enter' })
    expect(onConfirm).toHaveBeenCalledWith('Título isolado', emptyDoc())
  })

  it('aplica negrito ao título da imagem somente pelo comando Negrito', () => {
    const onConfirm = vi.fn()
    render(
      <NoteEditor
        title="Foto"
        content={emptyDoc()}
        imageMode
        enableTitleMarks
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    )

    const title = screen.getByRole('textbox', { name: 'Título da imagem' })
    const bold = screen.getByRole('button', { name: 'Negrito' })
    expect(bold).toHaveAttribute('aria-pressed', 'false')
    fireEvent.focus(title)
    fireEvent.click(bold)
    expect(bold).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true })
    expect(onConfirm).toHaveBeenCalledWith('Foto', expect.any(Object), undefined, ['bold'])
  })

  it('foca o título ao montar e exibe o placeholder do corpo vazio', () => {
    render(
      <NoteEditor
        title=""
        content={emptyDoc()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    expect(document.activeElement).toBe(titleInput)
    expect(screen.getByText('Escreva uma nota…')).toBeInTheDocument()
  })

  it('chama onCancel ao confirmar ou clicar fora em nota vazia', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    const { rerender } = render(
      <div>
        <button type="button">Fora</button>
        <NoteEditor
          title="   "
          content={emptyDoc()}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>,
    )

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.keyDown(titleInput, { key: 'Enter', ctrlKey: true })

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()

    const onConfirmOutside = vi.fn()
    const onCancelOutside = vi.fn()
    rerender(
      <div>
        <button type="button">Fora</button>
        <NoteEditor
          key="outside"
          title=""
          content={emptyDoc()}
          onConfirm={onConfirmOutside}
          onCancel={onCancelOutside}
        />
      </div>,
    )

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Fora' }))
    expect(onCancelOutside).toHaveBeenCalledTimes(1)
    expect(onConfirmOutside).not.toHaveBeenCalled()
  })

  it('confirma título e conteúdo JSON com Ctrl+Enter e clique fora', () => {
    const onConfirm = vi.fn<(title: string, content: JSONContent) => void>()
    const onCancel = vi.fn()

    render(
      <div>
        <button type="button">Canvas</button>
        <NoteEditor
          title=""
          content={docWithText('Três clarões antes da maré alta.')}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>,
    )

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.change(titleInput, { target: { value: 'Sinal na neblina' } })
    fireEvent.keyDown(titleInput, { key: 'Enter', ctrlKey: true })

    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    const call = onConfirm.mock.calls[0]
    expect(call?.[0]).toBe('Sinal na neblina')
    expect(call?.[1].type).toBe('doc')

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Canvas' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('cancela edição com Esc mesmo quando há conteúdo', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <NoteEditor
        title="Sinal na neblina"
        content={docWithText('Três clarões antes da maré alta.')}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.keyDown(titleInput, { key: 'Escape' })

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('mantém o editor aberto ao acionar formatação e não propaga atalhos ao quadro', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const canvasKeyDown = vi.fn()

    render(
      <div onKeyDown={canvasKeyDown}>
        <NoteEditor
          title="Sinal na neblina"
          content={docWithText('Texto de teste')}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      </div>,
    )

    const boldBtn = screen.getByRole('button', { name: 'Negrito' })
    fireEvent.mouseDown(boldBtn)
    fireEvent.click(boldBtn)

    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.keyDown(titleInput, { key: '/' })
    fireEvent.keyDown(titleInput, { key: ' ' })

    expect(canvasKeyDown).not.toHaveBeenCalled()
  })

  it('ignora atalhos de confirmação e cancelamento durante composição IME', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <NoteEditor
        title="Sinal"
        content={emptyDoc()}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const titleInput = screen.getByRole('textbox', { name: 'Título da nota' })
    fireEvent.compositionStart(titleInput)
    fireEvent.keyDown(titleInput, { key: 'Escape' })
    fireEvent.keyDown(titleInput, { key: 'Enter', ctrlKey: true })

    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()

    fireEvent.compositionEnd(titleInput)
    fireEvent.keyDown(titleInput, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
