import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { richTextDocument } from '../../src/core/domain/canvas'
import type { DeletableNodeRecord } from '../../src/features/board/cardActions'
import { ConfirmDeleteCardDialog } from '../../src/features/board/overlays/ConfirmDeleteCardDialog'

const textNode: DeletableNodeRecord = {
  id: 'nota-1',
  canvasId: 'c1',
  type: 'text',
  position: { x: 0, y: 0 },
  width: 240,
  height: 140,
  zIndex: 0,
  schemaVersion: 1,
  createdAt: 0,
  updatedAt: 0,
  data: {
    title: 'Mercado das Lanternas',
    content: richTextDocument('Corpo'),
    presentation: 'note',
  },
}

const referenceNode: DeletableNodeRecord = {
  id: 'ref-1',
  canvasId: 'c1',
  type: 'reference',
  position: { x: 0, y: 0 },
  width: 240,
  height: 140,
  zIndex: 0,
  schemaVersion: 1,
  createdAt: 0,
  updatedAt: 0,
  data: {
    title: 'Mapa do arquipélago',
    targetCanvasId: 'c2',
  },
}

describe('ConfirmDeleteCardDialog', () => {
  it('renderiza diálogo Excluir cartão para notas e repassa checkbox Não perguntar novamente', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <ConfirmDeleteCardDialog
        node={textNode}
        incidentEdgeCount={2}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Excluir cartão' })).toBeInTheDocument()
    expect(screen.getByText(/Mercado das Lanternas/)).toBeInTheDocument()
    expect(screen.getByText(/2 conexões ligadas a ele/)).toBeInTheDocument()

    const checkbox = screen.getByRole('checkbox', { name: /Não perguntar novamente/i })
    expect(checkbox).not.toBeChecked()

    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Excluir cartão' }))
    expect(onConfirm).toHaveBeenCalledWith(true)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('mantém nome acessível e botões legados para cartão de referência', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <ConfirmDeleteCardDialog
        node={referenceNode}
        incidentEdgeCount={1}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Remover vínculo' })).toBeInTheDocument()
    expect(screen.getByText(/O canvas de destino continuará intacto/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Remover vínculo' }))
    expect(onConfirm).toHaveBeenCalledWith(false)
  })

  it('cancela sem confirmar ao pressionar Escape ou clicar em Cancelar', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(
      <ConfirmDeleteCardDialog
        node={textNode}
        incidentEdgeCount={0}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
