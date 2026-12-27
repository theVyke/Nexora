import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Toolbar, type Tool } from './Toolbar'

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  })
  fireEvent(window, new Event('resize'))
}

afterEach(() => {
  cleanup()
  setViewportWidth(1440)
})

describe('Toolbar', () => {
  it('renderiza os sete botões na ordem definida com duas divisórias', () => {
    render(<Toolbar tool="select" onTool={vi.fn()} />)

    const toolbar = screen.getByRole('toolbar', { name: 'Ferramentas do canvas' })
    const buttons = within(toolbar).getAllByRole('button')
    const separators = within(toolbar).getAllByRole('separator')

    expect(buttons).toHaveLength(7)
    expect(separators).toHaveLength(2)

    expect(buttons[0]).toHaveAccessibleName('Selecionar')
    expect(buttons[1]).toHaveAccessibleName('Mover vista')
    expect(buttons[2]).toHaveAccessibleName('Texto')
    expect(buttons[3]).toHaveAccessibleName(/Imagem/)
    expect(buttons[4]).toHaveAccessibleName(/Forma/)
    expect(buttons[5]).toHaveAccessibleName('Conectar')
    expect(buttons[6]).toHaveAccessibleName('Mais')

    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true')
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'false')
  })

  it('alterna ferramentas e retorna a Selecionar ao repetir a ferramenta ativa', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    const { rerender } = render(<Toolbar tool="select" onTool={onTool} />)

    fireEvent.click(screen.getByRole('button', { name: 'Mover vista' }))
    expect(onTool).toHaveBeenCalledWith('pan')

    rerender(<Toolbar tool="pan" onTool={onTool} />)
    expect(screen.getByRole('button', { name: 'Mover vista' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Mover vista' }))
    expect(onTool).toHaveBeenLastCalledWith('select')
  })

  it('omite Vídeo e ativa Imagem e Forma', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    const { rerender } = render(<Toolbar tool="select" onTool={onTool} />)

    const imageBtn = screen.getByRole('button', { name: 'Imagem' })
    expect(screen.queryByRole('button', { name: /Vídeo/ })).not.toBeInTheDocument()
    const shapeBtn = screen.getByRole('button', { name: 'Forma' })

    expect(imageBtn).not.toHaveAttribute('aria-disabled')
    expect(imageBtn).toHaveAttribute('aria-pressed', 'false')
    expect(shapeBtn).not.toHaveAttribute('aria-disabled')
    expect(shapeBtn).toHaveAttribute('aria-pressed', 'false')

    expect(onTool).not.toHaveBeenCalled()

    fireEvent.click(imageBtn)
    expect(onTool).toHaveBeenCalledWith('image')

    rerender(<Toolbar tool="image" onTool={onTool} />)
    expect(screen.getByRole('button', { name: 'Imagem' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Imagem' }))
    expect(onTool).toHaveBeenLastCalledWith('select')

    rerender(<Toolbar tool="select" onTool={onTool} />)
    fireEvent.click(shapeBtn)
    expect(onTool).toHaveBeenCalledWith('shape')

    rerender(<Toolbar tool="shape" onTool={onTool} />)
    expect(screen.getByRole('button', { name: 'Forma' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Forma' }))
    expect(onTool).toHaveBeenLastCalledWith('select')
  })

  it('abre Mais sem alterar o modo, oferece subcanvas e referência e fecha com Esc', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    render(<Toolbar tool="pan" onTool={onTool} />)

    const moreBtn = screen.getByRole('button', { name: 'Mais' })
    expect(moreBtn).toHaveAttribute('aria-haspopup', 'menu')
    expect(moreBtn).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(moreBtn)
    expect(moreBtn).toHaveAttribute('aria-expanded', 'true')
    expect(onTool).not.toHaveBeenCalled()

    const menu = screen.getByRole('menu', { name: 'Mais ferramentas' })
    expect(within(menu).getByRole('menuitem', { name: 'Criar subcanvas' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'Vincular canvas' })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(moreBtn)

    fireEvent.click(moreBtn)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Criar subcanvas' }))
    expect(onTool).toHaveBeenCalledWith('subcanvas')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    fireEvent.click(moreBtn)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Vincular canvas' }))
    expect(onTool).toHaveBeenCalledWith('reference')
  })

  it('suporta uma parada de Tab, setas horizontais, Home, End e ativação por teclado', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    render(<Toolbar tool="select" onTool={onTool} />)

    const toolbar = screen.getByRole('toolbar', { name: 'Ferramentas do canvas' })
    const buttons = within(toolbar).getAllByRole('button')
    const tabbable = buttons.filter((btn) => btn.getAttribute('tabindex') === '0')
    expect(tabbable).toHaveLength(1)
    expect(tabbable[0]).toBe(buttons[0])

    buttons[0]?.focus()
    fireEvent.keyDown(toolbar, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(buttons[1])
    expect(onTool).not.toHaveBeenCalled()

    fireEvent.keyDown(toolbar, { key: 'End' })
    expect(document.activeElement).toBe(buttons[6])

    fireEvent.keyDown(toolbar, { key: 'Home' })
    expect(document.activeElement).toBe(buttons[0])

    fireEvent.keyDown(toolbar, { key: 'ArrowRight' })
    fireEvent.keyDown(toolbar, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(buttons[2])

    fireEvent.keyDown(toolbar, { key: 'Enter' })
    expect(onTool).toHaveBeenCalledWith('text')
  })

  it('recolhe Forma e Imagem nessa ordem para dentro de Mais em janelas estreitas', () => {
    render(<Toolbar tool="select" onTool={vi.fn()} />)

    setViewportWidth(540)
    const toolbar = screen.getByRole('toolbar', { name: 'Ferramentas do canvas' })
    expect(within(toolbar).queryByRole('button', { name: /Vídeo/ })).not.toBeInTheDocument()
    expect(within(toolbar).getByRole('button', { name: /Forma/ })).toBeInTheDocument()
    expect(within(toolbar).getByRole('button', { name: /Imagem/ })).toBeInTheDocument()

    setViewportWidth(480)
    expect(within(toolbar).queryByRole('button', { name: /Forma/ })).not.toBeInTheDocument()
    expect(within(toolbar).getByRole('button', { name: /Imagem/ })).toBeInTheDocument()

    setViewportWidth(420)
    expect(within(toolbar).queryByRole('button', { name: /Imagem/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mais' }))
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem')
    expect(items.map((el) => el.textContent)).toEqual([
      'Criar subcanvas',
      'Vincular canvas',
      'Imagem',
      'Forma',
    ])
  })

  it('permite ativar Imagem recolhida em Mais e indica o estado ativo no botão Mais', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    const { rerender } = render(<Toolbar tool="select" onTool={onTool} />)

    setViewportWidth(420)
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Imagem' }))
    expect(onTool).toHaveBeenCalledWith('image')

    rerender(<Toolbar tool="image" onTool={onTool} />)
    const moreBtn = screen.getByRole('button', { name: 'Mais — Imagem ativa' })
    expect(moreBtn).toHaveAttribute('data-active', 'true')
  })

  it('permite ativar Forma recolhida em Mais e indica o estado ativo no botão Mais', () => {
    const onTool = vi.fn<(tool: Tool) => void>()
    const { rerender } = render(<Toolbar tool="select" onTool={onTool} />)

    setViewportWidth(480)
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Forma' }))
    expect(onTool).toHaveBeenCalledWith('shape')

    rerender(<Toolbar tool="shape" onTool={onTool} />)
    const moreBtn = screen.getByRole('button', { name: 'Mais — Forma ativa' })
    expect(moreBtn).toHaveAttribute('data-active', 'true')
  })

  it('impede propagação de cliques para o container pai (canvas)', () => {
    const parentClick = vi.fn()
    const parentMouseDown = vi.fn()

    render(
      <div onClick={parentClick} onMouseDown={parentMouseDown}>
        <Toolbar tool="select" onTool={vi.fn()} />
      </div>,
    )

    const textBtn = screen.getByRole('button', { name: 'Texto' })
    fireEvent.mouseDown(textBtn)
    fireEvent.click(textBtn)

    expect(parentMouseDown).not.toHaveBeenCalled()
    expect(parentClick).not.toHaveBeenCalled()
  })
})
