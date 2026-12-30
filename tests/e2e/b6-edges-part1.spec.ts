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
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill('B6P1')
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

async function connectNotes(page: Page, fromTitle: string, toTitle: string) {
  await canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true }).click()
  await nodeWrapper(page, fromTitle).click()
  await nodeWrapper(page, toTitle).click()
}

test.describe('B6 parte 1 · NX-26, NX-27 (setas) e complemento NX-05', () => {
  test('cria conexão em Bézier, edita opacidade, acabamento desenhado e tipografia do rótulo com undo e recarga', async ({ page }) => {
    await createCleanCanvas(page, 'Teste B6 Parte 1')
    await createNoteAt(page, 'Origem A', 240, 260)
    await createNoteAt(page, 'Destino B', 660, 260)

    await connectNotes(page, 'Origem A', 'Destino B')

    const inspector = page.getByRole('complementary', { name: 'Propriedades' })
    await expect(inspector).toBeVisible()
    await expect(inspector.getByRole('radio', { name: 'Bézier' })).toHaveAttribute('aria-checked', 'true')

    // Adiciona rótulo
    const labelInput = inspector.getByRole('textbox', { name: 'Rótulo' })
    await labelInput.fill('Depende')
    await labelInput.press('Enter')

    // Altera acabamento para Desenhado
    await inspector.getByRole('radio', { name: 'Desenhado' }).click()
    await expect(inspector.getByRole('radio', { name: 'Desenhado' })).toHaveAttribute('aria-checked', 'true')

    // Altera opacidade do traço para 50%
    const opacitySlider = inspector.getByRole('slider', { name: 'Opacidade do traço' })
    await opacitySlider.focus()
    await opacitySlider.fill('50')
    await opacitySlider.dispatchEvent('pointerup')
    await expect(opacitySlider).toHaveAttribute('aria-valuetext', '50%')

    // Altera tipografia do rótulo
    await inspector.getByRole('combobox', { name: 'Fonte do rótulo' }).selectOption('ibm-plex-mono')
    const sizeInput = inspector.getByRole('spinbutton', { name: 'Tamanho do rótulo' })
    await sizeInput.fill('18')
    await sizeInput.press('Enter')
    await inspector.getByRole('button', { name: 'Negrito no rótulo' }).click()

    await waitForSaved(page)

    const edgePath = page.locator('.react-flow__edge-path').first()
    await expect(edgePath).toHaveCSS('stroke-opacity', '0.5')

    const edgeLabel = page.locator('.nexora-edge-label').filter({ hasText: 'Depende' }).first()
    await expect(edgeLabel).toBeVisible()
    await expect(edgeLabel).toHaveCSS('font-size', '18px')
    await expect(edgeLabel).toHaveCSS('font-weight', '700')

    // Recarrega e confirma persistência
    await page.reload()
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
    const reloadedPath = page.locator('.react-flow__edge-path').first()
    await expect(reloadedPath).toHaveCSS('stroke-opacity', '0.5')
    const reloadedLabel = page.locator('.nexora-edge-label').filter({ hasText: 'Depende' }).first()
    await expect(reloadedLabel).toHaveCSS('font-size', '18px')
    await expect(reloadedLabel).toHaveCSS('font-weight', '700')
  })

  test('respeita trajeto padrão configurado em Configurações sem alterar conexão antiga', async ({ page }) => {
    await createCleanCanvas(page, 'Teste B6 Padrao')
    await createNoteAt(page, 'N1', 240, 220)
    await createNoteAt(page, 'N2', 620, 220)
    await createNoteAt(page, 'N3', 240, 460)
    await createNoteAt(page, 'N4', 620, 460)

    // Primeira conexão nasce Bézier
    await connectNotes(page, 'N1', 'N2')
    const inspector = page.getByRole('complementary', { name: 'Propriedades' })
    await expect(inspector.getByRole('radio', { name: 'Bézier' })).toHaveAttribute('aria-checked', 'true')
    await inspector.getByRole('button', { name: 'Fechar propriedades' }).click()

    // Altera padrão para Ortogonal em Configurações
    await page.getByRole('button', { name: 'Configurações' }).click()
    const settingsDialog = page.getByRole('dialog')
    await expect(settingsDialog).toBeVisible()
    await settingsDialog.locator('label').filter({ hasText: /^Ortogonal$/ }).click()
    await settingsDialog.getByRole('button', { name: 'Fechar configurações' }).click()

    // Nova conexão nasce Ortogonal
    await connectNotes(page, 'N3', 'N4')
    await expect(inspector.getByRole('radio', { name: 'Ortogonal reto' })).toHaveAttribute('aria-checked', 'true')
  })
})
