import { addDescription } from './progressive-note';
import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  workspace: 'mar-de-vidro',
  archipelago: 'mapa-do-arquipelago',
  port: 'porto-das-brumas',
  lighthouse: 'farol-do-norte',
  saltIsland: 'ilha-do-sal',
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  saltRef: 'referencia-ilha-do-sal',
  lanternMarket: 'mercado-das-lanternas',
  lastWatch: 'a-ultima-vigilia',
  reefPassage: 'passagem-dos-recifes',
  saltGroup: 'rota-do-sal',
  signalEdge: 'sinaliza',
  watchNotebook: 'caderno-da-vigilia',
  lighthouseLens: 'lente-do-farol',
  reefSignals: 'sinais-dos-recifes',
  saltBarges: 'barcacas-do-sal',
} as const;

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

function nodeById(page: Page, id: string): Locator {
  return page.getByTestId(`node-${id}`);
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

function zoomIndicator(page: Page): Locator {
  return page.locator('.nexora-zoom-value, [data-testid="zoom-indicator"]').first();
}

function minimapToggle(page: Page): Locator {
  return page.getByRole('button', { name: /minimapa/i });
}

function insertMenu(page: Page): Locator {
  return page.getByRole('menu', { name: /Inserir no canvas/i });
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function screenPosition(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('O cartão não está renderizado.');
  return { x: box.x, y: box.y };
}

async function expectPosition(locator: Locator, expected: { x: number; y: number }) {
  await expect.poll(async () => {
    const actual = await screenPosition(locator);
    return Math.max(Math.abs(actual.x - expected.x), Math.abs(actual.y - expected.y));
  }).toBeLessThanOrEqual(1);
}

async function panPorto(page: Page, delta: { x: number; y: number }) {
  const card = nodeById(page, IDS.lighthouseCard);
  const before = await screenPosition(card);
  const toolbar = canvasToolbar(page);
  const pan = toolbar.getByRole('button', { name: 'Mover vista' });
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(620, 140);
  await page.mouse.down();
  await page.mouse.move(620 + delta.x, 140 + delta.y, { steps: 5 });
  await page.mouse.up();
  await expectPosition(card, { x: before.x + delta.x, y: before.y + delta.y });
  await toolbar.getByRole('button', { name: 'Selecionar' }).click();
}

async function openPortoFromDashboard(page: Page) {
  await page.goto('/demo');
  await expect(page.getByRole('heading', { name: 'Projetos' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Porto das Brumas' })).toBeVisible();
  await expect(page.locator('#dashboard-canvas-path')).toContainText('Mar de Vidro');
  await page.getByRole('link', { name: 'Abrir editor' }).click();
  await expect(page).toHaveURL(/\/editor|\/workspaces\/mar-de-vidro\/canvases\/porto-das-brumas/);
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function openPortoDirect(page: Page) {
  await page.goto('/editor');
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function clickPanePoint(page: Page, x: number, y: number) {
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: { x, y } });
}

async function createNoteViaToolbar(
  page: Page,
  title: string,
  body: string,
  point: { x: number; y: number } = { x: 640, y: 150 },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
  await clickPanePoint(page, point.x, point.y);

  const titleInput = page.getByLabel('Título da nota');
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await addDescription(page);

  const bodyTextbox = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await bodyTextbox.click();
  await bodyTextbox.fill(body);
  await page.keyboard.press('Control+Enter');

  await expect(titleInput).toHaveCount(0);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

async function selectSignalEdge(page: Page) {
  const label = page.getByTestId(`edge-label-${IDS.signalEdge}`);
  await expect(label).toBeVisible();
  await label.click();
  await expect(label).toHaveAttribute('data-selected', 'true');
}

async function connectNodesByClick(page: Page, source: Locator, target: Locator) {
  await canvasToolbar(page).getByRole('button', { name: 'Conectar' }).click();
  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Conectar' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await source.click();
  await target.click();

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar' }),
  ).toHaveAttribute('aria-pressed', 'true');
}

test.describe('PB-03 — Retomar Mar de Vidro e renderizar Porto das Brumas', () => {
  test('percorre Dashboard -> Porto, valida cena inicial, árvore, zoom e minimapa', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    await openPortoFromDashboard(page);

    const nav = breadcrumbNav(page);
    await expect(nav).toContainText('Mar de Vidro');
    await expect(nav).toContainText('Mapa do arquipélago');
    await expect(nav.getByText('Porto das Brumas')).toHaveAttribute('aria-current', 'page');

    // Cena de referência: 6 nós (5 cartões + 1 texto livre), 1 grupo e 4 conexões
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.getByTestId(`group-${IDS.saltGroup}`)).toContainText('Rota do sal');
    await expect(nodeById(page, IDS.saltRef)).toContainText('Ilha do Sal');
    await expect(nodeById(page, IDS.lanternMarket)).toContainText('Mercado das Lanternas');
    await expect(nodeById(page, IDS.dock)).toContainText('Cais Velho');
    await expect(nodeById(page, IDS.lighthouseCard)).toContainText('Farol do Norte');
    await expect(nodeById(page, IDS.lastWatch)).toContainText('A última vigília');
    await expect(nodeById(page, IDS.reefPassage)).toContainText('Passagem dos recifes');
    await expect(page.locator('.nexora-edge-label')).toHaveCount(1);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('sinaliza');

    // Estado inicial: Selecionar ativo, Cais Velho selecionado, painéis recolhidos
    await expect(
      canvasToolbar(page).getByRole('button', { name: 'Selecionar' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(nodeById(page, IDS.dock)).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('contextual-bar')).toBeVisible();
    await expect(navPanel(page)).toHaveCount(0);
    await expect(propertiesPanel(page)).toHaveCount(0);
    await expect(page.locator('.nexora-minimap-panel')).toHaveCount(0);

    // Painel de navegação (248px) abre/recolhe e permite navegar Mapa do arquipélago <-> Porto
    const navToggle = page.getByRole('button', { name: /Abrir painel de navegação/i });
    await navToggle.click();
    await expect(navPanel(page)).toBeVisible();
    const panelBox = await navPanel(page).boundingBox();
    expect(panelBox?.width ?? 0).toBeGreaterThanOrEqual(230);
    expect(panelBox?.width ?? 0).toBeLessThanOrEqual(268);

    const tree = page.getByRole('tree', { name: 'Árvore de canvases' });
    await expect(tree.getByRole('button', { name: 'Porto das Brumas' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await tree.getByRole('button', { name: 'Mapa do arquipélago' }).click();
    await expect(breadcrumbNav(page).getByText('Mapa do arquipélago')).toHaveAttribute(
      'aria-current',
      'page',
    );

    await tree.getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(nodeById(page, IDS.dock)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(navPanel(page)).toHaveCount(0);

    // Zoom e minimapa
    await expect(zoomIndicator(page)).toHaveText('100%');
    await page.getByRole('button', { name: /Aumentar zoom/i }).click();
    await expect(zoomIndicator(page)).not.toHaveText('100%');
    await page.getByRole('button', { name: /Diminuir zoom/i }).click();
    await expect(zoomIndicator(page)).toHaveText('100%');

    await page.getByRole('button', { name: /Aumentar zoom/i }).click();
    await page.getByRole('button', { name: /Diminuir zoom/i }).click();
    await waitForSaved(page);
    await expect(zoomIndicator(page)).toHaveText('100%');

    await minimapToggle(page).click();
    await expect(page.locator('.nexora-minimap-panel')).toBeVisible();
    await minimapToggle(page).click();
    await expect(page.locator('.nexora-minimap-panel')).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});

test.describe('PB-04 — Barra de ferramentas, teclado, menu / e responsividade', () => {
  test('opera barra, exclusividade de modos, teclado, menu / e recolhimento responsivo', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const toolbar = canvasToolbar(page);
    const buttons = toolbar.getByRole('button');
    await expect(buttons).toHaveCount(7);
    await expect(toolbar.getByRole('separator')).toHaveCount(2);

    const labels = await buttons.evaluateAll((els) =>
      els.map((el) => el.getAttribute('aria-label') ?? ''),
    );
    expect(labels[0]).toBe('Selecionar');
    expect(labels[1]).toBe('Mover vista');
    expect(labels[2]).toBe('Texto');
    expect(labels[3]).toContain('Imagem');
    expect(labels[4]).toContain('Forma');
    expect(labels[5]).toBe('Conectar');
    expect(labels[6]).toBe('Mais');

    // Exclusividade entre Selecionar e Mover vista
    const selectBtn = toolbar.getByRole('button', { name: 'Selecionar' });
    const panBtn = toolbar.getByRole('button', { name: 'Mover vista' });
    const moreBtn = toolbar.getByRole('button', { name: 'Mais' });

    await panBtn.click();
    await expect(panBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'false');

    // Mais abre sem trocar o modo e Esc devolve foco a Mais
    await moreBtn.click();
    const moreMenu = page.getByRole('menu', { name: 'Mais ferramentas' });
    await expect(moreMenu).toBeVisible();
    await expect(panBtn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(moreMenu).toHaveCount(0);
    await expect(moreBtn).toBeFocused();

    // Teclado na toolbar: Home, ArrowRight, End, Enter
    await page.keyboard.press('Home');
    await expect(selectBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(selectBtn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(panBtn).toBeFocused();
    await page.keyboard.press('End');
    await expect(moreBtn).toBeFocused();

    // Menu Inserir no canvas via / com quadro em foco
    await clickPanePoint(page, 680, 140);
    await page.keyboard.press('/');
    await expect(insertMenu(page)).toBeVisible();
    await expect(insertMenu(page).getByRole('menuitem', { name: /Texto/i })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(insertMenu(page)).toHaveCount(0);

    // 640x720: zoom, barra e minimapa sem sobreposição
    await page.setViewportSize({ width: 640, height: 720 });
    const zoomBox = await page.locator('.nexora-zoom-controls').boundingBox();
    const toolbarBox = await toolbar.boundingBox();
    const minimapBox = await minimapToggle(page).boundingBox();
    expect(zoomBox && toolbarBox && minimapBox).toBeTruthy();
    if (zoomBox && toolbarBox && minimapBox) {
      const overlaps = (
        a: { x: number; y: number; width: number; height: number },
        b: { x: number; y: number; width: number; height: number },
      ) =>
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      expect(overlaps(zoomBox, toolbarBox)).toBe(false);
      expect(overlaps(toolbarBox, minimapBox)).toBe(false);
      expect(overlaps(zoomBox, minimapBox)).toBe(false);
    }

    // Recolhimento progressivo em Mais: Forma -> Imagem
    await page.setViewportSize({ width: 420, height: 720 });
    await expect(toolbar.getByRole('button')).toHaveCount(5);
    await toolbar.getByRole('button', { name: 'Mais' }).click();
    const collapsedItems = page.getByRole('menu', { name: 'Mais ferramentas' }).getByRole('menuitem');
    await expect(collapsedItems.filter({ hasText: 'Imagem' })).toBeVisible();
    await expect(collapsedItems.filter({ hasText: 'Vídeo' })).toHaveCount(0);
    await expect(collapsedItems.filter({ hasText: 'Forma' })).toBeVisible();
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });
});

test('PB-05 edita nota existente sem cortar conteúdo e ilumina somente a grade', async ({ page }) => {
  await openPortoDirect(page);
  await page.mouse.move(720, 720);
  await expect(page.locator('.nexora-board-bloom')).toHaveAttribute('data-visible', 'true');
  const note = nodeById(page, IDS.lanternMarket);
  const initial = await note.boundingBox();
  await note.dblclick();
  await expect(page.getByLabel('Título da nota')).toHaveValue('Mercado das Lanternas');
  const body = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await expect(body).toContainText('Ao cair da tarde');
  const text = 'A última luz do porto. '.repeat(14).trim();
  await body.fill(text);
  await body.press('Control+Enter');
  await expect(note).toContainText(text);
  await expect.poll(async () => (await note.boundingBox())!.height).toBeGreaterThan(initial!.height);
  await waitForSaved(page);
  await page.reload();
  await expect(note).toContainText(text);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.nexora-board-bloom')).toBeHidden();
});

test.describe('PB-05 — Escrever Sinal na neblina no próprio quadro', () => {
  test('cria nota pela barra e por /, aplica formatação, cancela rascunho/edição e persiste', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // 1. Cancelamento de rascunho vazio via Esc não cria nota
    await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
    await clickPanePoint(page, 640, 140);
    await expect(page.getByLabel('Título da nota')).toBeFocused();
    await expect(page.getByRole('toolbar', { name: 'Formatação do título' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(
      canvasToolbar(page).getByRole('button', { name: 'Selecionar' }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Cria a nota pela barra e confirma o texto formatado.
    await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
    await clickPanePoint(page, 640, 140);
    const titleInput = page.getByLabel('Título da nota');
    await titleInput.fill('Sinal na neblina');
    await addDescription(page);
    const bodyBox = page.getByRole('textbox', { name: 'Conteúdo da nota' });
    await bodyBox.click();
    await page.keyboard.type('Três clarões antes da maré alta.');
    await page.keyboard.press('Control+A');
    await expect(insertMenu(page)).toHaveCount(0);

    // Aplica negrito mantendo o editor aberto
    await page.getByRole('button', { name: 'Negrito' }).click();
    await expect(titleInput).toBeVisible();
    await expect(bodyBox.locator('strong')).toHaveText('Três clarões antes da maré alta.');
    await page.keyboard.press('Control+Enter');

    await expect(allCanvasNodes(page)).toHaveCount(7);
    const createdNote = allCanvasNodes(page).filter({ hasText: 'Sinal na neblina' });
    await expect(createdNote).toHaveCount(1);
    await expect(createdNote).toContainText('Três clarões antes da maré alta.');
    await expect(createdNote.locator('strong')).toHaveText('Três clarões antes da maré alta.');

    // 3. Editar nota existente e cancelar com Esc preserva valor anterior
    await createdNote.dblclick();
    await expect(page.getByLabel('Título da nota')).toBeVisible();
    await page.getByLabel('Título da nota').fill('Alteração descartada');
    await page.keyboard.press('Escape');
    await expect(createdNote).toContainText('Sinal na neblina');
    await expect(page.getByText('Alteração descartada')).toHaveCount(0);

    // 4. Alternar para Texto livre e voltar sem perda
    await createdNote.click();
    await page.getByRole('button', { name: 'Alternar para Texto livre' }).click();
    await expect(createdNote).toHaveClass(/nexora-free-card/);
    await expect(createdNote).toContainText('Sinal na neblina');
    await page.getByRole('button', { name: 'Alternar para Nota estruturada' }).click();
    await expect(createdNote).toHaveClass(/nexora-note-card/);

    // A barra digitada durante a edição pertence à nota.
    await clickPanePoint(page, 480, 140);
    await page.keyboard.press('/');
    await insertMenu(page).getByRole('menuitem', { name: /Texto/i }).click();
    await expect(page.getByLabel('Título da nota')).toBeFocused();
    await page.getByLabel('Título da nota').fill('Temporária');
    await addDescription(page);
    const draftBody = page.getByRole('textbox', { name: 'Conteúdo da nota' });
    await draftBody.click();
    await page.keyboard.type('Parte / outra parte');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Nova linha');
    await expect(draftBody.locator('p')).toHaveText(['Parte / outra parte', 'Nova linha']);
    await expect(insertMenu(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Parte / outra parte')).toHaveCount(0);
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(7);

    // 6. Recarregar preserva conteúdo confirmado
    await waitForSaved(page);
    await page.reload();
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(page.getByRole('heading', { name: 'Sinal na neblina' })).toBeVisible();
    await expect(page.getByText('Três clarões antes da maré alta.')).toBeVisible();
    await expect(createdNote.locator('strong')).toHaveText('Três clarões antes da maré alta.');

    expect(errors).toEqual([]);
  });
});

test.describe('PB-06 — Criar e editar conexões', () => {
  test('cria 5ª conexão, bloqueia duplicata/auto-ligação, edita sinaliza e exclui 5ª ligação', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await createNoteViaToolbar(
      page,
      'Sinal na neblina',
      'Três clarões antes da maré alta.',
      { x: 640, y: 120 },
    );
    const signalNote = allCanvasNodes(page).filter({ hasText: 'Sinal na neblina' });

    // Cancelar ligação com Esc não altera contagem
    await canvasToolbar(page).getByRole('button', { name: 'Conectar' }).click();
    await signalNote.click();
    await page.keyboard.press('Escape');
    await expect(allCanvasEdges(page)).toHaveCount(4);

    // Origem igual ao destino não cria conexão
    await canvasToolbar(page).getByRole('button', { name: 'Conectar' }).click();
    await signalNote.click();
    await signalNote.click();
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await page.keyboard.press('Escape');

    // Repetir Cais Velho -> Farol do Norte seleciona sinaliza sem duplicar
    await connectNodesByClick(page, nodeById(page, IDS.dock), nodeById(page, IDS.lighthouseCard));
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveAttribute(
      'data-selected',
      'true',
    );

    // Cria 5ª conexão: Sinal na neblina -> Cais Velho
    await connectNodesByClick(page, signalNote, nodeById(page, IDS.dock));
    await expect(allCanvasEdges(page)).toHaveCount(5);

    // Excluir a 5ª conexão preserva ambos os cartões
    await expect(propertiesPanel(page)).toBeVisible();
    await propertiesPanel(page).getByRole('button', { name: 'Excluir conexão' }).click();
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(signalNote).toBeVisible();
    await expect(nodeById(page, IDS.dock)).toBeVisible();

    // Seleciona "sinaliza" e edita propriedades (rótulo, direção, trajetos e cor)
    await selectSignalEdge(page);
    const panel = propertiesPanel(page);
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Cais Velho');
    await expect(panel).toContainText('Farol do Norte');
    await expect(panel.getByLabel('Código hexadecimal da cor')).toHaveValue('#878783');
    const labelInput = panel.getByLabel('Rótulo', { exact: true });
    await labelInput.fill('orienta');
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('orienta');
    const colorInput = panel.getByLabel('Código hexadecimal da cor');
    await colorInput.fill('#5A81B3');
    await colorInput.press('Tab');

    await panel.getByRole('radio', { name: 'Seta para o destino' }).click();
    await panel.getByRole('radio', { name: 'Seta para a origem' }).click();
    const signal = page.locator(`path[id="${IDS.signalEdge}"]`);
    await expect(signal).toHaveAttribute('marker-start', /nexora-arrow/);
    await expect(signal).not.toHaveAttribute('marker-end', /nexora-arrow/);
    await panel.getByRole('radio', { name: 'Seta para o destino' }).click();
    const geometries = new Set<string>();
    for (const path of ['Ortogonal arredondado', 'Ortogonal reto', 'Reta', 'Bézier']) {
      await panel.getByRole('radio', { name: path }).click();
      const geometry = await page.locator(`path[id="${IDS.signalEdge}"]`).getAttribute('d');
      expect(geometry).toBeTruthy();
      geometries.add(geometry!);
      await expect(labelInput).toHaveValue('orienta');
      await expect(colorInput).toHaveValue('#5A81B3');
      await expect(panel.getByRole('radio', { name: 'Seta para o destino' })).toHaveAttribute('aria-checked', 'true');
    }
    expect(geometries.size).toBe(4);
    await expect(panel.getByRole('radio', { name: 'Bézier' })).toHaveAttribute('aria-checked', 'true');

    await panel.getByRole('button', { name: 'Fechar propriedades' }).click();
    await expect(panel).toHaveCount(0);

    // Reabrir confirma conservação
    await selectSignalEdge(page);
    await expect(panel.getByLabel('Rótulo', { exact: true })).toHaveValue('orienta');
    await expect(panel.getByLabel('Código hexadecimal da cor')).toHaveValue('#5A81B3');
    await expect(panel.getByRole('radio', { name: 'Seta para o destino' })).toHaveAttribute('aria-checked', 'true');
    await expect(propertiesPanel(page).getByRole('radio', { name: 'Bézier' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    expect(errors).toEqual([]);
  });
});

test.describe('PB-07 — Entrar no Farol do Norte e voltar ao mesmo enquadramento', () => {
  test('abre Farol do Norte, restaura zoom e posição do cartão ao voltar e abre Ilha do Sal', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPortoDirect(page);

    await panPorto(page, { x: 64, y: 40 });
    await page.getByRole('button', { name: /Aumentar zoom/i }).click();
    await expect(zoomIndicator(page)).toHaveText('110%');
    await waitForSaved(page);

    const farolCard = nodeById(page, IDS.lighthouseCard);
    const positionBefore = await screenPosition(farolCard);

    await farolCard.click();
    await expect(farolCard).toHaveAttribute('data-selected', 'true');
    await expect(breadcrumbNav(page).getByText('Porto das Brumas')).toHaveAttribute('aria-current', 'page');
    await farolCard.dblclick();
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(allCanvasNodes(page)).toHaveCount(3);
    await expect(nodeById(page, IDS.watchNotebook)).toContainText('Diário do faroleiro');
    await expect(nodeById(page, IDS.lighthouseLens)).toContainText('Lanterna do farol');
    await expect(nodeById(page, IDS.reefSignals)).toContainText('Escadaria dos recifes');
    await expect(nodeById(page, IDS.dock)).toHaveCount(0);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveCount(0);

    await expect(zoomIndicator(page)).toHaveText('100%');
    await page.getByRole('button', { name: /Diminuir zoom/i }).click();
    await expect(zoomIndicator(page)).toHaveText('90%');
    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();

    await expect(breadcrumbNav(page).getByText('Porto das Brumas')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(zoomIndicator(page)).toHaveText('110%');
    await expectPosition(farolCard, positionBefore);
    const farolWrapper = page.locator(`.react-flow__node[data-id="${IDS.lighthouseCard}"]`);
    await expect(farolWrapper).toBeFocused();
    await farolWrapper.press('Enter');
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute('aria-current', 'page');
    await expect(zoomIndicator(page)).toHaveText('90%');
    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(farolWrapper).toBeFocused();
    await expectPosition(farolCard, positionBefore);

    // Referência Ilha do Sal preserva sua hierarquia (filho de Mapa do arquipélago)
    await nodeById(page, IDS.saltRef).dblclick();
    await expect(breadcrumbNav(page).getByText('Ilha do Sal')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(breadcrumbNav(page)).toContainText('Mapa do arquipélago');
    await expect(breadcrumbNav(page)).not.toContainText('Porto das Brumas');
    await expect(nodeById(page, IDS.saltBarges)).toContainText('Barcaças de sal');

    expect(errors).toEqual([]);
  });
});

test.describe('PB-08 — Histórico (Desfazer/Refazer) e flush na troca de canvas', () => {
  test('arrastar o Farol move a ligação em uma etapa e a roda altera apenas a câmera', async ({ page }) => {
    await openPortoDirect(page);
    const card = nodeById(page, IDS.lighthouseCard);
    const edge = page.locator(`path[id="${IDS.signalEdge}"]`);
    const undo = page.getByRole('button', { name: 'Desfazer' });
    const snap = page.getByTestId('snap-toggle');
    await snap.click();
    await expect(snap).toHaveAttribute('aria-pressed', 'false');
    const initial = await screenPosition(card);
    const path = await edge.getAttribute('d');
    await page.mouse.move(initial.x + 100, initial.y + 70);
    await page.mouse.down();
    // O React Flow inicia o arraste ao ultrapassar o limiar do ponteiro.
    await page.mouse.move(initial.x + 104, initial.y + 70);
    const origin = await screenPosition(card);
    await page.mouse.move(initial.x + 129, initial.y + 90, { steps: 6 });
    await expectPosition(card, { x: origin.x + 25, y: origin.y + 20 });
    await expect.poll(() => edge.getAttribute('d')).not.toBe(path);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await page.mouse.move(initial.x + 154, initial.y + 110, { steps: 6 });
    await page.mouse.up();
    await expectPosition(card, { x: origin.x + 50, y: origin.y + 40 });
    await expect.poll(() => edge.getAttribute('d')).not.toBe(path);
    await undo.click();
    await expectPosition(card, initial);
    await expect.poll(() => edge.getAttribute('d')).toBe(path);
    await expect(undo).toBeDisabled();
    await page.mouse.move(720, 740);
    await page.mouse.wheel(0, -120);
    await expect(zoomIndicator(page)).not.toHaveText('100%');
    await waitForSaved(page);
    await expect(undo).toBeDisabled();
  });

  test('desfaz e refaz ligação e nota; troca imediata para Farol preserva nota apenas em Porto', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await createNoteViaToolbar(
      page,
      'Sinal na neblina',
      'Três clarões antes da maré alta.',
      { x: 640, y: 120 },
    );
    const signalNote = allCanvasNodes(page).filter({ hasText: 'Sinal na neblina' });
    await connectNodesByClick(page, signalNote, nodeById(page, IDS.dock));
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(5);

    const undoBtn = page.getByRole('button', { name: 'Desfazer' });
    const redoBtn = page.getByRole('button', { name: 'Refazer' });

    // A nota progressiva registra título e descrição em operações próprias.
    await undoBtn.click();
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(allCanvasNodes(page)).toHaveCount(7);

    await undoBtn.click();
    await expect(signalNote).toHaveAttribute('data-description-state', 'absent');
    await undoBtn.click();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);

    await redoBtn.click();
    await expect(signalNote).toHaveAttribute('data-description-state', 'absent');
    await redoBtn.click();
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await redoBtn.click();
    await expect(allCanvasEdges(page)).toHaveCount(5);

    // Abre Farol imediatamente após alteração, volta, aguarda salvo e recarrega
    await nodeById(page, IDS.lighthouseCard).dblclick();
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(allCanvasNodes(page)).toHaveCount(3);
    await expect(page.getByText('Sinal na neblina')).toHaveCount(0);

    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(breadcrumbNav(page).getByText('Porto das Brumas')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await waitForSaved(page);
    await page.reload();

    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(5);
    await expect(page.getByRole('heading', { name: 'Sinal na neblina' })).toHaveCount(1);

    expect(errors).toEqual([]);
  });
});

test.describe('PB-09 — Circuito completo, teclado e capturas de referência', () => {
  test('executa o percurso completo de Porto das Brumas e confirma persistência após reload', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    // Dashboard -> Porto
    await openPortoFromDashboard(page);

    // Cria "Sinal na neblina"
    await createNoteViaToolbar(
      page,
      'Sinal na neblina',
      'Três clarões antes da maré alta.',
      { x: 640, y: 120 },
    );
    const signalNote = allCanvasNodes(page).filter({ hasText: 'Sinal na neblina' });

    // Liga nota ao Cais Velho
    await connectNodesByClick(page, signalNote, nodeById(page, IDS.dock));
    await expect(allCanvasEdges(page)).toHaveCount(5);

    // Altera "sinaliza" para Bézier
    await selectSignalEdge(page);
    await propertiesPanel(page).getByRole('radio', { name: 'Bézier' }).click();
    await propertiesPanel(page).getByRole('button', { name: 'Fechar propriedades' }).click();

    // Ajusta zoom, visita Farol do Norte e volta
    await page.getByRole('button', { name: /Aumentar zoom/i }).click();
    await expect(zoomIndicator(page)).toHaveText('110%');
    const expectedZoom = (await zoomIndicator(page).textContent())?.trim();
    await nodeById(page, IDS.lighthouseCard).dblclick();
    await expect(allCanvasNodes(page)).toHaveCount(3);

    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(zoomIndicator(page)).toHaveText(expectedZoom ?? '');
    await waitForSaved(page);

    // Reload e verificação final
    await page.reload();
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(5);
    await expect(page.locator('.nexora-edge-label')).toHaveCount(1);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('sinaliza');
    await expect(zoomIndicator(page)).toHaveText(expectedZoom ?? '');

    await selectSignalEdge(page);
    await expect(propertiesPanel(page).getByRole('radio', { name: 'Bézier' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    expect(errors).toEqual([]);
  });

  test('executa criação e cancelamento por teclado sem poluir histórico', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // Ativa Texto pelo teclado e insere no centro com Enter, depois cancela com Esc
    const toolbar = canvasToolbar(page);
    await toolbar.getByRole('button', { name: 'Selecionar' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(toolbar.getByRole('button', { name: 'Texto' })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Título da nota')).toBeFocused();
    await page.keyboard.press('Escape');

    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeDisabled();

    // Ativa Conectar pelo teclado e cancela com Esc
    await toolbar.getByRole('button', { name: 'Conectar' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeDisabled();

    expect(errors).toEqual([]);
  });

  test('gera capturas de referência em 1440x900, 1920x1080 e barra compacta em 640x720', async ({
    page,
  }, testInfo) => {
    const errors = trackRuntimeErrors(page);

    for (const viewport of [
      { width: 1440, height: 900, tag: '1440x900' },
      { width: 1920, height: 1080, tag: '1920x1080' },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openPortoDirect(page);

      // 1. Cena inicial
      await page.screenshot({
        path: testInfo.outputPath(`pb09-cena-inicial-${viewport.tag}.png`),
      });

      // 2. O painel preserva os dois extremos visíveis e devolve a câmera ao fechar.
      const farol = nodeById(page, IDS.lighthouseCard);
      const initialBox = await farol.boundingBox();
      await selectSignalEdge(page);
      await expect(propertiesPanel(page)).toBeVisible();
      const panelBox = await propertiesPanel(page).boundingBox();
      for (const item of [farol, nodeById(page, IDS.dock), page.getByTestId(`edge-label-${IDS.signalEdge}`)]) {
        const box = await item.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(panelBox!.x);
      }
      await page.screenshot({
        path: testInfo.outputPath(`pb09-conexao-sinaliza-${viewport.tag}.png`),
      });
      await propertiesPanel(page).getByRole('button', { name: 'Fechar propriedades' }).click();
      await expect.poll(() => farol.boundingBox()).toEqual(initialBox);

      // 3. Nota em edição
      await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
      await clickPanePoint(page, Math.round(viewport.width * 0.48), 140);
      await page.getByLabel('Título da nota').fill('Sinal na neblina');
      await page.screenshot({
        path: testInfo.outputPath(`pb09-nota-edicao-${viewport.tag}.png`),
      });
      await page.keyboard.press('Escape');

      // 4. Subcanvas aberto (Farol do Norte)
      await nodeById(page, IDS.lighthouseCard).dblclick();
      await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.screenshot({
        path: testInfo.outputPath(`pb09-farol-aberto-${viewport.tag}.png`),
      });
    }

    // 5. Barra compacta em 640x720
    await page.setViewportSize({ width: 640, height: 720 });
    await openPortoDirect(page);
    await page.screenshot({
      path: testInfo.outputPath('pb09-barra-compacta-640x720.png'),
    });

    expect(errors).toEqual([]);
  });
});

test.describe('PB-10 — Modal Criar subcanvas', () => {
  test('valida diálogo acessível, cancelamento, criação de Armazém da Maré, reload e abertura', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const openSubcanvasModal = async () => {
      await canvasToolbar(page).getByRole('button', { name: 'Mais' }).click();
      await page.getByRole('menuitem', { name: 'Criar subcanvas' }).click();
      await clickPanePoint(page, 640, 140);
      const dialog = page.getByRole('dialog', { name: 'Criar subcanvas' });
      await expect(dialog).toBeVisible();
      return dialog;
    };

    // Verifica geometria (~440px), pai, foco inicial, validação em branco e cancelamento por Esc
    const dialog = await openSubcanvasModal();
    const box = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(400);
    expect(box?.width ?? 0).toBeLessThanOrEqual(480);
    await expect(dialog).toContainText('Porto das Brumas');

    const nameInput = dialog.getByLabel('Nome');
    const submitBtn = dialog.getByRole('button', { name: 'Criar subcanvas' });
    await expect(nameInput).toBeFocused();
    await expect(submitBtn).toBeDisabled();

    // Tab permanece no diálogo
    await page.keyboard.press('Tab');
    await expect(
      dialog.evaluate((el) => el.contains(document.activeElement)),
    ).resolves.toBe(true);

    // Cancelar por Esc não altera dados
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(6);

    // Cria "Armazém da Maré"
    const confirmDialog = await openSubcanvasModal();
    await confirmDialog.getByLabel('Nome').fill('Armazém da Maré');
    await expect(
      confirmDialog.getByRole('button', { name: 'Criar subcanvas' }),
    ).toBeEnabled();
    await confirmDialog.getByRole('button', { name: 'Criar subcanvas' }).click();
    await expect(confirmDialog).toHaveCount(0);

    await expect(allCanvasNodes(page)).toHaveCount(7);
    const createdCard = allCanvasNodes(page).filter({ hasText: 'Armazém da Maré' });
    await expect(createdCard).toHaveCount(1);
    await expect(createdCard).toHaveClass(/nexora-subcanvas-card/);

    // Reload preserva o subcanvas e seu cartão, e permite abrir
    await waitForSaved(page);
    await page.reload();
    const persistedCard = allCanvasNodes(page).filter({ hasText: 'Armazém da Maré' });
    await expect(persistedCard).toBeVisible();
    const persistedWrapper = page.locator('.react-flow__node').filter({ has: persistedCard });
    await persistedWrapper.focus();
    await expect(persistedWrapper).toBeFocused();
    await persistedWrapper.press('Enter');
    await expect(breadcrumbNav(page).getByText('Armazém da Maré')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(breadcrumbNav(page)).toContainText('Porto das Brumas');

    expect(errors).toEqual([]);
  });
});

test.describe('PB-11 — Modal Vincular canvas existente', () => {
  test('busca e vincula Mapa do arquipélago, valida cancelamento, remoção com confirmação e desfazer', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);
    const tree = page.getByRole('tree', { name: 'Árvore de canvases' });
    const navToggle = page.getByRole('button', { name: /Abrir painel de navegação/i });
    await navToggle.click();
    await expect(tree).toBeVisible();
    const canvasEntries = tree.getByRole('button');
    const canvasCount = await canvasEntries.count();
    expect(canvasCount).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(tree).toHaveCount(0);

    const openLinkModal = async () => {
      await canvasToolbar(page).getByRole('button', { name: 'Mais' }).click();
      await page.getByRole('menuitem', { name: 'Vincular canvas' }).click();
      await clickPanePoint(page, 640, 140);
      const dialog = page.getByRole('dialog', { name: 'Vincular canvas' });
      await expect(dialog).toBeVisible();
      return dialog;
    };

    // Cancelamento preserva contagem
    const cancelDialog = await openLinkModal();
    await expect(
      cancelDialog.getByRole('button', { name: 'Adicionar vínculo' }),
    ).toBeDisabled();
    await cancelDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(cancelDialog).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(6);

    // Busca e vincula "Mapa do arquipélago"
    const dialog = await openLinkModal();
    const searchInput = dialog.getByLabel('Buscar canvas');
    await expect(searchInput).toBeFocused();
    await searchInput.fill('arquipelago');

    const listbox = dialog.getByRole('listbox', { name: 'Canvases disponíveis' });
    const option = listbox.getByRole('option', { name: /^Mapa do arquipélago/i });
    await expect(option).toBeVisible();
    await option.click();
    await expect(option).toHaveAttribute('aria-selected', 'true');

    const addBtn = dialog.getByRole('button', { name: 'Adicionar vínculo' });
    await expect(addBtn).toBeEnabled();
    await addBtn.click();
    await expect(dialog).toHaveCount(0);

    // Cartão tracejado de referência inserido sem alterar quantidade de canvases na árvore
    await expect(allCanvasNodes(page)).toHaveCount(7);
    const refCard = allCanvasNodes(page).filter({ hasText: 'Mapa do arquipélago' });
    await expect(refCard).toHaveCount(1);
    await expect(refCard).toHaveClass(/nexora-reference-card/);

    // Abre destino pela referência e volta a Porto
    await refCard.dblclick();
    await expect(breadcrumbNav(page).getByText('Mapa do arquipélago')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await navToggle.click();
    await expect(canvasEntries).toHaveCount(canvasCount);
    await tree.getByRole('button', { name: 'Porto das Brumas' }).click();
    await page.keyboard.press('Escape');

    const persistedRef = allCanvasNodes(page).filter({ hasText: 'Mapa do arquipélago' });
    await expect(persistedRef).toBeVisible();
    await connectNodesByClick(page, persistedRef, nodeById(page, IDS.dock));
    await expect(allCanvasEdges(page)).toHaveCount(5);
    const referenceId = (await persistedRef.getAttribute('data-testid'))?.slice('node-'.length);
    expect(referenceId).toBeTruthy();
    const beforeEdgeIds = await allCanvasEdges(page).evaluateAll((edges) => edges.map((edge) => edge.getAttribute('data-id')));
    await persistedRef.click();
    await page.getByRole('button', { name: 'Remover vínculo' }).click();

    const confirmDialog = page.locator('[role="dialog"], [role="alertdialog"]').last();
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: /Remover vínculo|Remover|Confirmar/i }).click();
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(persistedRef).toHaveCount(0);
    await expect(nodeById(page, IDS.dock)).toBeVisible();

    // Desfazer restaura o vínculo e persiste após reload
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(allCanvasEdges(page)).toHaveCount(5);
    await waitForSaved(page);
    await page.reload();
    await expect(allCanvasNodes(page)).toHaveCount(7);
    await expect(persistedRef).toHaveAttribute('data-testid', `node-${referenceId}`);
    await expect(allCanvasEdges(page)).toHaveCount(5);
    const restoredEdgeIds = await allCanvasEdges(page).evaluateAll((edges) => edges.map((edge) => edge.getAttribute('data-id')));
    expect(restoredEdgeIds.sort()).toEqual(beforeEdgeIds.sort());

    expect(errors).toEqual([]);
  });
});

test('Dashboard acompanha o último canvas aberto e retoma o filho', async ({ page }, info) => {
  await page.goto('/demo');
  const porto = page.getByRole('img', { name: 'Prévia de Porto das Brumas' });
  await expect(porto.locator('path')).toHaveCount(4);
  await expect(porto.locator('image')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('dashboard-porto.png') });
  await page.getByRole('link', { name: 'Abrir editor' }).click();
  await nodeById(page, IDS.lighthouseCard).dblclick();
  await expect(nodeById(page, IDS.lighthouseLens)).toBeVisible();
  await page.goto('/demo');
  const farol = page.getByRole('img', { name: 'Prévia de Farol do Norte' });
  await expect(farol.locator('path')).toHaveCount(2);
  await expect(farol.locator('image')).toHaveCount(0);
  await page.setViewportSize({width:640,height:720});
  await page.screenshot({ path: info.outputPath('dashboard-farol.png'), fullPage: true });
  await page.getByRole('link', { name: 'Abrir editor' }).click();
  await expect(nodeById(page, IDS.lighthouseLens)).toBeVisible();
});
