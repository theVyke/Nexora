import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  dock: 'cais-velho',
  lanternMarket: 'mercado-das-lanternas',
} as const;

const EXISTING_NOTE_MARKDOWN = [
  '## Mapa das lanternas',
  '',
  'Consulte [Guia do porto](https://example.com/porto) com ==alerta de maré== e `farol()`.',
  '',
  'Texto sem <b>html cru</b> e [bloqueado](javascript:alert(1)).',
  '',
  '- Sinal oeste',
  '- Sinal leste',
  '',
  '1. Acender a torre',
  '2. Registrar no diário',
  '',
  '> Neblina densa antes da maré.',
  '',
  '```',
  'const claroes = 3',
  '```',
].join('\n');

const NEW_NOTE_TITLE = 'Caderno de bordo';

const NEW_NOTE_MARKDOWN = [
  '## Rota da névoa',
  '',
  'Ver [Carta náutica](https://example.com/carta) e ==sinal duplo== com `sonar()`.',
  '',
  '- Boia norte',
  '- Boia sul',
  '',
  '1. Conferir bússola',
  '2. Anotar maré',
  '',
  '> Manter rumo constante.',
  '',
  '```',
  'const rumo = 42',
  '```',
].join('\n');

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

function noteTitleInput(page: Page): Locator {
  return page.getByLabel('Título da nota');
}

function noteBodyTextbox(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Conteúdo da nota' });
}

function markdownToggleButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Markdown', exact: true });
}

async function openMarkdownMode(page: Page) {
  const toggle = markdownToggleButton(page);
  if (!(await toggle.isVisible())) {
    await page.locator('.nexora-note-editor-formatbar').getByRole('button', { name: 'Mais', exact: true }).click();
  }
  await toggle.click();
}

function markdownTextarea(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Markdown', exact: true });
}

function applyMarkdownButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Aplicar Markdown', exact: true });
}

function deleteCardDialog(page: Page): Locator {
  return page.locator('[role="alertdialog"], [role="dialog"]').filter({
    has: page.getByRole('heading', { name: 'Excluir cartão' }),
  });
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

async function clickPanePoint(page: Page, x: number, y: number) {
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: { x, y } });
}

async function expectBoardShortcutsIsolated(page: Page, target: Locator, expectedNodes: number) {
  await target.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Delete');
  await expect(allCanvasNodes(page)).toHaveCount(expectedNodes);
  await expect(deleteCardDialog(page)).toHaveCount(0);
  await expect(noteTitleInput(page)).toBeVisible();
}

async function expectFormattedContent(
  container: Locator,
  expected: {
    heading: string;
    linkText: string;
    linkHref: string;
    highlight: string;
    inlineCode: string;
    bullets: string[];
    ordered: string[];
    quote: string;
    codeBlock: string;
  },
) {
  await expect(container.getByRole('heading', { name: expected.heading })).toBeVisible();
  const link = container.getByRole('link', { name: expected.linkText });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', expected.linkHref);
  await expect(container.locator('mark').filter({ hasText: expected.highlight })).toBeVisible();
  await expect(container.locator('code').filter({ hasText: expected.inlineCode })).toBeVisible();
  await expect(container.locator('ul li')).toHaveText(expected.bullets);
  await expect(container.locator('ol li')).toHaveText(expected.ordered);
  await expect(container.locator('blockquote')).toContainText(expected.quote);
  await expect(container.locator('pre code')).toContainText(expected.codeBlock);
}

