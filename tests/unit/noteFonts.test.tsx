import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  cardTypographySchema,
  defaultCardTypography,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  noteFontSizes,
  type CardTypography,
} from '../../src/core/domain/noteFonts'
import { nodeSchema } from '../../src/core/domain/canvas'
import { CardTypographyPanel, type TypographyField } from '../../src/features/tools/CardTypographyPanel'

function Harness({
  initial = defaultCardTypography,
  onChange,
}: {
  initial?: CardTypography
  onChange: (next: CardTypography) => void
}) {
  const [value, setValue] = useState<CardTypography>(initial)
  const [field, setField] = useState<TypographyField | null>('titleFontSize')
  return (
    <CardTypographyPanel
      value={value}
      field={field}
      onFieldChange={setField}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

describe('NX-04 · Tamanhos de fonte e entrada manual até 100 px', () => {
  it('preserva presets existentes e aceita inteiros entre 10 e 100 no schema', () => {
    expect([...noteFontSizes]).toEqual([10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40])
    expect(NOTE_FONT_SIZE_MIN).toBe(10)
    expect(NOTE_FONT_SIZE_MAX).toBe(100)

    expect(cardTypographySchema.parse({ ...defaultCardTypography, titleFontSize: 10 }).titleFontSize).toBe(10)
    expect(cardTypographySchema.parse({ ...defaultCardTypography, titleFontSize: 40 }).titleFontSize).toBe(40)
    expect(cardTypographySchema.parse({ ...defaultCardTypography, titleFontSize: 72 }).titleFontSize).toBe(72)
    expect(cardTypographySchema.parse({ ...defaultCardTypography, bodyFontSize: 100 }).bodyFontSize).toBe(100)

    expect(cardTypographySchema.safeParse({ ...defaultCardTypography, titleFontSize: 9 }).success).toBe(false)
    expect(cardTypographySchema.safeParse({ ...defaultCardTypography, titleFontSize: 101 }).success).toBe(false)
    expect(cardTypographySchema.safeParse({ ...defaultCardTypography, titleFontSize: 42.5 }).success).toBe(false)
  })

  it('valida round-trip de tamanho 72 px e 100 px no schema de NodeRecord', () => {
    const now = Date.now()
    const node = nodeSchema.parse({
      id: 'nota-72',
      schemaVersion: 1,
      canvasId: 'canvas-1',
      type: 'text',
      position: { x: 0, y: 0 },
      width: 240,
      height: 120,
      zIndex: 1,
      createdAt: now,
      updatedAt: now,
      data: {
        presentation: 'note',
        title: 'Região Norte',
        descriptionState: 'absent',
        content: { type: 'doc', content: [] },
        typography: {
          titleFontId: 'inter',
          bodyFontId: 'inter',
          titleFontSize: 72,
          bodyFontSize: 100,
        },
      },
    })
    expect(node.type).toBe('text')
    if (node.type === 'text') {
      expect(node.data.typography?.titleFontSize).toBe(72)
      expect(node.data.typography?.bodyFontSize).toBe(100)
    }
  })

  it('aplica entrada manual válida via Enter e Aplicar, e rejeita fora de 10–100 px', () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)

    const input = screen.getByLabelText('Outro tamanho (px)') as HTMLInputElement

    // Valor acima do limite
    fireEvent.change(input, { target: { value: '101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/10 e 100 px/)
    expect(input).toHaveAttribute('aria-invalid', 'true')

    // Valor abaixo do limite
    fireEvent.change(input, { target: { value: '9' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(/10 e 100 px/)

    // Valor válido com Enter
    fireEvent.change(input, { target: { value: '72' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith({
      ...defaultCardTypography,
      titleFontSize: 72,
    })

    // Reabre e aplica 100 px com botão
    fireEvent.click(screen.getByRole('button', { name: /Tamanho do título/i }))
    const reopenedInput = screen.getByLabelText('Outro tamanho (px)') as HTMLInputElement
    expect(reopenedInput.value).toBe('72')
    fireEvent.change(reopenedInput, { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith({
      ...defaultCardTypography,
      titleFontSize: 100,
    })
  })
})
