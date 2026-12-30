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

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]')
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 })
}

async function createNote(
  page: Page,
  point: { x: number; y: number },
  title: string,
  body?: string,
) {
  await page.getByRole('toolbar', { name: 'Ferramentas do canvas' }).getByRole('button', { name: 'Texto' }).click()
  await page.locator('.react-flow__pane').click({ position: point })
  const titleInput = page.getByLabel('Título da nota')
  await expect(titleInput).toBeFocused()
  await titleInput.fill(title)
  if (body !== undefined) {
    await titleInput.press('Enter')
    const textbox = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(textbox).toBeVisible()
    await textbox.fill(body)
    await textbox.press('Control+Enter')
  } else {
    await titleInput.press('Control+Enter')
  }
  await expect(titleInput).toHaveCount(0)
}

test.describe('B8 Parte 2 — Menções (NX-19) e Tarefas (NX-15)', () => {
  test('alterna checkbox diretamente no canvas por clique e teclado com undo/redo e persistência', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/editor')
    await expect(page.getByTestId('node-cais-velho')).toBeVisible({ timeout: 15_000 })

    const note = page.getByTestId('node-mercado-das-lanternas')
    await note.dblclick()

    const textbox = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(textbox).toBeVisible()
    await textbox.click()
    await page.getByRole('toolbar', { name: /Formatação/ }).getByRole('button', { name: 'Mais', exact: true }).click()
    await page.getByRole('button', { name: 'Markdown', exact: true }).click()
    const mdTextarea = page.getByRole('textbox', { name: 'Markdown', exact: true })
    await mdTextarea.fill('- [ ] Acender farol\n- [x] Conferir maré\n\n- Lista comum')
    await page.getByRole('button', { name: 'Aplicar Markdown', exact: true }).click()
    await textbox.press('Control+Enter')
    await expect(page.getByLabel('Título da nota')).toHaveCount(0)

    const task0 = note.getByTestId('task-item-0')
    const task1 = note.getByTestId('task-item-1')
    await expect(task0).toHaveAttribute('data-checked', 'false')
    await expect(task1).toHaveAttribute('data-checked', 'true')
    await expect(note.locator('ul.nexora-rt-ul li')).toHaveText(['Lista comum'])

    // Marca diretamente no canvas sem abrir o editor nem arrastar.
    const beforeBox = await note.boundingBox()
    const checkbox0 = task0.getByRole('checkbox')
    await checkbox0.click()
    await expect(page.getByLabel('Título da nota')).toHaveCount(0)
    await expect(task0).toHaveAttribute('data-checked', 'true')
    const afterBox = await note.boundingBox()
    expect(Math.abs((afterBox?.x ?? 0) - (beforeBox?.x ?? 0))).toBeLessThanOrEqual(2)
    expect(Math.abs((afterBox?.y ?? 0) - (beforeBox?.y ?? 0))).toBeLessThanOrEqual(2)

    // Alterna segundo item via teclado (Enter).
    const checkbox1 = task1.getByRole('checkbox')
    await checkbox1.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel('Título da nota')).toHaveCount(0)
    await expect(task1).toHaveAttribute('data-checked', 'false')

    // Undo / Redo.
    await page.getByRole('button', { name: 'Desfazer' }).click()
    await expect(task1).toHaveAttribute('data-checked', 'true')
    await page.getByRole('button', { name: 'Refazer' }).click()
    await expect(task1).toHaveAttribute('data-checked', 'false')

    // Persiste após recarga.
    await waitForSaved(page)
    await page.reload()
    await expect(page.getByTestId('node-cais-velho')).toBeVisible({ timeout: 15_000 })
    const reloadedNote = page.getByTestId('node-mercado-das-lanternas')
    await expect(reloadedNote.getByTestId('task-item-0')).toHaveAttribute('data-checked', 'true')
    await expect(reloadedNote.getByTestId('task-item-1')).toHaveAttribute('data-checked', 'false')
    expect(errors).toEqual([])
  })

  test('insere menção [[nome]], deduplica origens, reflete renomeação, navega e trata destino excluído', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/editor')
    await expect(page.getByTestId('node-cais-velho')).toBeVisible({ timeout: 15_000 })

    // Cria dois cartões na cena.
    await createNote(page, { x: 480, y: 120 }, 'Lucia Duval')
    await createNote(page, { x: 760, y: 120 }, 'Jason Duval')

    const luciaNode = allCanvasNodes(page).filter({ hasText: 'Lucia Duval' }).first()
    const jasonNode = allCanvasNodes(page).filter({ hasText: 'Jason Duval' }).first()
    const luciaId = (await luciaNode.getAttribute('data-testid'))!.replace('node-', '')
    const jasonId = (await jasonNode.getAttribute('data-testid'))!.replace('node-', '')

    // Abre Jason, adiciona descrição e insere [[Luc duas vezes para validar deduplicação.
    await jasonNode.click()
    await jasonNode.getByRole('button', { name: 'Adicionar descrição' }).click()
    const bodyBox = page.getByRole('textbox', { name: 'Conteúdo da nota' })
    await expect(bodyBox).toBeVisible()
    await bodyBox.click()
    await page.keyboard.type('Encontro com [[Luc')
    const menu = page.getByTestId('mention-suggestions')
    await expect(menu).toBeVisible()
    await page.getByTestId(`mention-option-${luciaId}`).click()
    await page.keyboard.type('e de novo [[Luc')
    await expect(menu).toBeVisible()
    await page.getByTestId(`mention-option-${luciaId}`).click()
    await bodyBox.press('Control+Enter')
    await expect(page.getByLabel('Título da nota')).toHaveCount(0)

    // Seção Vínculos (1) deduplicada!
    const linksSection = jasonNode.getByTestId(`card-links-${jasonId}`)
    await expect(linksSection).toContainText('Vínculos (1)')
    await expect(jasonNode.getByTestId(`mention-chip-${luciaId}`).first()).toContainText('[[Lucia Duval]]')

    // Navega pela menção.
    await jasonNode.getByTestId(`mention-chip-${luciaId}`).first().click()
    await expect(luciaNode).toHaveAttribute('data-selected', 'true')

    // Renomeia Lucia e verifica que a menção reflete o novo nome por ID estável.
    const luciaById = page.getByTestId(`node-${luciaId}`)
    await luciaById.dblclick()
    const titleInput = page.getByLabel('Título da nota')
    await titleInput.fill('Lucia Caminos')
    await titleInput.press('Control+Enter')
    await expect(jasonNode.getByTestId(`mention-chip-${luciaId}`).first()).toContainText('[[Lucia Caminos]]')

    // Exclui Lucia e confirma que a menção fica indisponível (sem redirecionar por nome).
    await luciaById.click()
    await page.getByRole('button', { name: 'Excluir nota' }).click()
    const deleteDialog = page.locator('[role="alertdialog"], [role="dialog"]')
    await expect(deleteDialog).toBeVisible()
    await deleteDialog.getByRole('button', { name: /Excluir/i }).click()
    await expect(jasonNode.getByTestId(`mention-chip-${luciaId}`).first()).toHaveAttribute('data-unavailable', 'true')

    await waitForSaved(page)
    expect(errors).toEqual([])
  })
})
