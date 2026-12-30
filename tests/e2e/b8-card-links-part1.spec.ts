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

test.describe('B8 Parte 1 — Vínculos entre cartões (NX-18)', () => {
  test('vínculo explícito unidirecional, seção recolhível, navegação com retorno, undo/redo e recarga', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await openPorto(page)

    const originNode = nodeById(page, 'mercado-das-lanternas')
    await originNode.click()
    const propsPanel = page.getByRole('complementary', { name: 'Propriedades', exact: true })
    if (!(await propsPanel.isVisible())) {
      const propsBtn = page.getByRole('button', { name: 'Propriedades', exact: true })
      await expect(propsBtn).toBeVisible()
      await propsBtn.click()
    }
    await expect(propsPanel).toBeVisible()

    const linksSection = page.getByTestId('inspector-links-section')
    await expect(linksSection).toBeVisible()
    await page.getByTestId('inspector-add-link-btn').click()

    const picker = page.getByTestId('inspector-link-picker')
    await expect(picker).toBeVisible()
    await picker.getByLabel('Buscar destino do vínculo').fill('vigilia')
    await picker.getByTestId('inspector-link-option-a-ultima-vigilia').click()

    // Seção no cartão inicia recolhida com contador
    const cardLinks = page.getByTestId('card-links-mercado-das-lanternas')
    await expect(cardLinks).toBeVisible()
    await expect(cardLinks).toHaveAttribute('data-expanded', 'false')
    await expect(cardLinks).toContainText('Vínculos (1)')

    // Expandir e navegar até o destino
    await cardLinks.getByRole('button', { name: /Vínculos \(1\)/ }).click()
    await expect(cardLinks).toHaveAttribute('data-expanded', 'true')
    await cardLinks.getByTestId('card-link-item-a-ultima-vigilia').click()

    // Botão de retorno fica disponível e recupera a origem
    const returnBtn = page.getByTestId('link-return-btn')
    await expect(returnBtn).toBeVisible()
    await returnBtn.click()
    await expect(returnBtn).toBeHidden()

    // Sem backlink automático no destino
    await expect(page.getByTestId('card-links-a-ultima-vigilia')).toHaveCount(0)

    // Undo / Redo e persistência após recarga
    await waitForSaved(page)
    await page.keyboard.press('Control+z')
    await expect(page.getByTestId('card-links-mercado-das-lanternas')).toHaveCount(0)
    await page.keyboard.press('Control+y')
    await expect(page.getByTestId('card-links-mercado-das-lanternas')).toBeVisible()

    await waitForSaved(page)
    await page.reload()
    await expect(page.getByTestId('card-links-mercado-das-lanternas')).toBeVisible({ timeout: 15_000 })

    expect(errors).toEqual([])
  })

  test('conversão explícita de seta em vínculo preserva vínculo após excluir a seta', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await openPorto(page)

    // Selecionar uma seta existente do cenário demo
    const edgePath = page.locator('.react-flow__edge').first()
    await edgePath.click({ force: true })

    const convertSection = page.getByTestId('edge-convert-link-section')
    await expect(convertSection).toBeVisible()

    const createLinkBtn = page.getByTestId('edge-create-link-btn')
    await createLinkBtn.click()
    await expect(createLinkBtn).toHaveText('Vínculo já criado')

    // Excluir seta deve preservar vínculo explícito na origem
    await page.getByRole('button', { name: 'Excluir conexão' }).click()
    await waitForSaved(page)

    const anyCardLinks = page.locator('[data-testid^="card-links-"]')
    await expect(anyCardLinks.first()).toBeVisible()
    await expect(anyCardLinks.first()).toContainText('Vínculos (1)')

    expect(errors).toEqual([])
  })
})
