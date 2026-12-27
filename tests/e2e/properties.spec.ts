import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lanternMarket: 'mercado-das-lanternas',
} as const;

const LANTERN_TITLE = 'Mercado das Lanternas';
const LANTERN_BODY =
  'Ao cair da tarde, os mercadores acendem uma lanterna para cada barco que ainda não voltou.';

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type CardVisuals = {
  backgroundColor: string;
  borderColor: string;
  borderStyle: string;
  borderWidth: number;
  cardOpacity: number;
  titleOpacity: number;
  bodyOpacity: number;
  isFreeCard: boolean;
};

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

function flowNodeById(page: Page, id: string): Locator {
  return page.locator(`.react-flow__node[data-id="${id}"]`);
}

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function openPortoDirect(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/editor');
  await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('O elemento não está visível ou não possui caixa delimitadora.');
  }
  return box;
}

async function selectNote(page: Page, nodeId: string): Promise<Locator> {
  const note = nodeById(page, nodeId);
  await expect(note).toBeVisible();
  await note.click({ position: { x: 48, y: 24 } });
  await expect(note).toHaveAttribute('data-selected', 'true');
  return note;
}

async function openPropertiesForNote(page: Page, nodeId: string): Promise<Locator> {
  await selectNote(page, nodeId);
  const panel = propertiesPanel(page);
  await expect(panel).toBeVisible();
  return panel;
}

function parseAlpha(cssColor: string): number {
  const normalized = cssColor.trim().toLowerCase();
  if (normalized === 'transparent') {
    return 0;
  }

  const slashMatch = normalized.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (slashMatch) {
    const value = Number.parseFloat(slashMatch[1]);
    return slashMatch[2] === '%' ? value / 100 : value;
  }

  const rgbaMatch = normalized.match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/);
  if (rgbaMatch) {
    return Number.parseFloat(rgbaMatch[1]);
  }

  if (normalized.startsWith('rgb(') || normalized.startsWith('color(')) {
    return 1;
  }

  return 1;
}

async function readCardVisuals(note: Locator): Promise<CardVisuals> {
  return note.evaluate((el) => {
    const cardStyle = window.getComputedStyle(el);
    const frameStyle = el.getAttribute('data-selected') === 'true'
      ? window.getComputedStyle(el, '::before')
      : cardStyle;
    const titleEl = el.querySelector('.nexora-note-title, h3');
    const bodyEl = el.querySelector('.nexora-note-body');

    return {
      backgroundColor: cardStyle.backgroundColor,
      borderColor: frameStyle.borderTopColor,
      borderStyle: frameStyle.borderTopStyle,
      borderWidth: Number.parseFloat(frameStyle.borderTopWidth) || 0,
      cardOpacity: Number.parseFloat(cardStyle.opacity),
      titleOpacity: titleEl ? Number.parseFloat(window.getComputedStyle(titleEl).opacity) : 1,
      bodyOpacity: bodyEl ? Number.parseFloat(window.getComputedStyle(bodyEl).opacity) : 1,
      isFreeCard: el.classList.contains('nexora-free-card'),
    };
  });
}

async function setColorField(panel: Locator, label: string, hex: string) {
  const input = panel.getByLabel(label).first();
  await expect(input).toBeVisible();
  await input.fill(hex.toLowerCase());
}

async function setFillOpacity(panel: Locator, percent: 0 | 50 | 100) {
  const input = panel.getByLabel('Opacidade do preenchimento').first();
  await expect(input).toBeVisible();
  const maxAttr = await input.getAttribute('max');
  const max = maxAttr ? Number.parseFloat(maxAttr) : 100;
  const value = Number.isFinite(max) && max <= 1 ? String(percent / 100) : String(percent);
  await input.fill(value);
}

async function applyIfEnabled(panel: Locator) {
  const applyButton = panel.getByRole('button', { name: 'Aplicar' });
  await expect(applyButton).toBeVisible();
  if (await applyButton.isEnabled()) {
    await applyButton.click();
  }
}

async function expectFillAlpha(note: Locator, expectedPercent: 0 | 50 | 100) {
  await expect(async () => {
    const visuals = await readCardVisuals(note);
    const alpha = parseAlpha(visuals.backgroundColor);

    if (expectedPercent === 0) {
      expect(alpha).toBeLessThanOrEqual(0.05);
    } else if (expectedPercent === 50) {
      expect(alpha).toBeGreaterThanOrEqual(0.4);
      expect(alpha).toBeLessThanOrEqual(0.6);
    } else {
      expect(alpha).toBeGreaterThanOrEqual(0.95);
    }
  }).toPass({ timeout: 5_000 });
}

