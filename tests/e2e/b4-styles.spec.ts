import { expect, test, type Locator, type Page } from '@playwright/test'

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return
    }
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`)
    }
  })
  return errors
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' })
}

function noteCard(page: Page, title: string): Locator {
  return page.locator('.nexora-note-card').filter({ hasText: title })
}

function nodeWrapper(page: Page, title: string): Locator {
  return page.locator('[data-testid^="node-"]').filter({ hasText: title })
}

async function waitForSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible({
    timeout: 10_000,
  })
}

async function startProject(page: Page, projectName: string, canvasName = 'B4') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName)
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName)
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
}

async function createNote(
  page: Page,
  title: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click()
  await page.locator('.react-flow__pane').click({ position: point })

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' })
  await expect(titleInput).toBeFocused()
  await titleInput.fill(title)
  await titleInput.press('Control+Enter')
  await expect(titleInput).toHaveCount(0)

  const wrapper = nodeWrapper(page, title)
  await expect(wrapper).toBeVisible()
  return wrapper
}

async function createShape(page: Page, point: { x: number; y: number }): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click()
  const overlay = page.getByTestId('shape-tool-overlay')
  await expect(overlay).toBeVisible({ timeout: 10_000 })
  await overlay.click({ position: point })
  const shape = page.locator('.nexora-shape-card').first()
  await expect(shape).toBeVisible({ timeout: 10_000 })
  return shape
}

async function connectNodesByClick(page: Page, source: Locator, target: Locator) {
  const connectBtn = canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true })
  await connectBtn.click()
  await expect(connectBtn).toHaveAttribute('aria-pressed', 'true')
  await source.click()
  await target.click()
  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
}

async function getBackgroundColor(locator: Locator): Promise<string> {
  return locator.evaluate((el) => getComputedStyle(el).backgroundColor)
}

test.describe('B4 — NX-02, NX-05 e Decisão 57', () => {
  test('NX-02: copia e cola estilo no mesmo tipo, rejeita tipo diferente e aplica pincel com undo', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await startProject(page, 'B4 NX02')

    const noteA = await createNote(page, 'Origem', { x: 240, y: 200 })
    const noteB = await createNote(page, 'Destino', { x: 560, y: 200 })
    const shape = await createShape(page, { x: 400, y: 460 })

    const noteBCard = noteCard(page, 'Destino')
    const initialNoteBBg = await getBackgroundColor(noteBCard)
    const initialShapeBg = await getBackgroundColor(shape)

    // Estilizar Origem no painel de propriedades
    await noteA.click()
    const props = page.getByRole('complementary', { name: 'Propriedades', exact: true })
    await expect(props).toBeVisible()

    const orangeSwatch = props.getByRole('button', { name: /#EF4E03/i }).first()
    await orangeSwatch.click()
    const noteACard = noteCard(page, 'Origem')
    await expect.poll(() => getBackgroundColor(noteACard)).not.toBe(initialNoteBBg)
    const targetBg = await getBackgroundColor(noteACard)

    // Copiar estilo de Origem e colar em Destino
    await page.getByRole('button', { name: 'Copiar estilo', exact: true }).click()
    await noteB.click()
    await page.getByRole('button', { name: 'Colar estilo', exact: true }).click()

    await expect.poll(() => getBackgroundColor(noteBCard)).toBe(targetBg)
    await expect(noteBCard).toContainText('Destino')

    // Rejeitar colagem em tipo diferente (forma)
    await shape.click()
    await page.getByRole('button', { name: 'Colar estilo', exact: true }).click()
    await expect(
      page.getByText('O estilo copiado só pode ser aplicado a cartões do mesmo tipo.'),
    ).toBeVisible()
    expect(await getBackgroundColor(shape)).toBe(initialShapeBg)

    // Desfazer colagem em Destino
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await page.keyboard.press('Control+z')
    await expect.poll(() => getBackgroundColor(noteBCard)).toBe(initialNoteBBg)

    // Pincel de estilo: ativa em Origem, aplica em Destino, cancela com Esc
    await noteA.click()
    await page.getByRole('button', { name: 'Pincel de estilo', exact: true }).click()
    await noteB.click()
    await expect.poll(() => getBackgroundColor(noteBCard)).toBe(targetBg)
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('button', { name: 'Pincel de estilo', exact: true }),
    ).toHaveCount(0)

    await waitForSaved(page)
    expect(errors).toEqual([])
  })

  test('NX-05: lote homogêneo de cartões e undo em lote (incluindo slider)', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await startProject(page, 'B4 NX05 Notas')

    const noteA = await createNote(page, 'Nota Um', { x: 240, y: 200 })
    const noteB = await createNote(page, 'Nota Dois', { x: 560, y: 200 })

    const cardA = noteCard(page, 'Nota Um')
    const cardB = noteCard(page, 'Nota Dois')
    const initialBgA = await getBackgroundColor(cardA)
    const initialBgB = await getBackgroundColor(cardB)

    // Multisseleção homogênea com Shift+Click
    await noteA.click()
    await noteB.click({ modifiers: ['Shift'] })

    const batchPanel = page.getByTestId('node-batch-panel')
    await expect(batchPanel).toBeVisible()
    await expect(batchPanel).toContainText('2 notas selecionadas')

    // Aplicar cor de preenchimento em lote
    await batchPanel.getByRole('button', { name: 'Aplicar preenchimento #EF4E03' }).click()
    await expect.poll(() => getBackgroundColor(cardA)).toBe('rgb(239, 78, 3)')
    await expect.poll(() => getBackgroundColor(cardB)).toBe('rgb(239, 78, 3)')

    // Um único Ctrl+Z restaura ambas as notas
    await page.keyboard.press('Control+z')
    await expect.poll(() => getBackgroundColor(cardA)).toBe(initialBgA)
    await expect.poll(() => getBackgroundColor(cardB)).toBe(initialBgB)

    // Slider de opacidade confirma uma única vez no fim do gesto
    const opacitySlider = batchPanel.getByRole('slider', { name: 'Opacidade do fundo' })
    await opacitySlider.focus()
    await opacitySlider.evaluate((el: HTMLInputElement) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      setter?.call(el, '70')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      setter?.call(el, '50')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    await expect.poll(() => getBackgroundColor(cardA)).toContain('0.5')
    await expect.poll(() => getBackgroundColor(cardB)).toContain('0.5')

    // Um único undo desfaz todo o gesto do slider (clicar em Desfazer evita foco no input range)
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
    await expect.poll(() => getBackgroundColor(cardA)).toBe(initialBgA)
    await expect.poll(() => getBackgroundColor(cardB)).toBe(initialBgB)

    await waitForSaved(page)
    expect(errors).toEqual([])
  })

  test('NX-05: lote de setas altera cor/direção e desfaz em operação única', async ({ page }) => {
    const errors = trackRuntimeErrors(page)
    await startProject(page, 'B4 NX05 Setas')

    const noteA = await createNote(page, 'Base', { x: 220, y: 260 })
    const noteB = await createNote(page, 'Ramo Um', { x: 560, y: 160 })
    const noteC = await createNote(page, 'Ramo Dois', { x: 560, y: 380 })

    await connectNodesByClick(page, noteA, noteB)
    await connectNodesByClick(page, noteA, noteC)

    const edges = page.locator('.react-flow__edge')
    await expect(edges).toHaveCount(2)

    const strokeOf = (index: number) =>
      edges.nth(index).locator('path.react-flow__edge-path').evaluate((el) =>
        getComputedStyle(el).stroke,
      )
    const hasStartMarker = (index: number) =>
      edges.nth(index).locator('path.react-flow__edge-path').evaluate((el) =>
        Boolean(el.getAttribute('marker-start')),
      )

    // Desselecionar após criar a última seta para ler a cor persistida, não o destaque de seleção (#EF4E03)
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await expect.poll(() => strokeOf(0)).toBe('rgb(135, 135, 131)')
    await expect.poll(() => strokeOf(1)).toBe('rgb(135, 135, 131)')
    const initialStroke0 = await strokeOf(0)
    const initialStroke1 = await strokeOf(1)

    // Selecionar as duas conexões com Shift+Click
    await edges.nth(0).locator('.react-flow__edge-interaction').click({ force: true })
    await edges
      .nth(1)
      .locator('.react-flow__edge-interaction')
      .click({ modifiers: ['Shift'], force: true })

    const batchPanel = page.getByTestId('edge-batch-panel')
    await expect(batchPanel).toBeVisible()
    await expect(batchPanel).toContainText('2 conexões selecionadas')

    // Usar cor distinta do destaque de seleção (#EF4E03) para validar o dado persistido
    await batchPanel.getByRole('button', { name: 'Aplicar cor #FFFFFF às conexões' }).click()
    await expect(
      batchPanel.getByRole('button', { name: 'Aplicar cor #FFFFFF às conexões' }),
    ).toHaveAttribute('aria-pressed', 'true')

    // Desselecionar e confirmar que ambas renderizam a nova cor persistida
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await expect.poll(() => strokeOf(0)).toBe('rgb(255, 255, 255)')
    await expect.poll(() => strokeOf(1)).toBe('rgb(255, 255, 255)')

    // Reselecionar e desfazer em operação única
    await edges.nth(0).locator('.react-flow__edge-interaction').click({ force: true })
    await edges
      .nth(1)
      .locator('.react-flow__edge-interaction')
      .click({ modifiers: ['Shift'], force: true })
    await expect(batchPanel).toBeVisible()
    await page.keyboard.press('Control+z')
    await expect(
      batchPanel.getByRole('button', { name: 'Aplicar cor #878783 às conexões' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await page.locator('.react-flow__pane').click({ position: { x: 80, y: 80 } })
    await expect.poll(() => strokeOf(0)).toBe(initialStroke0)
    await expect.poll(() => strokeOf(1)).toBe(initialStroke1)

    // Alterar direção em lote e desfazer em operação única
    await edges.nth(0).locator('.react-flow__edge-interaction').click({ force: true })
    await edges
      .nth(1)
      .locator('.react-flow__edge-interaction')
      .click({ modifiers: ['Shift'], force: true })
    await batchPanel.getByRole('button', { name: 'Ambas', exact: true }).click()
    await expect(batchPanel.getByRole('button', { name: 'Ambas', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect.poll(() => hasStartMarker(0)).toBe(true)
    await expect.poll(() => hasStartMarker(1)).toBe(true)

    await page.keyboard.press('Control+z')
    await expect(batchPanel.getByRole('button', { name: 'Ambas', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await expect.poll(() => hasStartMarker(0)).toBe(false)
    await expect.poll(() => hasStartMarker(1)).toBe(false)

    await waitForSaved(page)
    expect(errors).toEqual([])
  })

  test('Decisão 57: padrão escopado de canvas aplica só em novas notas sem mutar existentes', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await startProject(page, 'B4 Padrao Escopado')

    await createNote(page, 'Existente', { x: 240, y: 200 })
    const model = await createNote(page, 'Modelo', { x: 560, y: 200 })

    const existingCard = noteCard(page, 'Existente')
    const modelCard = noteCard(page, 'Modelo')
    const existingInitialBg = await getBackgroundColor(existingCard)

    // Alterar estilo do Modelo e definir como padrão do canvas
    await model.click()
    const props = page.getByRole('complementary', { name: 'Propriedades', exact: true })
    await expect(props).toBeVisible()
    await props.getByRole('button', { name: /#EF4E03/i }).first().click()
    await expect.poll(() => getBackgroundColor(modelCard)).toBe('rgb(239, 78, 3)')

    await props.getByRole('button', { name: 'Definir padrão (canvas)' }).click()
    await expect(props).toContainText('Padrão ativo: Canvas')

    // Nota existente não sofre mutação
    expect(await getBackgroundColor(existingCard)).toBe(existingInitialBg)

    // Nova nota nasce com o padrão do canvas
    await createNote(page, 'Nova Com Padrao', { x: 240, y: 420 })
    const newCard = noteCard(page, 'Nova Com Padrao')
    await expect.poll(() => getBackgroundColor(newCard)).toBe('rgb(239, 78, 3)')

    // Remover padrão do canvas volta para Sistema
    await model.click()
    await props.getByRole('button', { name: 'Remover padrão do canvas' }).click()
    await expect(props).toContainText('Padrão ativo: Sistema')

    // Nota criada após remover volta ao estilo do sistema
    await createNote(page, 'Nova Sistema', { x: 560, y: 420 })
    const systemCard = noteCard(page, 'Nova Sistema')
    await expect.poll(() => getBackgroundColor(systemCard)).toBe(existingInitialBg)

    // Notas criadas anteriormente permanecem intactas
    expect(await getBackgroundColor(existingCard)).toBe(existingInitialBg)
    expect(await getBackgroundColor(newCard)).toBe('rgb(239, 78, 3)')

    await waitForSaved(page)
    expect(errors).toEqual([])
  })
})
