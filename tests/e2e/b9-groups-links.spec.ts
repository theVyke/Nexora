import { expect, test, type Page } from '@playwright/test'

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

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 })
}

test.describe('B9 / NX-16 — Conexões, vínculos, menções e dissolução de grupos', () => {
  test('conecta cartão ao grupo, converte seta em vínculo, dissolve grupo atomicamente e desfaz', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/editor')
    await expect(page.getByTestId('node-cais-velho')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('group-rota-do-sal')).toBeVisible()

    const edges = page.locator('.react-flow__edge')
    const initialEdgeCount = await edges.count()

    // Ativa ferramenta Conectar e liga cartão "cartao-farol-do-norte" ao grupo "rota-do-sal"
    await page
      .getByRole('toolbar', { name: 'Ferramentas do canvas' })
      .getByRole('button', { name: 'Conectar' })
      .click()

    const sourceHandle = page
      .getByTestId('node-cartao-farol-do-norte')
      .locator('.nexora-handle[data-side="left"]')
    await sourceHandle.click({ force: true })

    const groupHandle = page
      .getByTestId('group-rota-do-sal')
      .locator('.nexora-handle[data-side="right"]')
    await expect(groupHandle).toHaveAttribute('data-visible', 'true')
    await groupHandle.click({ force: true })

    // Nova seta cartão↔grupo foi criada e inspetor de conexão está aberto
    await expect(edges).toHaveCount(initialEdgeCount + 1)
    const convertSection = page.getByTestId('edge-convert-link-section')
    await expect(convertSection).toBeVisible()
    await expect(page.getByRole('region', { name: 'Converter seta em vínculo explícito' })).toBeVisible()

    // A direção reversa (grupo → cartão) deve estar desabilitada, pois grupos não possuem cardLinks
    const reverseRadio = convertSection.getByRole('radio').nth(1)
    await expect(reverseRadio).toBeDisabled()

    // Cria vínculo explícito unidirecional cartão → grupo
    await page.getByTestId('edge-create-link-btn').click()
    await expect(page.getByTestId('edge-create-link-btn')).toBeDisabled()

    // Fecha inspetor da seta
    await page.getByRole('button', { name: 'Fechar propriedades' }).click()

    // Dissolve o grupo "rota-do-sal" (confirmando no diálogo)
    await page.getByTestId('group-rota-do-sal').locator('.nexora-group-title').click()
    await page.getByRole('button', { name: 'Desagrupar' }).click()
    const confirmDialog = page.getByRole('alertdialog')
    await expect(confirmDialog).toBeVisible()
    await confirmDialog.getByRole('button', { name: 'Desagrupar' }).click()
    await expect(page.getByTestId('group-rota-do-sal')).toHaveCount(0)

    // Seta incidente foi removida atomicamente; setas alheias permanecem
    await expect(edges).toHaveCount(initialEdgeCount)

    // Membros permanecem no canvas
    await expect(page.getByTestId('node-cais-velho')).toBeVisible()
    await expect(page.getByTestId('node-mercado-das-lanternas')).toBeVisible()

    // Vínculo salvo no cartão "cartao-farol-do-norte" permanece visível como indisponível
    const cardLinks = page.getByTestId('card-links-cartao-farol-do-norte')
    await expect(cardLinks).toBeVisible()
    await cardLinks.getByRole('button', { name: /Vínculos \(1\)/ }).click()
    const brokenLink = cardLinks.getByTestId('card-link-item-rota-do-sal')
    await expect(brokenLink).toHaveAttribute('data-unavailable', 'true')
    await expect(brokenLink).toBeDisabled()

    // Desfazer restaura grupo e seta incidente atomicamente
    await page.keyboard.press('Control+z')
    await expect(page.getByTestId('group-rota-do-sal')).toBeVisible()
    await expect(edges).toHaveCount(initialEdgeCount + 1)

    await waitForSaved(page)
    expect(errors).toEqual([])
  })

  test('menciona grupo no NoteEditor distinguindo tipo, navega focando grupo e volta à origem', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/editor')
    await expect(page.getByTestId('node-a-ultima-vigilia')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('group-rota-do-sal')).toBeVisible()

    const note = page.getByTestId('node-a-ultima-vigilia')
    await note.dblclick()

    const textbox = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(textbox).toBeVisible()
    await textbox.click()
    await textbox.press('End')
    await textbox.type(' [[Rota')

    // Autocomplete exibe o grupo com rótulo de tipo "Grupo · ..."
    const groupOption = page.getByTestId('mention-option-rota-do-sal')
    await expect(groupOption).toBeVisible()
    await expect(groupOption).toHaveAttribute('data-target-kind', 'group')
    await expect(groupOption).toContainText('Grupo ·')
    await groupOption.click()

    await textbox.press('Control+Enter')
    await expect(page.getByLabel('Título da nota')).toHaveCount(0)

    // Chip de menção clicável no cartão aponta para o grupo
    const chip = note.getByTestId('mention-chip-rota-do-sal')
    await expect(chip).toBeVisible()
    await expect(chip).toHaveAttribute('data-target-kind', 'group')
    await expect(chip).toHaveAttribute('data-unavailable', 'false')

    // Clique navega e foca o grupo, exibindo botão de retorno
    await chip.click()
    await expect(page.getByTestId('group-rota-do-sal')).toHaveAttribute('data-selected', 'true')
    const backBtn = page.getByRole('button', { name: /Voltar para/ })
    await expect(backBtn).toBeVisible()

    // Retorno restaura a seleção da nota de origem
    await backBtn.click()
    await expect(page.getByTestId('node-a-ultima-vigilia')).toHaveAttribute('data-selected', 'true')

    // Não há backlink automático nos membros do grupo
    await expect(page.getByTestId('card-links-cais-velho')).toHaveCount(0)

    await waitForSaved(page)
    expect(errors).toEqual([])
  })
})
