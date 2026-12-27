import { addDescription } from './progressive-note';
import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  archipelago: 'mapa-do-arquipelago',
  port: 'porto-das-brumas',
  lighthouse: 'farol-do-norte',
  saltIsland: 'ilha-do-sal',
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
  lanternMarket: 'mercado-das-lanternas',
  lastWatch: 'a-ultima-vigilia',
  saltGroup: 'rota-do-sal',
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

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: /Navegação do projeto/i });
}

function searchInput(panel: Locator, label: RegExp): Locator {
  return panel.getByLabel(label).or(panel.getByPlaceholder(label)).first();
}

function pinButton(panel: Locator): Locator {
  return panel.getByRole('button', { name: /Fixar painel|Desafixar painel/i }).first();
}

function elementsTrigger(panel: Locator): Locator {
  return panel
    .getByRole('tab', { name: /Elementos/i })
    .or(panel.getByRole('button', { name: /Elementos/i }))
    .first();
}

function elementResult(panel: Locator, name: RegExp): Locator {
  return panel
    .locator('li button, [role="listitem"] button, [role="option"]')
    .filter({ hasText: name })
    .first();
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function openPortoDirect(page: Page) {
  await page.goto('/editor');
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function openNavPanel(page: Page): Promise<Locator> {
  const panel = navPanel(page);
  if (!(await panel.isVisible())) {
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

async function panViewport(page: Page, delta: { x: number; y: number }) {
  const toolbar = canvasToolbar(page);
  const pan = toolbar.getByRole('button', { name: 'Mover vista' });
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(760, 480);
  await page.mouse.down();
  await page.mouse.move(760 + delta.x, 480 + delta.y, { steps: 6 });
  await page.mouse.up();
  await toolbar.getByRole('button', { name: 'Selecionar' }).click();
}

async function expectInViewport(page: Page, locator: Locator) {
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await expect
    .poll(async () => {
      const box = await locator.boundingBox();
      if (!box) return false;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      return cx > 0 && cx < viewport.width && cy > 0 && cy < viewport.height;
    })
    .toBe(true);
}

async function expectPinnedState(button: Locator, pinned: boolean) {
  await expect
    .poll(async () => {
      const pressed = await button.getAttribute('aria-pressed');
      if (pressed !== null) return pressed === String(pinned);
      const label = (await button.getAttribute('aria-label')) ?? (await button.textContent()) ?? '';
      return pinned ? /Desafixar/i.test(label) : /Fixar/i.test(label);
    })
    .toBe(true);
}

async function createNoteViaToolbar(
  page: Page,
  title: string,
  body: string,
  point: { x: number; y: number } = { x: 640, y: 150 },
) {
  await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: point });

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

test.describe('F06.4 — Navegação, painel fixável, Elementos e prévia de subcanvas (Porto das Brumas)', () => {
  test('busca na árvore de canvases, fixa o painel e preserva a abertura ao navegar', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const panel = await openNavPanel(page);
    const tree = panel.getByRole('tree', { name: /Árvore de canvases/i });
    const treeSearch = searchInput(panel, /Buscar canvases/i);
    await expect(treeSearch).toBeVisible();

    // Filtra a árvore por nome e limpa a consulta
    await treeSearch.fill('Farol');
    await expect(tree.getByRole('button', { name: /Farol do Norte/i })).toBeVisible();
    await expect(tree.getByRole('button', { name: /Ilha do Sal/i })).toHaveCount(0);

    await treeSearch.fill('Atlântida');
    await expect(tree.getByRole('button', { name: /Porto das Brumas/i })).toHaveCount(0);

    await treeSearch.fill('');
    await expect(tree.getByRole('button', { name: /Ilha do Sal/i })).toBeVisible();

    // Fixar painel mantém a navegação aberta após trocar de canvas
    const pin = pinButton(panel);
    await expect(pin).toBeVisible();
    await pin.click();
    await expectPinnedState(pin, true);

    await treeSearch.fill('Farol');
    await tree.getByRole('button', { name: /Farol do Norte/i }).click();
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(panel).toBeVisible();

    // Retorna para Porto das Brumas, desafixa e recolhe com Escape
    await treeSearch.fill('');
    await tree.getByRole('button', { name: /Porto das Brumas/i }).click();
    await expect(nodeById(page, IDS.dock)).toBeVisible();
    await expect(panel).toBeVisible();

    await pin.click();
    await expectPinnedState(pin, false);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('abre Elementos, busca e localiza um grupo e um cartão fora da vista', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // Afasta a vista para que grupo e cartões saiam da área central
    await panViewport(page, { x: -520, y: -340 });

    const panel = await openNavPanel(page);
    await elementsTrigger(panel).click();

    const elementsSearch = searchInput(panel, /Buscar elementos/i);
    await expect(elementsSearch).toBeVisible();

    // Encontra e localiza o grupo Rota do sal
    await elementsSearch.fill('Rota do sal');
    const groupItem = elementResult(panel, /Rota do sal/i);
    await expect(groupItem).toBeVisible();
    await expect(elementResult(panel, /A última vigília/i)).toHaveCount(0);
    await groupItem.click();

    const saltGroup = page.getByTestId(`group-${IDS.saltGroup}`);
    await expect(saltGroup).toBeVisible();
    await expectInViewport(page, saltGroup);

    // Reabre o painel se tiver recolhido em modo sobreposto e localiza um cartão
    const reopenedPanel = await openNavPanel(page);
    if (!(await searchInput(reopenedPanel, /Buscar elementos/i).isVisible())) {
      await elementsTrigger(reopenedPanel).click();
    }
    const cardSearch = searchInput(reopenedPanel, /Buscar elementos/i);
    await cardSearch.fill('última vigília');
    const cardItem = elementResult(reopenedPanel, /A última vigília/i);
    await expect(cardItem).toBeVisible();
    await expect(elementResult(reopenedPanel, /Mercado das Lanternas/i)).toHaveCount(0);
    await cardItem.click();

    const watchCard = nodeById(page, IDS.lastWatch);
    await expect(watchCard).toBeVisible();
    await expectInViewport(page, watchCard);
    await expect(watchCard).toHaveAttribute('data-selected', 'true');

    expect(errors).toEqual([]);
  });

  test('navega pelo subcanvas Farol do Norte e atualiza a prévia derivada ao retornar', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openPortoDirect(page);

    const farolCard = nodeById(page, IDS.lighthouseCard);
    const preview = farolCard.getByTestId(`subcanvas-preview-${IDS.lighthouse}`);
    await expect(preview).toBeVisible();

    const beforeMarkup = await preview.innerHTML();
    const beforeShapes = await preview.locator('rect, ellipse, circle, [data-preview-node]').count();

    // Entra em Farol do Norte, adiciona uma nota e retorna para Porto das Brumas
    await farolCard.dblclick();
    await expect(breadcrumbNav(page).getByText('Farol do Norte')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(allCanvasNodes(page)).toHaveCount(3);

    await createNoteViaToolbar(
      page,
      'Sinal da torre',
      'Nova leitura registrada no topo do farol.',
      { x: 640, y: 140 },
    );
    await expect(allCanvasNodes(page)).toHaveCount(4);
    await waitForSaved(page);

    await breadcrumbNav(page).getByRole('button', { name: 'Porto das Brumas' }).click();
    await expect(breadcrumbNav(page).getByText('Porto das Brumas')).toHaveAttribute(
      'aria-current',
      'page',
    );

    const farolWrapper = page.locator(`.react-flow__node[data-id="${IDS.lighthouseCard}"]`);
    await expect(farolWrapper).toBeFocused();

    // Confirma atualização da prévia derivada com o novo conteúdo do subcanvas
    await expect(preview).toBeVisible();
    await expect.poll(async () => preview.innerHTML()).not.toBe(beforeMarkup);
    if (beforeShapes > 0) {
      await expect
        .poll(async () =>
          preview.locator('rect, ellipse, circle, [data-preview-node]').count(),
        )
        .toBeGreaterThan(beforeShapes);
    }

    expect(errors).toEqual([]);
  });
});