async function expectTextAndBorderVisible(note: Locator, expectedTitle: string, expectedBody: string) {
  await expect(note).toContainText(expectedTitle);
  await expect(note).toContainText(expectedBody);

  await expect(async () => {
    const visuals = await readCardVisuals(note);
    expect(visuals.isFreeCard).toBe(false);
    expect(visuals.cardOpacity).toBeGreaterThanOrEqual(0.95);
    expect(visuals.titleOpacity).toBeGreaterThanOrEqual(0.95);
    expect(visuals.bodyOpacity).toBeGreaterThanOrEqual(0.95);
    expect(visuals.borderStyle).not.toBe('none');
    expect(visuals.borderWidth).toBeGreaterThan(0);
    expect(parseAlpha(visuals.borderColor)).toBeGreaterThanOrEqual(0.85);
  }).toPass({ timeout: 5_000 });
}

test.describe('F04.1–F04.2 — Propriedades e opacidade de preenchimento de nota', () => {
  test('redimensiona pela lateral e permite desativar a abertura automática de Propriedades', async ({ page }) => {
    await openPortoDirect(page);
    const note = await selectNote(page, IDS.lanternMarket);
    await expect(propertiesPanel(page)).toBeVisible();

    const edge = note.getByTestId('resize-e');
    const otherEdge = note.getByTestId('resize-w');
    const corner = note.getByTestId('resize-ne');
    const markerOpacity = (handle: Locator) =>
      handle.evaluate((element) => getComputedStyle(element, '::after').opacity);
    const orange = 'rgb(239, 78, 3)';

    await expect(note).toHaveCSS('border-right-width', '1px');
    await expect(note).toHaveCSS('border-right-color', 'rgba(0, 0, 0, 0)');
    const frame = await note.evaluate((element) => {
      const style = getComputedStyle(element, '::before');
      return { width: style.borderRightWidth, color: style.borderRightColor, opacity: style.opacity };
    });
    expect(frame).toEqual({ width: '2px', color: 'rgb(177, 93, 54)', opacity: '1' });
    await expect(note).not.toHaveCSS('box-shadow', /239, 78, 3/);
    await expect.poll(() => markerOpacity(edge)).toBe('0');
    await expect.poll(() => markerOpacity(corner)).toBe('1');

    for (const [direction, cursor] of [
      ['e', 'ew-resize'], ['w', 'ew-resize'],
      ['n', 'ns-resize'], ['s', 'ns-resize'],
      ['nw', 'nwse-resize'], ['se', 'nwse-resize'],
      ['ne', 'nesw-resize'], ['sw', 'nesw-resize'],
    ]) {
      await expect(note.getByTestId(`resize-${direction}`))
        .toHaveCSS('cursor', new RegExp(`^url\\(.+\\) 16 16, ${cursor}$`));
    }

    const edgeBox = await boxOf(edge);
    const before = await boxOf(note);
    expect(edgeBox.height).toBeGreaterThan(before.height / 2);
    const x = edgeBox.x + edgeBox.width / 2;
    const y = edgeBox.y + edgeBox.height * 0.75;
    await page.mouse.move(x, y);
    await expect(edge).toHaveCSS('color', orange);
    await expect.poll(() => markerOpacity(edge)).toBe('1');
    const highlightWidth = () => edge.evaluate((element) => getComputedStyle(element, '::after').width);
    await expect.poll(highlightWidth).toBe('3px');
    await expect.poll(() => markerOpacity(otherEdge)).toBe('0');
    const highlightHeight = await edge.evaluate((element) =>
      parseFloat(getComputedStyle(element, '::after').height),
    );
    expect(highlightHeight).toBeGreaterThan(before.height - 16);
    await page.mouse.down();
    await page.mouse.move(x + 48, edgeBox.y + edgeBox.height + 42, { steps: 4 });
    await expect(edge).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('nexora-board')).toHaveCSS('cursor', /^url\(.+\) 16 16, ew-resize$/);
    await expect(edge).toHaveCSS('color', orange);
    await expect.poll(highlightWidth).toBe('4px');
    await expect(corner).not.toHaveCSS('color', orange);
    await expect.poll(() => markerOpacity(otherEdge)).toBe('0');
    await page.mouse.up();
    await expect(edge).toHaveAttribute('data-active', 'false');
    await expect.poll(() => markerOpacity(edge)).toBe('0');
    await expect.poll(highlightWidth).toBe('2px');
    expect((await boxOf(note)).width).toBeGreaterThan(before.width + 32);
    await waitForSaved(page);

    const settingsButton = page.getByRole('button', { name: 'Configurações', exact: true });
    await settingsButton.click();
    const settings = page.getByRole('dialog', { name: 'Configurações' });
    const option = settings.getByRole('checkbox', { name: 'Abrir Propriedades ao selecionar um cartão' });
    await expect(option).toBeChecked();
    await option.uncheck();
    await settings.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.reload();
    await selectNote(page, IDS.lanternMarket);
    await expect(propertiesPanel(page)).toHaveCount(0);
    await note.getByTestId('contextual-bar').getByRole('button', { name: 'Propriedades' }).click();
    await expect(propertiesPanel(page)).toBeVisible();
  });

  test('edita propriedades da nota existente, persiste após recarregar e restaura padrão', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = nodeById(page, IDS.lanternMarket);
    const defaultVisuals = await readCardVisuals(note);

    const panel = await openPropertiesForNote(page, IDS.lanternMarket);
    const updatedTitle = 'Lanternas do Cais';

    await panel.getByLabel('Título').first().fill(updatedTitle);
    await panel.getByLabel('Largura').first().fill('340');
    await panel.getByLabel('Altura').first().fill('220');
    await setColorField(panel, 'Fundo', '#2b4c7e');
    const orangeOutline = panel.getByRole('group', { name: 'Paleta de borda' })
      .getByRole('button', { name: 'Laranja Nexora (#EF4E03)' });
    await orangeOutline.click();
    await expect(orangeOutline).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByLabel('Contorno', { exact: true })).toHaveValue('#EF4E03');
    await setColorField(panel, 'Contorno', '#38bdf8');
    await setFillOpacity(panel, 50);
    await applyIfEnabled(panel);

    await expect(note).toHaveAttribute('data-selected', 'true');
    await expectTextAndBorderVisible(note, updatedTitle, LANTERN_BODY);
    await expectFillAlpha(note, 50);
    await expect(async () => {
      const box = await boxOf(note);
      expect(Math.abs(box.width - 340)).toBeLessThanOrEqual(4);
      expect(Math.abs(box.height - 220)).toBeLessThanOrEqual(4);
    }).toPass({ timeout: 5_000 });

    await waitForSaved(page);
    await page.reload();

    const reloadedNote = nodeById(page, IDS.lanternMarket);
    await expect(reloadedNote).toBeVisible({ timeout: 15_000 });
    await expectTextAndBorderVisible(reloadedNote, updatedTitle, LANTERN_BODY);
    await expectFillAlpha(reloadedNote, 50);
    await expect(async () => {
      const box = await boxOf(reloadedNote);
      expect(Math.abs(box.width - 340)).toBeLessThanOrEqual(4);
      expect(Math.abs(box.height - 220)).toBeLessThanOrEqual(4);
    }).toPass({ timeout: 5_000 });

    const reloadedPanel = await openPropertiesForNote(page, IDS.lanternMarket);
    await reloadedPanel.getByRole('button', { name: 'Restaurar padrão' }).click();

    await expectFillAlpha(reloadedNote, 100);
    await expectTextAndBorderVisible(reloadedNote, updatedTitle, LANTERN_BODY);
    await expect(async () => {
      const resetVisuals = await readCardVisuals(reloadedNote);
      expect(resetVisuals.backgroundColor).toBe(defaultVisuals.backgroundColor);
    }).toPass({ timeout: 5_000 });

    await waitForSaved(page);
    await page.reload();

    const afterResetNote = nodeById(page, IDS.lanternMarket);
    await expect(afterResetNote).toBeVisible({ timeout: 15_000 });
    await expectFillAlpha(afterResetNote, 100);
    await expect(async () => {
      const persistedReset = await readCardVisuals(afterResetNote);
      expect(persistedReset.backgroundColor).toBe(defaultVisuals.backgroundColor);
    }).toPass({ timeout: 5_000 });

    expect(errors).toEqual([]);
  });

  test('mantém texto, controles e borda visíveis em 0%, 50% e 100% de opacidade e persiste 0%', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const note = nodeById(page, IDS.lanternMarket);
    const panel = await openPropertiesForNote(page, IDS.lanternMarket);

    await setColorField(panel, 'Fundo', '#335577');
    await setColorField(panel, 'Contorno', '#94a3b8');

    for (const opacity of [100, 50, 0] as const) {
      await setFillOpacity(panel, opacity);
      await applyIfEnabled(panel);

      await expectFillAlpha(note, opacity);
      await expectTextAndBorderVisible(note, LANTERN_TITLE, LANTERN_BODY);
      await expect(note).toHaveAttribute('data-selected', 'true');
      await expect(note.getByTestId('contextual-bar')).toBeVisible();
      await expect(flowNodeById(page, IDS.lanternMarket).getByTestId('resize-se')).toBeVisible();
    }

    await waitForSaved(page);
    await page.reload();

    const reloadedNote = nodeById(page, IDS.lanternMarket);
    await expect(reloadedNote).toBeVisible({ timeout: 15_000 });
    await expectFillAlpha(reloadedNote, 0);
    await expectTextAndBorderVisible(reloadedNote, LANTERN_TITLE, LANTERN_BODY);

    expect(errors).toEqual([]);
  });
});
