import { expect, test, type Locator, type Page } from '@playwright/test';

const PORTO_IDS = {
  dock: 'cais-velho',
  lanternMarket: 'mercado-das-lanternas',
  saltRef: 'referencia-ilha-do-sal',
} as const;

const SELECTION_ORANGE_COLORS = new Set([
  'rgb(239, 78, 3)',
  'rgb(177, 93, 54)',
  'rgb(199, 106, 61)',
]);

const RICH_NOTE_MARKDOWN = [
  '**Consulte** [Carta do farol](https://example.com/farol) com ==sinal recolhido== e `rumo()`.',
  '',
  '- Boia norte',
  '- Boia sul',
  '',
  '> Registro secreto bussola-oculta-m09 sob neblina.',
].join('\n');

type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

type BorderSnapshot = {
  selected: boolean;
  cardBorderColor: string;
  cardBorderStyle: string;
  frameBorderColor: string;
  frameBorderStyle: string;
  frameOpacity: number;
  visibleColor: string;
  visibleStyle: string;
};

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      !/^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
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

function propertiesPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Propriedades', exact: true });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: /Navegação do projeto/i });
}

function noteTitleInput(page: Page): Locator {
  return page.getByLabel('Título da nota');
}

function noteBodyTextbox(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Conteúdo da nota' });
}

function markdownToggleButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Markdown', exact: true });
}

function markdownTextarea(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Markdown', exact: true });
}

function applyMarkdownButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Aplicar Markdown', exact: true });
}

function outlineHexInput(panel: Locator): Locator {
  return panel.getByLabel('Contorno', { exact: true }).first();
}

function backgroundHexInput(panel: Locator): Locator {
  return panel.getByLabel('Fundo', { exact: true }).first();
}

function titleColorHexInput(panel: Locator): Locator {
  return panel.locator('[data-color-kind="title"] input[type="text"]').first();
}

function bodyColorHexInput(panel: Locator): Locator {
  return panel.locator('[data-color-kind="body"] input[type="text"]').first();
}

function addDescriptionButton(card: Locator): Locator {
  return card.getByRole('button', { name: 'Adicionar descrição' }).first();
}

function collapseDescriptionButton(card: Locator): Locator {
  return card.getByRole('button', { name: 'Recolher descrição' }).first();
}