test.describe('F08.1 — Formatação rica e Markdown em notas', () => {
  test('edita nota existente com Markdown, preserva após recarga/reabertura e isola Ctrl+D e Delete', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await expect(allCanvasNodes(page)).toHaveCount(6);
    const note = nodeById(page, IDS.lanternMarket);
    await note.dblclick();

    await expect(noteTitleInput(page)).toHaveValue('Mercado das Lanternas');
    await expect(noteBodyTextbox(page)).toContainText('Ao cair da tarde');

    // Atalhos do quadro durante a edição rica não duplicam nem excluem cartões.
    await expectBoardShortcutsIsolated(page, noteBodyTextbox(page), 6);

    await openMarkdownMode(page);
    const mdInput = markdownTextarea(page);
    await expect(mdInput).toBeVisible();
    await expect(mdInput).toHaveValue(/Ao cair da tarde/);

    // Atalhos do quadro na textarea Markdown também permanecem isolados.
    await expectBoardShortcutsIsolated(page, mdInput, 6);

    await mdInput.fill(EXISTING_NOTE_MARKDOWN);
    await applyMarkdownButton(page).click();

    await expect(mdInput).toHaveCount(0);
    await expect(noteBodyTextbox(page)).toBeVisible();

    const expectedExisting = {
      heading: 'Mapa das lanternas',
      linkText: 'Guia do porto',
      linkHref: 'https://example.com/porto',
      highlight: 'alerta de maré',
      inlineCode: 'farol()',
      bullets: ['Sinal oeste', 'Sinal leste'],
      ordered: ['Acender a torre', 'Registrar no diário'],
      quote: 'Neblina densa antes da maré.',
      codeBlock: 'const claroes = 3',
    };

    await expectFormattedContent(noteBodyTextbox(page), expectedExisting);

    // Fecha a edição e confirma renderização segura no cartão.
    await noteBodyTextbox(page).press('Control+Enter');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expectFormattedContent(note, expectedExisting);
    await expect(note.locator('b')).toHaveCount(0);
    await expect(note.locator('a[href^="javascript:"]')).toHaveCount(0);

    // Salva, recarrega e confirma persistência.
    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
    await expect(allCanvasNodes(page)).toHaveCount(6);

    const reloadedNote = nodeById(page, IDS.lanternMarket);
    await expectFormattedContent(reloadedNote, expectedExisting);
    await expect(reloadedNote.locator('b')).toHaveCount(0);
    await expect(reloadedNote.locator('a[href^="javascript:"]')).toHaveCount(0);

    // Reabre a nota e confirma preservação no editor rico e na saída Markdown.
    await reloadedNote.dblclick();
    await expect(noteTitleInput(page)).toHaveValue('Mercado das Lanternas');
    await expectFormattedContent(noteBodyTextbox(page), expectedExisting);

    await noteBodyTextbox(page).click();
    await openMarkdownMode(page);
    const reopenedMd = markdownTextarea(page);
    await expect(reopenedMd).toBeVisible();
    await expect(reopenedMd).toHaveValue(/## Mapa das lanternas/);
    await expect(reopenedMd).toHaveValue(/\[Guia do porto\]\(https:\/\/example\.com\/porto\)/);
    await expect(reopenedMd).toHaveValue(/==alerta de maré==/);
    await expect(reopenedMd).toHaveValue(/`farol\(\)`/);
    await expect(reopenedMd).toHaveValue(/> Neblina densa antes da maré\./);
    await expect(reopenedMd).toHaveValue(/const claroes = 3/);

    await page.keyboard.press('Escape');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(6);
    expect(errors).toEqual([]);
  });

  test('cria nova nota com Markdown, persiste após recarga/reabertura e isola Ctrl+D e Delete', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    await expect(allCanvasNodes(page)).toHaveCount(6);

    await canvasToolbar(page).getByRole('button', { name: 'Texto' }).click();
    await clickPanePoint(page, 640, 140);

    await expect(noteTitleInput(page)).toBeFocused();
    await noteTitleInput(page).fill(NEW_NOTE_TITLE);
    await expectBoardShortcutsIsolated(page, noteTitleInput(page), 7);
    await noteTitleInput(page).press('Control+Enter');
    const created = allCanvasNodes(page).filter({ hasText: NEW_NOTE_TITLE }).first();
    await created.hover();
    await created.getByRole('button', { name: 'Adicionar descrição' }).first().click();
    await expect(noteBodyTextbox(page)).toBeVisible();

    await openMarkdownMode(page);
    const mdInput = markdownTextarea(page);
    await expect(mdInput).toBeVisible();
    await mdInput.fill(NEW_NOTE_MARKDOWN);
    await applyMarkdownButton(page).click();

    await expect(mdInput).toHaveCount(0);
    await expect(noteBodyTextbox(page)).toBeVisible();

    const expectedNew = {
      heading: 'Rota da névoa',
      linkText: 'Carta náutica',
      linkHref: 'https://example.com/carta',
      highlight: 'sinal duplo',
      inlineCode: 'sonar()',
      bullets: ['Boia norte', 'Boia sul'],
      ordered: ['Conferir bússola', 'Anotar maré'],
      quote: 'Manter rumo constante.',
      codeBlock: 'const rumo = 42',
    };

    await expectFormattedContent(noteBodyTextbox(page), expectedNew);

    await noteBodyTextbox(page).press('Control+Enter');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(7);

    const createdNote = allCanvasNodes(page).filter({ hasText: NEW_NOTE_TITLE });
    await expect(createdNote).toHaveCount(1);
    await expectFormattedContent(createdNote, expectedNew);

    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });
    await expect(allCanvasNodes(page)).toHaveCount(7);

    const reloadedCreatedNote = allCanvasNodes(page).filter({ hasText: NEW_NOTE_TITLE });
    await expect(reloadedCreatedNote).toHaveCount(1);
    await expectFormattedContent(reloadedCreatedNote, expectedNew);

    await reloadedCreatedNote.dblclick({position:{x:30,y:20}});
    await expect(noteTitleInput(page)).toHaveValue(NEW_NOTE_TITLE);
    await expectFormattedContent(noteBodyTextbox(page), expectedNew);

    await noteBodyTextbox(page).click();
    await openMarkdownMode(page);
    const reopenedMd = markdownTextarea(page);
    await expect(reopenedMd).toBeVisible();
    await expect(reopenedMd).toHaveValue(/## Rota da névoa/);
    await expect(reopenedMd).toHaveValue(/\[Carta náutica\]\(https:\/\/example\.com\/carta\)/);
    await expect(reopenedMd).toHaveValue(/==sinal duplo==/);
    await expect(reopenedMd).toHaveValue(/`sonar\(\)`/);
    await expect(reopenedMd).toHaveValue(/> Manter rumo constante\./);
    await expect(reopenedMd).toHaveValue(/const rumo = 42/);

    // Atalhos do quadro não interferem na digitação da textarea Markdown ao reabrir.
    await expectBoardShortcutsIsolated(page, reopenedMd, 7);

    await page.keyboard.press('Escape');
    await expect(noteTitleInput(page)).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(7);
    expect(errors).toEqual([]);
  });
});
