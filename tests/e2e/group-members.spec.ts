import { expect, test, type Locator, type Page } from '@playwright/test';

const IDS = {
  saltGroup: 'rota-do-sal',
  saltIslandRef: 'referencia-ilha-do-sal',
  lanternMarket: 'mercado-das-lanternas',
  dock: 'cais-velho',
  saltMarketEdge: 'sal-mercado',
  marketDockEdge: 'mercado-cais',
  signalEdge: 'sinaliza',
} as const;

const UPDATED_GROUP_NAME = 'Rota do sal e das lanternas';
const UPDATED_GROUP_COLOR = '#C49A45';
const UPDATED_GROUP_RGBA = 'rgba(196, 154, 69, 0.25)';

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

function groupById(page: Page, id: string): Locator {
  return page.getByTestId(`group-${id}`);
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function groupControls(page: Page): Locator {
  return page.locator('.nexora-group-controls');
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

test.describe('F06 — Edição e membros do grupo Rota do sal', () => {
  test('edita nome e estilo, adiciona e remove membro, cancela e confirma dissolução, desfaz e recarrega', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await openPortoDirect(page);

    const saltGroup = groupById(page, IDS.saltGroup);
    const controls = groupControls(page);

    // 1. Seleciona o grupo demo Rota do sal e abre o painel de edição.
    await expect(saltGroup).toBeVisible();
    await saltGroup.locator('.nexora-group-title').click();
    await expect(controls).toBeVisible();
    await expect(controls).toContainText('Rota do sal');
    await expect(controls).toContainText('2 cartões');

    // 2. Edita nome, cor e opacidade e salva.
    await controls.getByRole('button', { name: /^Editar grupo$/i }).click();

    const nameInput = controls.getByLabel(/Nome do grupo/i);
    await expect(nameInput).toBeVisible();
    await nameInput.fill(UPDATED_GROUP_NAME);

    const colorInput = controls.getByLabel(/^Cor$/i);
    await expect(colorInput).toBeVisible();
    await colorInput.fill(UPDATED_GROUP_COLOR);

    await controls.getByRole('button', { name: '25%', exact: true }).click();
    await controls.getByRole('button', { name: /^Salvar$/i }).click();

    await expect(saltGroup.locator('.nexora-group-title')).toHaveText(UPDATED_GROUP_NAME);
    await expect(saltGroup).toHaveAttribute('data-fill-opacity', '25');
    await expect(saltGroup).toHaveCSS('background-color', UPDATED_GROUP_RGBA);

    // 3. Reabre o painel, adiciona um cartão elegível (Cais Velho) e depois o remove sem dissolver.
    await controls.getByRole('button', { name: /^Editar grupo$/i }).click();
    await expect(controls.getByRole('heading', { name: 'Membros (2)' })).toBeVisible();

    const addDockButton = controls.getByRole('button', {
      name: 'Adicionar Cais Velho ao grupo',
    });
    await expect(addDockButton).toBeVisible();
    await addDockButton.click();

    await expect(controls).toContainText('3 cartões');
    await expect(controls.getByRole('heading', { name: 'Membros (3)' })).toBeVisible();
    await expect(addDockButton).toHaveCount(0);

    const removeDockButton = controls.getByRole('button', {
      name: 'Remover Cais Velho do grupo',
    });
    await expect(removeDockButton).toBeVisible();
    await removeDockButton.click();

    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(controls).toContainText('2 cartões');
    await expect(controls.getByRole('heading', { name: 'Membros (2)' })).toBeVisible();
    await expect(addDockButton).toBeVisible();

    // 4. Tenta remover um membro do grupo de 2, cancela e depois confirma a dissolução.
    const removeMarketButton = controls.getByRole('button', {
      name: 'Remover Mercado das Lanternas do grupo',
    });
    await removeMarketButton.click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Remover cartão e dissolver grupo');
    await dialog.getByRole('button', { name: /^Cancelar$/i }).click();

    await expect(dialog).toHaveCount(0);
    await expect(saltGroup).toBeVisible();
    await expect(controls).toContainText('2 cartões');
    await expect(controls.getByRole('heading', { name: 'Membros (2)' })).toBeVisible();

    await removeMarketButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Remover do grupo$/i }).click();

    // 5. Confirma o grupo dissolvido com todos os cartões e conexões intactos.
    await expect(dialog).toHaveCount(0);
    await expect(saltGroup).toHaveCount(0);
    await expect(page.locator('.nexora-group-frame')).toHaveCount(0);
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(nodeById(page, IDS.saltIslandRef)).toBeVisible();
    await expect(nodeById(page, IDS.lanternMarket)).toBeVisible();
    await expect(nodeById(page, IDS.dock)).toBeVisible();
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.locator(`path[id="${IDS.saltMarketEdge}"]`)).toHaveCount(1);
    await expect(page.locator(`path[id="${IDS.marketDockEdge}"]`)).toHaveCount(1);
    await expect(page.getByTestId(`edge-label-${IDS.signalEdge}`)).toHaveText('sinaliza');

    // 6. Desfaz a dissolução, aguarda gravação e confirma o nome e estilo preservados após recarregar.
    const undo = page.getByRole('button', { name: 'Desfazer' });
    await expect(undo).toBeEnabled();
    await undo.click();

    await expect(saltGroup).toBeVisible();
    await expect(saltGroup.locator('.nexora-group-title')).toHaveText(UPDATED_GROUP_NAME);
    await expect(saltGroup).toHaveAttribute('data-fill-opacity', '25');
    await expect(saltGroup).toHaveCSS('background-color', UPDATED_GROUP_RGBA);

    await waitForSaved(page);
    await page.reload();
    await expect(nodeById(page, IDS.dock)).toBeVisible({ timeout: 15_000 });

    await expect(page.locator('.nexora-group-frame')).toHaveCount(1);
    await expect(saltGroup).toBeVisible();
    await expect(saltGroup.locator('.nexora-group-title')).toHaveText(UPDATED_GROUP_NAME);
    await expect(saltGroup).toHaveAttribute('data-fill-opacity', '25');
    await expect(saltGroup).toHaveCSS('background-color', UPDATED_GROUP_RGBA);
    await expect(allCanvasNodes(page)).toHaveCount(6);
    await expect(allCanvasEdges(page)).toHaveCount(4);
    await expect(page.locator(`path[id="${IDS.saltMarketEdge}"]`)).toHaveCount(1);
    await expect(page.locator(`path[id="${IDS.marketDockEdge}"]`)).toHaveCount(1);

    expect(errors).toEqual([]);
  });
});