function expandDescriptionButton(card: Locator): Locator {
  return card
    .getByRole('button', {
      name: /Expandir descrição|Mostrar descrição|Exibir descrição|Abrir descrição/i,
    })
    .first();
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function openPortoDirect(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/editor');
  await expect(nodeById(page, PORTO_IDS.dock)).toBeVisible({ timeout: 15_000 });
}

async function startPersonalProject(
  page: Page,
  projectName: string,
  canvasName = 'Início',
) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbNav(page).getByText(canvasName, { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

async function clickPanePoint(page: Page, x: number, y: number) {
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: { x, y } });
}

async function selectCard(_page: Page, card: Locator): Promise<Locator> {
  await expect(card).toBeVisible();
  await card.click({ position: { x: 40, y: 20 } });
  await expect(card).toHaveAttribute('data-selected', 'true');
  return card;
}

async function openPropertiesForCard(page: Page, card: Locator): Promise<Locator> {
  await selectCard(page, card);
  const panel = propertiesPanel(page);
  if ((await panel.count()) === 0) {
    await card.getByTestId('contextual-bar').getByRole('button', { name: 'Propriedades' }).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

async function deselectCanvas(page: Page, point = { x: 48, y: 120 }) {
  await clickPanePoint(page, point.x, point.y);
}

async function createRectangleShape(page: Page, point: { x: number; y: number }): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Forma', exact: true }).click();
  const overlay = page.getByTestId('shape-tool-overlay');
  await expect(overlay).toBeVisible();
  await overlay.click({ position: point });
  await expect(overlay).toHaveCount(0);

  const shape = page.locator('.nexora-shape-card[data-shape-kind="rectangle"]').last();
  await expect(shape).toBeVisible();
  return shape;
}

async function setFillOpacityPreset(panel: Locator, percent: 0 | 50 | 100) {
  const presetButton = panel
    .getByRole('group', { name: 'Atalhos de opacidade', exact: true })
    .getByRole('button', { name: `${percent}%`, exact: true });
  if ((await presetButton.count()) > 0) {
    await presetButton.click();
    return;
  }
  const rangeInput = panel.getByLabel('Opacidade do preenchimento').first();
  await expect(rangeInput).toBeVisible();
  await rangeInput.fill(String(percent));
}

async function switchTheme(page: Page, theme: 'Escuro' | 'Claro') {
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurações' });
  await expect(dialog).toBeVisible();

  const option = dialog
    .getByRole('radio', { name: theme, exact: true })
    .or(dialog.getByRole('button', { name: theme, exact: true }))
    .first();
  await expect(option).toBeVisible();
  await dialog.getByText(theme, { exact: true }).click();

  await expect
    .poll(async () =>
      option.evaluate((el) => {
        if (el instanceof HTMLInputElement) return el.checked;
        return (
          el.getAttribute('aria-checked') === 'true' ||
          el.getAttribute('aria-pressed') === 'true'
        );
      }),
    )
    .toBe(true);

  await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

function parseCssColor(cssColor: string): Rgba {
  const normalized = cssColor.trim().toLowerCase();
  if (normalized === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  const rgbaMatch = normalized.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/,
  );
  if (rgbaMatch) {
    return {
      r: Number.parseFloat(rgbaMatch[1]),
      g: Number.parseFloat(rgbaMatch[2]),
      b: Number.parseFloat(rgbaMatch[3]),
      a: rgbaMatch[4] !== undefined ? Number.parseFloat(rgbaMatch[4]) : 1,
    };
  }

  const modernMatch = normalized.match(
    /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/,
  );
  if (modernMatch) {
    const rawAlpha = modernMatch[4] !== undefined ? Number.parseFloat(modernMatch[4]) : 1;
    return {
      r: Number.parseFloat(modernMatch[1]),
      g: Number.parseFloat(modernMatch[2]),
      b: Number.parseFloat(modernMatch[3]),
      a: modernMatch[5] === '%' ? rawAlpha / 100 : rawAlpha,
    };
  }

  throw new Error(`Cor CSS não suportada para cálculo de contraste: ${cssColor}`);
}

function compositeOver(fg: Rgba, bg: Rgb): Rgb {
  const alpha = Math.min(1, Math.max(0, fg.a));
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
  };
}

function relativeLuminance(color: Rgb): number {
  const toLinear = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
}

function wcagContrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function isSelectionOrange(cssColor: string): boolean {
  return SELECTION_ORANGE_COLORS.has(cssColor.trim().toLowerCase());
}

async function readBorderSnapshot(card: Locator): Promise<BorderSnapshot> {
  return card.evaluate((el) => {
    const selected = el.getAttribute('data-selected') === 'true';
    const cardStyle = window.getComputedStyle(el);
    const frameStyle = window.getComputedStyle(el, '::before');
    const frameOpacity = Number.parseFloat(frameStyle.opacity) || 0;
    const frameVisible =
      selected &&
      frameOpacity > 0.1 &&
      frameStyle.borderTopStyle !== 'none' &&
      frameStyle.borderTopColor !== 'rgba(0, 0, 0, 0)' &&
      frameStyle.borderTopColor !== 'transparent';

    return {
      selected,
      cardBorderColor: cardStyle.borderTopColor,
      cardBorderStyle: cardStyle.borderTopStyle,
      frameBorderColor: frameStyle.borderTopColor,
      frameBorderStyle: frameStyle.borderTopStyle,
      frameOpacity,
      visibleColor: frameVisible ? frameStyle.borderTopColor : cardStyle.borderTopColor,
      visibleStyle: frameVisible ? frameStyle.borderTopStyle : cardStyle.borderTopStyle,
    };
  });
}

async function readTextContrastState(_page: Page, card: Locator) {
  const raw = await card.evaluate((el) => {
    const board = document.querySelector('.nexora-board') ?? document.body;
    const boardStyle = window.getComputedStyle(board);
    const cardStyle = window.getComputedStyle(el);
    const titleEl = el.querySelector('.nexora-note-title, .nexora-free-title, h3');
    const bodyEl = el.querySelector('.nexora-note-body, .nexora-free-body');

    return {
      canvasBg: boardStyle.backgroundColor,
      cardBg: cardStyle.backgroundColor,
      titleColor: titleEl ? window.getComputedStyle(titleEl).color : cardStyle.color,
      bodyColor: bodyEl ? window.getComputedStyle(bodyEl).color : null,
    };
  });

  const canvasBg = parseCssColor(raw.canvasBg);
  const cardBg = parseCssColor(raw.cardBg);
  const effectiveBg = compositeOver(cardBg, canvasBg);
  const titleRgb = compositeOver(parseCssColor(raw.titleColor), effectiveBg);
  const bodyRgb = raw.bodyColor
    ? compositeOver(parseCssColor(raw.bodyColor), effectiveBg)
    : null;

  return {
    raw,
    effectiveBg,
    titleColor: raw.titleColor,
    bodyColor: raw.bodyColor,
    titleContrast: wcagContrastRatio(titleRgb, effectiveBg),
    bodyContrast: bodyRgb ? wcagContrastRatio(bodyRgb, effectiveBg) : null,
  };
}

async function createTitleOnlyNote(
  page: Page,
  title: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  await clickPanePoint(page, point.x, point.y);

  const titleInput = noteTitleInput(page);
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await titleInput.press('Control+Enter');
  await expect(titleInput).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: title }).first();
  await expect(card).toBeVisible();
  return page.getByTestId((await card.getAttribute('data-testid'))!);
}

