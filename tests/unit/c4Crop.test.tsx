import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ImageCropDialog } from '../../src/features/board/overlays/ImageCropDialog'

const TEST_IMAGE_SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2m8AAAAASUVORK5CYII='

function mockStageRect(width = 400, height = 200) {
  const rect = {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect

  const stage = screen.getByTestId('image-crop-stage')
  const img = stage.querySelector('img')
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue(rect)
  if (img) {
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue(rect)
  }
  return stage
}

describe('ImageCropDialog', () => {
  it('renderiza rótulos em português, 8 alças, grade oculta em repouso e foco inicial acessível', () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const onApply = vi.fn()
    const onCancel = vi.fn()

    const { unmount } = render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Recortar imagem' })
    expect(dialog).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByRole('button', { name: 'Aplicar recorte' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Restaurar original' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()

    const directions = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
    for (const dir of directions) {
      expect(screen.getByTestId(`image-crop-handle-${dir}`)).toBeInTheDocument()
    }

    const grid = screen.getByTestId('image-crop-grid')
    expect(grid).toHaveAttribute('data-visible', 'false')

    unmount()
    expect(trigger).toHaveFocus()
    trigger.remove()
  })

  it('permite desenhar novo recorte com mouse, exibe grade durante arraste e aplica coordenadas normalizadas 0..1', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    const stage = mockStageRect(400, 200)
    const grid = screen.getByTestId('image-crop-grid')

    fireEvent.mouseDown(stage, { button: 0, clientX: 80, clientY: 40 })
    expect(stage).toHaveAttribute('data-dragging', 'true')
    expect(grid).toHaveAttribute('data-visible', 'true')

    fireEvent.mouseMove(window, { clientX: 280, clientY: 160 })
    fireEvent.mouseUp(window, { clientX: 280, clientY: 160 })

    expect(stage).toHaveAttribute('data-dragging', 'false')
    expect(grid).toHaveAttribute('data-visible', 'false')
    expect(onApply).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar recorte' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith({
      x: 0.2,
      y: 0.2,
      width: 0.5,
      height: 0.6,
    })
  })

  it('move a seleção pelo interior mantendo dimensões e contenção nos limites da imagem', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.2, y: 0.2, width: 0.4, height: 0.5 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    mockStageRect(400, 200)
    const box = screen.getByTestId('image-crop-box')

    fireEvent.mouseDown(box, { button: 0, clientX: 160, clientY: 90 })
    fireEvent.mouseMove(window, { clientX: 500, clientY: 260 })
    fireEvent.mouseUp(window, { clientX: 500, clientY: 260 })

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar recorte' }))
    expect(onApply).toHaveBeenCalledWith({
      x: 0.6,
      y: 0.5,
      width: 0.4,
      height: 0.5,
    })
  })

  it('redimensiona a seleção pelas alças respeitando os limites 0..1', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    mockStageRect(400, 200)
    const handleNw = screen.getByTestId('image-crop-handle-nw')
    const handleSe = screen.getByTestId('image-crop-handle-se')

    fireEvent.mouseDown(handleNw, { button: 0, clientX: 80, clientY: 40 })
    fireEvent.mouseMove(window, { clientX: 40, clientY: 20 })
    fireEvent.mouseUp(window, { clientX: 40, clientY: 20 })

    fireEvent.mouseDown(handleSe, { button: 0, clientX: 280, clientY: 140 })
    fireEvent.mouseMove(window, { clientX: 360, clientY: 180 })
    fireEvent.mouseUp(window, { clientX: 360, clientY: 180 })

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar recorte' }))
    expect(onApply).toHaveBeenCalledWith({
      x: 0.1,
      y: 0.1,
      width: 0.8,
      height: 0.8,
    })
  })

  it('Restaurar original ajusta o rascunho para a imagem inteira e confirmar envia undefined', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar original' }))
    expect(onApply).not.toHaveBeenCalled()

    const box = screen.getByTestId('image-crop-box')
    expect(box).toHaveAttribute('data-full', 'true')
    expect(box).toHaveStyle({ left: '0%', top: '0%', width: '100%', height: '100%' })

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar recorte' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith(undefined)
  })

  it('cancela sem aplicar ao pressionar Esc ou clicar em Cancelar e mantém o foco preso com Tab', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Recortar imagem' })
    const applyButton = screen.getByRole('button', { name: 'Aplicar recorte' })
    const xInput = screen.getByLabelText('Esquerda (%)')

    expect(applyButton).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(xInput).toHaveFocus()

    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(applyButton).toHaveFocus()

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancel).toHaveBeenCalledTimes(2)
    expect(onApply).not.toHaveBeenCalled()
  })

  it('NX-21: permite apagar e redigitar percentuais sem inserir 1 durante a digitação', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.1, y: 0.2, width: 0.5, height: 0.4 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    const xInput = screen.getByLabelText('Esquerda (%)') as HTMLInputElement
    const yInput = screen.getByLabelText('Topo (%)') as HTMLInputElement
    const widthInput = screen.getByLabelText('Largura (%)') as HTMLInputElement
    const heightInput = screen.getByLabelText('Altura (%)') as HTMLInputElement

    fireEvent.change(widthInput, { target: { value: '' } })
    fireEvent.change(heightInput, { target: { value: '' } })
    expect(widthInput.value).toBe('')
    expect(heightInput.value).toBe('')

    fireEvent.change(xInput, { target: { value: '' } })
    fireEvent.change(yInput, { target: { value: '' } })
    expect(xInput.value).toBe('')
    expect(yInput.value).toBe('')

    // Redigitação válida atualiza o rascunho e aplica corretamente
    fireEvent.change(xInput, { target: { value: '15' } })
    fireEvent.change(yInput, { target: { value: '25' } })
    fireEvent.change(widthInput, { target: { value: '60' } })
    fireEvent.change(heightInput, { target: { value: '50' } })

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar recorte' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledWith({
      x: 0.15,
      y: 0.25,
      width: 0.6,
      height: 0.5,
    })
  })

  it('NX-21: valida campos vazios e soma acima de 100% ao confirmar, e Esc cancela sem aplicar', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()

    render(
      <ImageCropDialog
        src={TEST_IMAGE_SRC}
        initialCrop={{ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }}
        onApply={onApply}
        onCancel={onCancel}
      />,
    )

    const xInput = screen.getByLabelText('Esquerda (%)') as HTMLInputElement
    const widthInput = screen.getByLabelText('Largura (%)') as HTMLInputElement
    const applyButton = screen.getByRole('button', { name: 'Aplicar recorte' })

    fireEvent.change(widthInput, { target: { value: '' } })
    fireEvent.click(applyButton)
    expect(onApply).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/Largura \(%\)/)
    expect(widthInput).toHaveAttribute('aria-invalid', 'true')
    expect(widthInput).toHaveFocus()

    fireEvent.change(xInput, { target: { value: '60' } })
    fireEvent.change(widthInput, { target: { value: '60' } })
    fireEvent.click(applyButton)
    expect(onApply).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/100%/)

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Recortar imagem' }), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()
  })
})
