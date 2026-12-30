import { expect, test, type Locator, type Page } from '@playwright/test'

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`)
    }
  })
  return errors
}

function nodeById(page: Page, id: string): Locator {
  return page.getByTestId(`node-${id}`)
}

async function waitForSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible({
    timeout: 10_000,
  })
}

async function openPorto(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/editor')
  await expect(nodeById(page, 'cais-velho')).toBeVisible({ timeout: 15_000 })
}

test.describe('B7 — Grupos (NX-14, NX-25, NX-29)', () => {
  test('prévia imediata, cancelamento limpo, confirmação única, undo/redo e recarga', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await openPorto(page)

    const groupFrame = page.getByTestId('group-rota-do-sal')
    const groupTitle = groupFrame.locator('.nexora-group-title')
    await expect(groupTitle).toHaveText('Rota do sal')

    await groupTitle.click()
    await page.getByRole('button', { name: 'Editar grupo' }).click()

    const nameInput = page.getByLabel('Nome do grupo')
    await nameInput.fill('Rota em prévia')
    await expect(groupTitle).toHaveText('Rota em prévia')

    await page.getByRole('button', { name: '50%' }).click()
    await expect(groupFrame).toHaveAttribute('data-fill-opacity', '50')

    // Cancelar com Esc reverte visualmente sem gerar histórico
    await nameInput.press('Escape')
    await expect(groupTitle).toHaveText('Rota do sal')
    await expect(groupFrame).toHaveAttribute('data-fill-opacity', '7')

    // Confirmar múltiplas alterações em uma única ação
    await page.getByRole('button', { name: 'Editar grupo' }).click()
    await page.getByLabel('Nome do grupo').fill('Rota confirmada')
    await page.getByRole('button', { name: '25%' }).click()
    await page.getByRole('button', { name: 'Salvar' }).click()

    await expect(groupTitle).toHaveText('Rota confirmada')
    await expect(groupFrame).toHaveAttribute('data-fill-opacity', '25')
    await waitForSaved(page)

    // Um único undo restaura nome e opacidade juntos
    await page.keyboard.press('Control+z')
    await expect(groupTitle).toHaveText('Rota do sal')
    await expect(groupFrame).toHaveAttribute('data-fill-opacity', '7')

    // Redo reaplica
    await page.keyboard.press('Control+y')
    await expect(groupTitle).toHaveText('Rota confirmada')
    await waitForSaved(page)

    await page.reload()
    await expect(page.getByTestId('group-rota-do-sal').locator('.nexora-group-title')).toHaveText(
      'Rota confirmada',
    )
    expect(errors).toEqual([])
  })

  test('redimensiona moldura sem alterar membros, escala proporcional com Shift e persiste preferência NX-29', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await openPorto(page)

    const groupFrame = page.getByTestId('group-rota-do-sal')
    const member = page.locator('.react-flow__node[data-id="mercado-das-lanternas"]')
    const outsider = page.locator('.react-flow__node[data-id="cais-velho"]')
    const startMemberBox = await member.boundingBox()
    const startOutsiderBox = await outsider.boundingBox()
    expect(startMemberBox).not.toBeNull()
    expect(startOutsiderBox).not.toBeNull()

    await groupFrame.locator('.nexora-group-title').click()
    const seHandle = page.getByTestId('group-resize-handle-rota-do-sal-se')
    await expect(seHandle).toBeVisible()

    const handleBox = await seHandle.boundingBox()
    expect(handleBox).not.toBeNull()
    const startFrameBox = await groupFrame.boundingBox()
    expect(startFrameBox).not.toBeNull()

    // Arraste comum: aumenta moldura preservando membro
    await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      handleBox!.x + handleBox!.width / 2 + 60,
      handleBox!.y + handleBox!.height / 2 + 40,
      { steps: 4 },
    )
    await page.mouse.up()
    await waitForSaved(page)

    const afterFrameBox = await groupFrame.boundingBox()
    const afterMemberBox = await member.boundingBox()
    expect(afterFrameBox!.width).toBeGreaterThan(startFrameBox!.width + 20)
    expect(Math.abs(afterMemberBox!.width - startMemberBox!.width)).toBeLessThanOrEqual(2)

    // Arraste com Shift: escala proporcional dos membros (usar canto NW para manter dentro do viewport)
    const nwHandle = page.getByTestId('group-resize-handle-rota-do-sal-nw')
    const nwBox = await nwHandle.boundingBox()
    expect(nwBox).not.toBeNull()
    await page.keyboard.down('Shift')
    await page.mouse.move(nwBox!.x + nwBox!.width / 2, nwBox!.y + nwBox!.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      nwBox!.x + nwBox!.width / 2 - 80,
      nwBox!.y + nwBox!.height / 2 - 80,
      { steps: 4 },
    )
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await waitForSaved(page)

    await expect(async () => {
      const scaledMemberBox = await member.boundingBox()
      expect(scaledMemberBox!.width).toBeGreaterThan(startMemberBox!.width + 10)
    }).toPass({ timeout: 5_000 })
    const outsiderAfterScale = await outsider.boundingBox()
    expect(Math.abs(outsiderAfterScale!.width - startOutsiderBox!.width)).toBeLessThanOrEqual(2)

    // Undo restaura escala em passo único
    await page.keyboard.press('Control+z')
    await expect(async () => {
      const revertedBox = await member.boundingBox()
      expect(Math.abs(revertedBox!.width - startMemberBox!.width)).toBeLessThanOrEqual(2)
    }).toPass({ timeout: 5_000 })

    // Verificar preferência NX-29 em Configurações (padrão manual)
    await page.getByRole('button', { name: 'Configurações' }).click()
    await expect(page.getByRole('radio', { name: 'Manual' })).toBeChecked()
    await page.locator('label.deletion-settings-dialog__theme-option', { hasText: 'Entrada e saída' }).click()
    await expect(page.getByRole('radio', { name: 'Entrada e saída' })).toBeChecked()
    await page.getByRole('button', { name: 'Fechar configurações' }).click()

    await page.reload()
    await expect(nodeById(page, 'cais-velho')).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Configurações' }).click()
    await expect(page.getByRole('radio', { name: 'Entrada e saída' })).toBeChecked()
    expect(errors).toEqual([])
  })
})