async function addRichDescriptionViaMarkdown(page: Page, card: Locator, markdown: string) {
  await selectCard(page, card);
  const addButton = addDescriptionButton(card);
  await expect(addButton).toBeVisible();
  await addButton.click();

  await expect(noteBodyTextbox(page)).toBeVisible();
  const mdToggle = markdownToggleButton(page);
  if (!(await mdToggle.isVisible())) {
    await page.locator('.nexora-note-editor-formatbar').getByRole('button', { name: 'Mais', exact: true }).click();
  }
  await mdToggle.click();
  const mdInput = markdownTextarea(page);
  await expect(mdInput).toBeVisible();
  await mdInput.fill(markdown);
  await applyMarkdownButton(page).click();
  await expect(mdInput).toHaveCount(0);
  await noteBodyTextbox(page).press('Control+Enter');
  await expect(noteTitleInput(page)).toHaveCount(0);
}

test.use({ actionTimeout: 6000 })

test.describe('C2 · M04 — Prévia real do contorno, rollback por Esc e seleção entre tipos', () => {
  test('exibe prévia ao digitar HEX, restaura com Esc e preserva contorno e borda tracejada em nota, forma, imagem e vínculo', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    // 1. Nota: prévia HEX com alças visíveis + rollback com Esc + confirmação e seleção
    const note = nodeById(page, PORTO_IDS.lanternMarket);
    const initialRestBorder = await readBorderSnapshot(note);

    const panel = await openPropertiesForCard(page, note);
    await expect
      .poll(async () => isSelectionOrange((await readBorderSnapshot(note)).visibleColor))
      .toBe(true);

    const outlineInput = outlineHexInput(panel);
    const outlinePicker = panel.getByLabel('Seletor visual de borda', { exact: true });
    const outlineRow = panel.locator('.nx-node-inspector-color-row').filter({
      has: page.getByLabel('Seletor visual de borda', { exact: true }),
    });
    const colorSquare = outlineRow.locator('.nx-node-inspector-color-preview');
    await expect(colorSquare).toHaveCSS('border-width', '1px');
    await expect(colorSquare).toHaveCSS('border-color', 'rgb(135, 135, 131)');
    await outlinePicker.focus();
    await expect(outlineRow).toHaveCSS('border-color', 'rgb(239, 78, 3)');
    await expect(outlinePicker).toHaveCSS('outline-style', 'none');
    await outlineInput.click();
    await expect(outlineRow).toHaveCSS('border-color', 'rgb(239, 78, 3)');
    await expect(outlineInput).toHaveCSS('outline-style', 'none');
    await outlineInput.fill('#38BDF8');

    // Durante a edição da borda, a prévia substitui o laranja de seleção mantendo as alças visíveis
    await expect
      .poll(async () => (await readBorderSnapshot(note)).visibleColor)
      .toBe('rgb(56, 189, 248)');
    await expect(note.getByTestId('resize-se')).toBeVisible();
    await expect(note.getByTestId('resize-nw')).toBeVisible();

    // Esc restaura a cor anterior sem gravar a prévia
    await page.keyboard.press('Escape');
    await deselectCanvas(page);
    await expect(note).toHaveAttribute('data-selected', 'false');
    await expect
      .poll(async () => (await readBorderSnapshot(note)).visibleColor)
      .toBe(initialRestBorder.visibleColor);

    // Confirma novo contorno, clica fora (repouso) e seleciona novamente (laranja volta)
    const reopenedPanel = await openPropertiesForCard(page, note);
    const confirmedOutline = outlineHexInput(reopenedPanel);
    await confirmedOutline.click();
    await confirmedOutline.fill('#22C55E');
    await expect
      .poll(async () => (await readBorderSnapshot(note)).visibleColor)
      .toBe('rgb(34, 197, 94)');
    await confirmedOutline.press('Enter');

    await deselectCanvas(page);
    await expect(note).toHaveAttribute('data-selected', 'false');
    await expect
      .poll(async () => (await readBorderSnapshot(note)).visibleColor)
      .toBe('rgb(34, 197, 94)');

    await selectCard(page, note);
    await expect
      .poll(async () => isSelectionOrange((await readBorderSnapshot(note)).visibleColor))
      .toBe(true);
    await deselectCanvas(page);
    await expect
      .poll(async () => (await readBorderSnapshot(note)).visibleColor)
      .toBe('rgb(34, 197, 94)');

    // 2. Forma (retângulo), Imagem (Cais Velho) e Vínculo (Ilha do Sal com borda tracejada)
    const shape = await createRectangleShape(page, { x: 640, y: 150 });
    const imageCard = nodeById(page, PORTO_IDS.dock);
    const referenceCard = nodeById(page, PORTO_IDS.saltRef);

    const targets: Array<{
      card: Locator;
      hex: string;
      rgb: string;
      expectDashed?: boolean;
    }> = [
      { card: shape, hex: '#A855F7', rgb: 'rgb(168, 85, 247)' },
      { card: imageCard, hex: '#38BDF8', rgb: 'rgb(56, 189, 248)' },
      { card: referenceCard, hex: '#F59E0B', rgb: 'rgb(245, 158, 11)', expectDashed: true },
    ];

    for (const target of targets) {
      const targetPanel = await openPropertiesForCard(page, target.card);
      const input = outlineHexInput(targetPanel);
      await input.click();
      await input.fill(target.hex);

      await expect
        .poll(async () => (await readBorderSnapshot(target.card)).visibleColor)
        .toBe(target.rgb);
      if (target.expectDashed) {
        await expect
          .poll(async () => (await readBorderSnapshot(target.card)).visibleStyle)
          .toBe('dashed');
      }

      await input.press('Enter');
      await deselectCanvas(page);
      await expect(target.card).toHaveAttribute('data-selected', 'false');
      await expect
        .poll(async () => (await readBorderSnapshot(target.card)).visibleColor)
        .toBe(target.rgb);
      if (target.expectDashed) {
        await expect
          .poll(async () => (await readBorderSnapshot(target.card)).cardBorderStyle)
          .toBe('dashed');
      }

      // Selecionar novamente exibe laranja; desmarcar preserva cor e estilo
      await selectCard(page, target.card);
      await expect
        .poll(async () => isSelectionOrange((await readBorderSnapshot(target.card)).visibleColor))
        .toBe(true);
      await deselectCanvas(page);
      await expect
        .poll(async () => (await readBorderSnapshot(target.card)).visibleColor)
        .toBe(target.rgb);
    }

    // Recarga confirma persistência das bordas e do tracejado no vínculo
    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, PORTO_IDS.dock)).toBeVisible({ timeout: 15_000 });
    await deselectCanvas(page);

    await expect
      .poll(async () => (await readBorderSnapshot(nodeById(page, PORTO_IDS.lanternMarket))).visibleColor)
      .toBe('rgb(34, 197, 94)');
    await expect
      .poll(async () => (await readBorderSnapshot(nodeById(page, PORTO_IDS.dock))).visibleColor)
      .toBe('rgb(56, 189, 248)');
    await expect
      .poll(async () => {
        const refBorder = await readBorderSnapshot(nodeById(page, PORTO_IDS.saltRef));
        return { color: refBorder.visibleColor, style: refBorder.cardBorderStyle };
      })
      .toEqual({ color: 'rgb(245, 158, 11)', style: 'dashed' });

    expect(errors).toEqual([]);
  });
});

