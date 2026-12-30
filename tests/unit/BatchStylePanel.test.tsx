// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  richTextDocument,
  type EdgeRecord,
  type ImageNodeRecord,
  type SubcanvasCard,
  type TextNodeRecord,
} from '@/core/domain/canvas'
import {
  EdgeBatchStylePanel,
  NodeBatchStylePanel,
} from '@/features/board/overlays/BatchStylePanel'

afterEach(cleanup)

function makeTextNode(id: string, data: Partial<TextNodeRecord['data']> = {}): TextNodeRecord {
  return {
    id,
    canvasId: 'c1',
    position: { x: 0, y: 0 },
    width: 240,
    height: 160,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    type: 'text',
    data: {
      title: `Nota ${id}`,
      content: richTextDocument('Corpo'),
      presentation: 'note',
      ...data,
    },
  }
}

function makeImageNode(id: string): ImageNodeRecord {
  return {
    id,
    canvasId: 'c1',
    position: { x: 0, y: 0 },
    width: 320,
    height: 180,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    type: 'image',
    data: {
      title: `Imagem ${id}`,
      description: 'Desc',
    },
  }
}

function makeSubcanvasCard(id: string): SubcanvasCard {
  return {
    id,
    canvasId: 'c1',
    position: { x: 0, y: 0 },
    width: 240,
    height: 120,
    zIndex: 1,
    schemaVersion: 1,
    createdAt: 100,
    updatedAt: 100,
    type: 'subcanvas',
    data: {
      title: `Sub ${id}`,
      targetCanvasId: `target-${id}`,
    },
  }
}

function makeEdge(id: string): EdgeRecord {
  return {
    id,
    canvasId: 'c1',
    source: 'n1',
    target: 'n2',
    label: `Seta ${id}`,
    path: 'bezier',
    direction: 'forward',
    color: '#878783',
    strokeWidth: 1.5,
    createdAt: 100,
    updatedAt: 100,
  }
}

describe('NodeBatchStylePanel — tipografia, estilo e alinhamento', () => {
  it('exibe controles completos para notas e sinaliza estados mistos', () => {
    const onApply = vi.fn()
    const n1 = makeTextNode('n1', {
      titleAlignment: 'left',
      titleMarks: ['italic'],
      typography: {
        titleFontId: 'inter',
        bodyFontId: 'inter',
        titleFontSize: 20,
        bodyFontSize: 14,
      },
    })
    const n2 = makeTextNode('n2', {
      titleAlignment: 'right',
      titleMarks: ['bold'],
      typography: {
        titleFontId: 'caveat',
        bodyFontId: 'ibm-plex-mono',
        titleFontSize: 32,
        bodyFontSize: 16,
      },
    })

    render(
      <NodeBatchStylePanel
        nodeType="text"
        targets={[n1, n2]}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getAllByText('Misto').length).toBeGreaterThanOrEqual(4)
    expect(screen.getByRole('button', { name: 'Negrito' }).getAttribute('aria-pressed')).toBe('mixed')
    expect(screen.getByRole('button', { name: 'Itálico' }).getAttribute('aria-pressed')).toBe('mixed')
    expect(screen.getByRole('button', { name: 'Riscado' }).getAttribute('aria-pressed')).toBe('false')

    // Alterar fonte do título
    fireEvent.change(screen.getByLabelText('Fonte do título'), {
      target: { value: 'source-serif-4' },
    })
    expect(onApply).toHaveBeenCalledWith({ typography: { titleFontId: 'source-serif-4' } })

    // Clicar em Negrito misto ativa bold em lote preservando outras marcas
    fireEvent.click(screen.getByRole('button', { name: 'Negrito' }))
    expect(onApply).toHaveBeenCalledWith({ titleMarkToggle: { mark: 'bold', enabled: true } })

    // Alinhamento
    fireEvent.click(screen.getByRole('button', { name: 'Centralizar título' }))
    expect(onApply).toHaveBeenCalledWith({ titleAlignment: 'center' })
  })

  it('valida tamanho manual de fonte entre 10 e 100 px', () => {
    const onApply = vi.fn()
    render(
      <NodeBatchStylePanel
        nodeType="text"
        targets={[makeTextNode('n1'), makeTextNode('n2')]}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    )

    const input = screen.getByLabelText('Tamanho do título personalizado (px)')
    fireEvent.change(input, { target: { value: '120' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('10 e 100')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-describedby')).toBe(alert.id)
    expect(onApply).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '72' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onApply).toHaveBeenCalledWith({ typography: { titleFontSize: 72 } })
  })

  it('oculta alinhamento em imagens e oculta corpo/estilo/alinhamento em subcanvases', () => {
    const { rerender } = render(
      <NodeBatchStylePanel
        nodeType="image"
        targets={[makeImageNode('i1'), makeImageNode('i2')]}
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('Fonte do título')).toBeTruthy()
    expect(screen.getByLabelText('Fonte da descrição')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Negrito' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Alinhamento do título em lote' })).toBeNull()

    rerender(
      <NodeBatchStylePanel
        nodeType="subcanvas"
        targets={[makeSubcanvasCard('s1'), makeSubcanvasCard('s2')]}
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('Fonte do título')).toBeTruthy()
    expect(screen.queryByLabelText('Fonte do corpo')).toBeNull()
    expect(screen.queryByLabelText('Fonte da descrição')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Estilo do título em lote' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Alinhamento do título em lote' })).toBeNull()
  })
})

describe('EdgeBatchStylePanel — opacidade, acabamento e tipografia de rótulo (B6 parte 1)', () => {
  it('expõe controles de opacidade do traço, acabamento e tipografia do rótulo em lote', () => {
    render(
      <EdgeBatchStylePanel
        edges={[makeEdge('e1'), makeEdge('e2')]}
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByLabelText(/opacidade/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Desenhado' })).toBeTruthy()
    expect(screen.getByLabelText(/fonte do rótulo/i)).toBeTruthy()
    expect(screen.getByLabelText(/tamanho do rótulo/i)).toBeTruthy()
  })
})
