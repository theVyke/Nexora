import { expect, test, type Locator, type Page } from '@playwright/test'

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' })
}

function nodeWrapper(page: Page, title: string): Locator {
  return page.locator('.react-flow__node').filter({ hasText: title }).first()
}

async function waitForSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible({
    timeout: 10_000,
  })
}

async function createCleanCanvas(page: Page, projectName: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName)
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill('B5')
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
}

async function createNoteAt(page: Page, title: string, x: number, y: number): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click()
  await page.locator('.react-flow__pane').click({ position: { x, y } })

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' })
  await expect(titleInput).toBeFocused()
  await titleInput.fill(title)
  await titleInput.press('Control+Enter')
  await expect(titleInput).toHaveCount(0)

  const wrapper = nodeWrapper(page, title)
  await expect(wrapper).toBeVisible()
  return wrapper
}

async function getNodeZIndex(page: Page, title: string): Promise<number> {
  const node = nodeWrapper(page, title)
  return await node.evaluate((el) => Number(getComputedStyle(el).zIndex || '0'))
}

async function waitForDeselection(page: Page) {
  await expect(page.locator('.react-flow__node.selected')).toHaveCount(0)
}

async function expectNodeAbove(page: Page, topTitle: string, bottomTitle: string) {
  await expect
    .poll(async () => {
      const top = await getNodeZIndex(page, topTitle)
      const bottom = await getNodeZIndex(page, bottomTitle)
      return top - bottom
    })
    .toBeGreaterThan(0)
}

test.describe('B5 · NX-22 (Camadas) e NX-03 (Atração e guias)', () => {
  test('reordena camadas com extremos desabilitados, teclado, undo e recarga', async ({ page }) => {
    await createCleanCanvas(page, 'Teste B5 Camadas')
    await createNoteAt(page, 'Cartao A', 260, 220)
    await createNoteAt(page, 'Cartao B', 560, 220)
    await createNoteAt(page, 'Cartao C', 860, 220)

    // Seleciona Cartao A
    await nodeWrapper(page, 'Cartao A').click()
    const layersBtn = page.getByTestId('contextual-bar').getByRole('button', { name: 'Camadas', exact: true })
    await expect(layersBtn).toBeVisible()
    await layersBtn.click()

    const menu = page.getByTestId('layers-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Para o fundo' })).toBeDisabled()
    await expect(menu.getByRole('menuitem', { name: 'Para trás' })).toBeDisabled()
    await expect(menu.getByRole('menuitem', { name: 'Para o topo' })).toBeEnabled()

    // Esc fecha o menu e devolve foco ao botão Camadas
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(layersBtn).toBeFocused()

    // Abre novamente e envia Cartao A para o topo
    await layersBtn.click()
    await menu.getByRole('menuitem', { name: 'Para o topo' }).click()
    await expect(menu).toBeHidden()
    await waitForSaved(page)

    // Desseleciona clicando em área vazia e verifica ordem real no DOM
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await waitForDeselection(page)

    await expectNodeAbove(page, 'Cartao A', 'Cartao C')
    await expectNodeAbove(page, 'Cartao C', 'Cartao B')

    // Recarrega e confirma persistência da ordem
    await page.reload()
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
    const zAReload = await getNodeZIndex(page, 'Cartao A')
    const zCReload = await getNodeZIndex(page, 'Cartao C')
    expect(zAReload).toBeGreaterThan(zCReload)

    // Move Para trás e confirma undo restaurando ordem anterior
    await nodeWrapper(page, 'Cartao A').click()
    await page.getByTestId('contextual-bar').getByRole('button', { name: 'Camadas', exact: true }).click()
    await page.getByTestId('layers-menu').getByRole('menuitem', { name: 'Para trás' }).click()
    await waitForSaved(page)

    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await waitForDeselection(page)
    await expectNodeAbove(page, 'Cartao C', 'Cartao A')

    await page.keyboard.press('Control+z')
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await waitForDeselection(page)
    await expectNodeAbove(page, 'Cartao A', 'Cartao C')
  })

  test('alterna atração/guias acessível, exibe guia durante arraste e limpa ao soltar', async ({
    page,
  }) => {
    await createCleanCanvas(page, 'Teste B5 Atracao')
    const snapToggle = page.getByTestId('snap-toggle')
    await expect(snapToggle).toBeVisible()
    await expect(snapToggle).toHaveAttribute('aria-pressed', 'true')

    await snapToggle.click()
    await expect(snapToggle).toHaveAttribute('aria-pressed', 'false')

    await page.reload()
    await expect(page.getByTestId('snap-toggle')).toHaveAttribute('aria-pressed', 'false')

    await page.getByTestId('snap-toggle').click()
    await expect(page.getByTestId('snap-toggle')).toHaveAttribute('aria-pressed', 'true')

    await createNoteAt(page, 'Guia Fixo', 360, 220)
    await createNoteAt(page, 'Guia Movel', 360, 440)

    const moving = nodeWrapper(page, 'Guia Movel')
    const box = await moving.boundingBox()
    if (!box) throw new Error('Cartão móvel sem boundingBox')

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 + 12, { steps: 6 })
    await expect(page.getByTestId('snap-guides')).toBeVisible()
    await page.mouse.up()

    await expect(page.getByTestId('snap-guides')).toHaveCount(0)
  })
})