test.describe('C2 · M05 e M06 — Cores manuais de texto, reset e contraste automático por tema', () => {
  test('aplica e restaura cores manuais de título e corpo em nota, título isolado e texto livre preservando links, destaque e código', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Ateliê C2 M05', 'Tipografia');

    // Cria nota com título + descrição rica (link, destaque e código)
    const richNote = await createTitleOnlyNote(page, 'Nota Cromática', { x: 260, y: 200 });
    await addRichDescriptionViaMarkdown(
      page, richNote, `${RICH_NOTE_MARKDOWN}\n\n# Primeiro nível\n\n## Segundo nível\n\n### Terceiro nível`,
    );

    const panel = await openPropertiesForCard(page, richNote);
    await setFillOpacityPreset(panel, 100);
    await titleColorHexInput(panel).fill('#F59E0B');
    await bodyColorHexInput(panel).fill('#93C5FD');

    const titleEl = richNote.locator('.nexora-note-title, h3').first();
    const bodyEl = richNote.locator('.nexora-note-body').first();
    await expect(titleEl).toHaveCSS('color', 'rgb(245, 158, 11)');
    await expect(bodyEl).toHaveCSS('color', 'rgb(147, 197, 253)');
    await expect(bodyEl.locator('strong')).toHaveCSS('color', 'rgb(147, 197, 253)');
    for (const level of [1, 2, 3]) {
      await expect(bodyEl.locator(`.nexora-rt-h${level}`)).toHaveCSS('color', 'rgb(147, 197, 253)');
    }

    // Links, destaque e código permanecem visíveis e distinguíveis
    await expect(richNote.getByRole('link', { name: 'Carta do farol' })).toBeVisible();
    await expect(richNote.locator('mark').filter({ hasText: 'sinal recolhido' })).toBeVisible();
    await expect(richNote.locator('code').filter({ hasText: 'rumo()' })).toBeVisible();

    // Durante a edição, as cores manuais continuam visíveis
    await richNote.dblclick({ position: { x: 40, y: 20 } });
    await expect(noteTitleInput(page)).toHaveCSS('color', 'rgb(245, 158, 11)');
    await expect(noteBodyTextbox(page)).toHaveCSS('color', 'rgb(147, 197, 253)');
    await expect(noteBodyTextbox(page).locator('strong')).toHaveCSS('color', 'rgb(147, 197, 253)');
    for (const level of [1, 2, 3]) {
      await expect(noteBodyTextbox(page).locator(`h${level}`)).toHaveCSS('color', 'rgb(147, 197, 253)');
    }
    await expect(page.getByRole('button', { name: 'Lista com marcadores', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Negrito', exact: true }).click();
    await page.getByRole('button', { name: 'Itálico', exact: true }).click();
    await page.getByRole('button', { name: 'Tachado', exact: true }).click();
    await expect(noteTitleInput(page)).toHaveCSS('font-weight', '700');
    await expect(noteTitleInput(page)).toHaveCSS('font-style', 'italic');
    await expect(noteTitleInput(page)).toHaveCSS('text-decoration-line', 'line-through');
    const alignment = page.getByRole('button', { name: 'Alinhamento', exact: true });
    const alignmentLabels = { right: 'direita', left: 'esquerda', center: 'centro' } as const;
    const icons = new Set<string>();
    for (const value of ['right', 'left', 'center', 'right', 'left', 'center'] as const) {
      await alignment.click();
      await expect(noteTitleInput(page)).toHaveCSS('text-align', value);
      await expect(alignment).toHaveAttribute('aria-description', `Alinhamento atual: ${alignmentLabels[value]}`);
      icons.add(await alignment.locator('svg').innerHTML());
    }
    expect(icons.size).toBe(3);
    await expect(page.getByRole('group', { name: 'Alinhamento do título' })).toHaveCount(0);
    await noteBodyTextbox(page).locator('h1').click();
    await expect(alignment).toHaveAttribute('aria-description', 'Alinhamento atual: esquerda');
    await alignment.click();
    await expect(noteBodyTextbox(page).locator('h1')).toHaveCSS('text-align', 'right');
    await expect(alignment).toHaveAttribute('aria-description', 'Alinhamento atual: direita');
    await page.keyboard.press('Control+Enter');
    await expect(noteTitleInput(page)).toHaveCount(0);

    // Persiste após recarga
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    const reloadedRichNote = allCanvasNodes(page).filter({ hasText: 'Nota Cromática' }).first();
    await selectCard(page, reloadedRichNote);
    const expectCenteredTitle = async () => {
      const card = (await reloadedRichNote.boundingBox())!;
      const title = (await reloadedRichNote.locator('.nexora-note-title').boundingBox())!;
      expect(Math.abs(title.x + title.width / 2 - card.x - card.width / 2)).toBeLessThan(1);
    };
    const toggleDescription = reloadedRichNote.getByRole('button', { name: /^(Recolher|Expandir) descrição$/ });
    await expect(toggleDescription).toHaveCount(1);
    await expectCenteredTitle();
    await toggleDescription.click();
    await expect(reloadedRichNote).toHaveAttribute('data-description-state', 'collapsed');
    await expect(toggleDescription).toHaveCount(1);
    await expectCenteredTitle();
    await toggleDescription.click();
    await expect(reloadedRichNote).toHaveAttribute('data-description-state', 'open');
    await expect(reloadedRichNote.locator('.nexora-note-title')).toHaveCSS('text-align', 'center');
    await expect(reloadedRichNote.locator('.nexora-note-title')).toHaveCSS('font-weight', '700');
    await expect(reloadedRichNote.locator('.nexora-note-title')).toHaveCSS('font-style', 'italic');
    await expect(reloadedRichNote.locator('.nexora-note-title')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(reloadedRichNote.locator('.nexora-rt-h1')).toHaveCSS('text-align', 'right');
    await expect(reloadedRichNote.locator('.nexora-note-title, h3').first()).toHaveCSS(
      'color',
      'rgb(245, 158, 11)',
    );
    await expect(reloadedRichNote.locator('.nexora-note-body').first()).toHaveCSS(
      'color',
      'rgb(147, 197, 253)',
    );

    // Restaurar padrão limpa cores manuais e retorna ao automático
    const reloadedPanel = await openPropertiesForCard(page, reloadedRichNote);
    await reloadedPanel.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(reloadedRichNote.locator('.nexora-note-title, h3').first()).not.toHaveCSS(
      'color',
      'rgb(245, 158, 11)',
    );
    await expect(reloadedRichNote.locator('.nexora-note-body').first()).not.toHaveCSS(
      'color',
      'rgb(147, 197, 253)',
    );

    // Alterna para Texto livre e valida cor manual e restauração
    await selectCard(page, reloadedRichNote);
    await reloadedRichNote
      .getByTestId('contextual-bar')
      .getByRole('button', { name: /Alternar para Texto livre/i })
      .click();
    await expect(reloadedRichNote).toHaveClass(/nexora-free-card/);

    const freePanel = await openPropertiesForCard(page, reloadedRichNote);
    const freeTitleHex = titleColorHexInput(freePanel);
    await freeTitleHex.fill('#34D399');
    await freeTitleHex.press('Enter');
    await expect(reloadedRichNote.locator('.nexora-free-title, .nexora-note-title, h3').first()).toHaveCSS(
      'color',
      'rgb(52, 211, 153)',
    );
    await freePanel.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(reloadedRichNote.locator('.nexora-free-title, .nexora-note-title, h3').first()).not.toHaveCSS(
      'color',
      'rgb(52, 211, 153)',
    );

    // Título isolado também aceita cor manual e restauração
    const titleOnlyCard = await createTitleOnlyNote(page, 'Título Isolado M05', { x: 640, y: 200 });
    const titleOnlyPanel = await openPropertiesForCard(page, titleOnlyCard);
    const titleOnlyHex = titleColorHexInput(titleOnlyPanel);
    await titleOnlyHex.fill('#F472B6');
    await titleOnlyHex.press('Enter');
    await expect(titleOnlyCard.locator('.nexora-note-title, h3').first()).toHaveCSS(
      'color',
      'rgb(244, 114, 182)',
    );
    await titleOnlyPanel.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(titleOnlyCard.locator('.nexora-note-title, h3').first()).not.toHaveCSS(
      'color',
      'rgb(244, 114, 182)',
    );

    expect(errors).toEqual([]);
  });

  test('recalcula contraste automático WCAG >= 4,5:1 para 0%, 50% e 100% em temas escuro e claro', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Contraste C2 M06', 'Temas');

    const note = await createTitleOnlyNote(page, 'Cartão Contraste', { x: 340, y: 220 });
    await addRichDescriptionViaMarkdown(page, note, 'Texto comum para verificação de contraste automático.');

    const panel = await openPropertiesForCard(page, note);

    // Tema Escuro: fundo claro em 100%, 50% e 0%
    await backgroundHexInput(panel).fill('#F8FAFC');

    for (const opacity of [100, 50, 0] as const) {
      await setFillOpacityPreset(panel, opacity);
      await expect
        .poll(async () => {
          const metrics = await readTextContrastState(page, note);
          return Math.min(metrics.titleContrast, metrics.bodyContrast ?? metrics.titleContrast);
        })
        .toBeGreaterThanOrEqual(4.5);
    }

    const darkTransparentTitleColor = (await readTextContrastState(page, note)).titleColor;

    // Troca para Tema Claro: com 0% de preenchimento, o texto automático recalcula para escuro
    await switchTheme(page, 'Claro');

    await expect
      .poll(async () => (await readTextContrastState(page, note)).titleColor)
      .not.toBe(darkTransparentTitleColor);
    await expect
      .poll(async () => {
        const metrics = await readTextContrastState(page, note);
        return Math.min(metrics.titleContrast, metrics.bodyContrast ?? metrics.titleContrast);
      })
      .toBeGreaterThanOrEqual(4.5);

    // Tema Claro: fundo escuro em 100% e 50% mantendo contraste >= 4,5:1
    const lightPanel = await openPropertiesForCard(page, note);
    await backgroundHexInput(lightPanel).fill('#111827');

    for (const opacity of [100, 50] as const) {
      await setFillOpacityPreset(lightPanel, opacity);
      await expect
        .poll(async () => {
          const metrics = await readTextContrastState(page, note);
          return Math.min(metrics.titleContrast, metrics.bodyContrast ?? metrics.titleContrast);
        })
        .toBeGreaterThanOrEqual(4.5);
    }

    // Restaura tema escuro ao final do cenário
    await switchTheme(page, 'Escuro');
    expect(errors).toEqual([]);
  });
});

test.describe('C2 · M07, M08 e M09 — Nota progressiva: título, descrição, recolher, expandir, recarga, busca, duplicar e desfazer', () => {
  test('cria nota somente com título, descarta rascunhos vazios, acrescenta/cancela/recolhe/expande descrição, busca corpo oculto e preserva estado em recarga, duplicar e desfazer', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = trackRuntimeErrors(page);
    await startPersonalProject(page, 'Notas Progressivas C2', 'Quadro M07-M09');

    // M07: Esc e confirmação vazia não deixam cartão
    await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
    await clickPanePoint(page, 260, 180);
    await expect(noteTitleInput(page)).toBeFocused();
    await expect(page.getByText('Escreva uma nota…')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(0);

    await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
    await clickPanePoint(page, 260, 180);
    await expect(noteTitleInput(page)).toBeFocused();
    await noteTitleInput(page).press('Control+Enter');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(0);

    // M07: cria nota somente com título, fundo opaco padrão configurável e sem corpo vazio
    const noteTitle = 'Caderno de Maré';
    const note = await createTitleOnlyNote(page, noteTitle, { x: 300, y: 220 });
    await expect(allCanvasNodes(page)).toHaveCount(1);
    await expect(note).toContainText(noteTitle);
    await expect(note.locator('.nexora-note-placeholder')).toHaveCount(0);
    await expect(note.locator('.nexora-note-body')).toHaveCount(0);

    const initialAlpha = await note.evaluate((el) => {
      const bg = window.getComputedStyle(el).backgroundColor;
      const match = bg.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/);
      if (bg === 'transparent') return 0;
      return match ? Number.parseFloat(match[1]) : 1;
    });
    expect(initialAlpha).toBe(1);

    await clickPanePoint(page, 680, 410);
    await expect(note).toHaveAttribute('data-selected', 'false');
    await note.hover();
    const hoverButton = addDescriptionButton(note);
    await expect(hoverButton).toBeVisible();
    const hoverBox = (await hoverButton.boundingBox())!;
    await page.mouse.move(hoverBox.x - 8, hoverBox.y + hoverBox.height / 2);
    await expect(hoverButton).toBeVisible();
    await hoverButton.click();
    await expect(noteBodyTextbox(page)).toBeVisible();
    await page.keyboard.press('Escape');

    // Configura fundo personalizado no cartão somente título antes de acrescentar descrição
    const panel = await openPropertiesForCard(page, note);
    await backgroundHexInput(panel).fill('#212A2E');
    await setFillOpacityPreset(panel, 100);
    await expect(note).toHaveCSS('background-color', 'rgb(33, 42, 46)');

    const widthBeforeDescription = (await note.boundingBox())!.width;

    // M08: Adicionar descrição acessível por teclado + cancelar com Esc sem deixar corpo vazio
    await selectCard(page, note);
    const addBtn = addDescriptionButton(note);
    await expect(addBtn).toBeVisible();
    await addBtn.focus();
    await expect(addBtn).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(noteBodyTextbox(page)).toBeVisible();
    const widthWhileEditing = (await note.boundingBox())!.width;
    expect(Math.abs(widthWhileEditing - widthBeforeDescription)).toBeLessThanOrEqual(6);

    await page.keyboard.press('Escape');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(note.locator('.nexora-note-body')).toHaveCount(0);
    await expect(note.locator('.nexora-note-placeholder')).toHaveCount(0);

    // M08: Adiciona descrição rica real mantendo título, largura e fundo
    await addRichDescriptionViaMarkdown(page, note, RICH_NOTE_MARKDOWN);
    await expect(note).toContainText(noteTitle);
    await expect(note).toHaveCSS('background-color', 'rgb(33, 42, 46)');
    await expect(note.getByRole('link', { name: 'Carta do farol' })).toHaveAttribute(
      'href',
      'https://example.com/farol',
    );
    await expect(note.locator('mark').filter({ hasText: 'sinal recolhido' })).toBeVisible();
    await expect(note.locator('ul li')).toHaveText(['Boia norte', 'Boia sul']);
    await expect(note.locator('blockquote')).toContainText('bussola-oculta-m09');

    const widthAfterDescription = (await note.boundingBox())!.width;
    expect(Math.abs(widthAfterDescription - widthBeforeDescription)).toBeLessThanOrEqual(6);

    // M09: Recolher descrição oculta corpo sem apagar conteúdo
    await selectCard(page, note);
    await collapseDescriptionButton(note).click();
    await expect(note).toContainText(noteTitle);
    await expect(note.locator('.nexora-note-body')).toHaveCount(0);
    await expect(note.getByText('bussola-oculta-m09')).toHaveCount(0);

    // M09: Recarga preserva estado recolhido
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    const reloadedCollapsedNote = allCanvasNodes(page).filter({ hasText: noteTitle }).first();
    await expect(reloadedCollapsedNote).toBeVisible();
    await expect(reloadedCollapsedNote.locator('.nexora-note-body')).toHaveCount(0);
    await expect(reloadedCollapsedNote.getByText('bussola-oculta-m09')).toHaveCount(0);

    // M09: Busca em Elementos localiza o corpo recolhido e dá acesso ao cartão
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
    const nav = navPanel(page);
    await expect(nav).toBeVisible();
    await nav
      .getByRole('tab', { name: /Elementos/i })
      .or(nav.getByRole('button', { name: /Elementos/i }))
      .first()
      .click();

    const elementsSearch = nav
      .getByLabel(/Buscar elementos/i)
      .or(nav.getByPlaceholder(/Buscar elementos/i))
      .first();
    await expect(elementsSearch).toBeVisible();
    await elementsSearch.fill('bussola-oculta-m09');

    const searchResult = nav
      .locator('li button, [role="listitem"] button, [role="option"]')
      .filter({ hasText: new RegExp(noteTitle, 'i') })
      .first();
    await expect(searchResult).toBeVisible();
    await searchResult.click();
    await expect(reloadedCollapsedNote).toHaveAttribute('data-selected', 'true');

    // Fecha painel de navegação se ainda estiver aberto
    if (await nav.isVisible()) {
      await nav.getByRole('button', { name: 'Fechar painel de navegação' }).click();
    }

    // Se a busca tiver expandido o trecho automaticamente, recolhe novamente para validar duplicação recolhida
    await selectCard(page, reloadedCollapsedNote);
    if ((await reloadedCollapsedNote.locator('.nexora-note-body').count()) > 0) {
      await collapseDescriptionButton(reloadedCollapsedNote).click();
      await expect(reloadedCollapsedNote.locator('.nexora-note-body')).toHaveCount(0);
    }

    // M09: Duplicar nota recolhida mantém apresentação recolhida e Desfazer reverte
    await reloadedCollapsedNote
      .getByTestId('contextual-bar')
      .getByRole('button', { name: 'Duplicar cartão' })
      .click();
    await expect(allCanvasNodes(page)).toHaveCount(2);
    const duplicatedCollapsed = allCanvasNodes(page).filter({ hasText: noteTitle });
    await expect(duplicatedCollapsed).toHaveCount(2);
    for (let i = 0; i < 2; i += 1) {
      await expect(duplicatedCollapsed.nth(i).locator('.nexora-note-body')).toHaveCount(0);
    }

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(1);
    await expect(reloadedCollapsedNote.locator('.nexora-note-body')).toHaveCount(0);

    // M09: Expandir recupera listas, links, destaques, citações e saída Markdown
    await selectCard(page, reloadedCollapsedNote);
    await expandDescriptionButton(reloadedCollapsedNote).click();
    await expect(reloadedCollapsedNote.getByRole('link', { name: 'Carta do farol' })).toHaveAttribute(
      'href',
      'https://example.com/farol',
    );
    await expect(
      reloadedCollapsedNote.locator('mark').filter({ hasText: 'sinal recolhido' }),
    ).toBeVisible();
    await expect(reloadedCollapsedNote.locator('ul li')).toHaveText(['Boia norte', 'Boia sul']);
    await expect(reloadedCollapsedNote.locator('blockquote')).toContainText('bussola-oculta-m09');

    // Confirma preservação do Markdown ao reabrir o editor
    await reloadedCollapsedNote.dblclick({ position: { x: 40, y: 20 } });
    await noteBodyTextbox(page).click();
    const mdToggle = markdownToggleButton(page);
    if (!(await mdToggle.isVisible())) {
      await page.locator('.nexora-note-editor-formatbar').getByRole('button', { name: 'Mais', exact: true }).click();
    }
    await mdToggle.click();
    const reopenedMd = markdownTextarea(page);
    await expect(reopenedMd).toHaveValue(/\[Carta do farol\]\(https:\/\/example\.com\/farol\)/);
    await expect(reopenedMd).toHaveValue(/==sinal recolhido==/);
    await expect(reopenedMd).toHaveValue(/bussola-oculta-m09/);
    await page.keyboard.press('Escape');
    await expect(noteTitleInput(page)).toHaveCount(0);

    // M09: Duplicar nota expandida mantém apresentação expandida e Desfazer reverte
    await selectCard(page, reloadedCollapsedNote);
    await page.keyboard.press('Control+d');
    await expect(allCanvasNodes(page)).toHaveCount(2);
    const expandedCards = allCanvasNodes(page).filter({ hasText: noteTitle });
    for (let i = 0; i < 2; i += 1) {
      await expect(expandedCards.nth(i).locator('blockquote')).toContainText('bussola-oculta-m09');
    }

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(allCanvasNodes(page)).toHaveCount(1);
    await expect(reloadedCollapsedNote.locator('blockquote')).toContainText('bussola-oculta-m09');

    // Recarga final confirma persistência do estado expandido
    await waitForSaved(page);
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    const finalNote = allCanvasNodes(page).filter({ hasText: noteTitle }).first();
    await expect(finalNote).toContainText(noteTitle);
    await expect(finalNote.locator('blockquote')).toContainText('bussola-oculta-m09');
    await expect(finalNote.locator('ul li')).toHaveText(['Boia norte', 'Boia sul']);

    expect(errors).toEqual([]);
  });
});
