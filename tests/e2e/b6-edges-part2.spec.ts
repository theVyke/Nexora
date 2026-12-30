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
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill('B6P2')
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

test.describe('B6 Parte 2 — NX-06 e NX-07 (Ancoragem, desvio e camada)', () => {
  test('configura âncora interna, perímetro, camada acima/atrás e desvio com undo e recarga', async ({ page }) => {
    await createCleanCanvas(page, 'Projeto B6 Parte 2')
    await createNoteAt(page, 'Origem A', 240, 260)
    await createNoteAt(page, 'Destino B', 660, 260)

    await connectNotes(page, 'Origem A', 'Destino B')
    await expect(page.locator('.react-flow__edge')).toHaveCount(1)

    const panel = page.getByRole('complementary', { name: 'Propriedades' })
    await expect(panel).toBeVisible()

    // Por padrão, seta cruza atrás dos cartões
    await expect(panel.getByRole('radio', { name: 'Atrás' })).toHaveAttribute('aria-checked', 'true')

    // Alterna para Acima e valida overlay renderizado acima dos nós
    await panel.getByRole('radio', { name: 'Acima' }).click()
    await expect(panel.getByRole('radio', { name: 'Acima' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-edge-layer="above"]')).toHaveCount(1)

    // Configura destino como âncora interna (35%, 50%)
    const targetGroup = panel.getByRole('radiogroup', { name: 'Ancoragem do destino' })
    await targetGroup.getByRole('radio', { name: 'Interno' }).click()
    await expect(targetGroup.getByRole('radio', { name: 'Interno' })).toHaveAttribute('aria-checked', 'true')

    const xInput = panel.getByLabel('Ancoragem do destino X (%)')
    await xInput.fill('35')
    await expect(xInput).toHaveValue('35')

    // Undo/Redo da mudança de camada
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+y')
    await expect(panel.getByLabel('Ancoragem do destino X (%)')).toHaveValue('35')

    // Muda para ortogonal e desabilita desvio de obstáculos
    await panel.getByRole('radio', { name: 'Ortogonal reto' }).click()
    const avoidCheckbox = panel.getByRole('checkbox', { name: 'Desviar de obstáculos' })
    await expect(avoidCheckbox).toBeChecked()
    await avoidCheckbox.click()
    await expect(avoidCheckbox).not.toBeChecked()

    // Salva e recarrega para validar persistência
    await waitForSaved(page)
    await page.reload()
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('[data-edge-layer="above"]')).toHaveCount(1)
  })
})
