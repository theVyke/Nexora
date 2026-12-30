import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

const TEST_IMAGE_PATH = fileURLToPath(new URL('../../public/cais-velho.jpg', import.meta.url));
const ASSERT_LEGACY_BETA3 = process.env.NEXORA_ASSERT_BETA3_BASELINE === '1';

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return;
    }
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`);
    }
  });
  return errors;
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

test('T0 · referência sintética (imagem, recorte NX-21 e acesso NX-17)', async ({ page }) => {
  const errors = trackRuntimeErrors(page);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill('T0 Referência Sintética');
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill('Referência');
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  await expect(breadcrumbNav(page).getByText('Referência', { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  const imageBuffer = await readFile(TEST_IMAGE_PATH);
  await canvasToolbar(page).getByRole('button', { name: 'Imagem', exact: true }).click();
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.react-flow__pane').click({ position: { x: 420, y: 260 } }),
  ]);
  await fileChooser.setFiles({
    name: 't0-referencia.jpg',
    mimeType: 'image/jpeg',
    buffer: imageBuffer,
  });

  const card = page.locator('.nexora-image-card').first();
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click({ position: { x: 48, y: 48 } });
  await expect(card).toHaveAttribute('data-selected', 'true');

  // NX-17: verifica presença direta de "Adicionar descrição" no cartão selecionado.
  const directAddDescVisible = await card.getByRole('button', { name: 'Adicionar descrição' }).isVisible();
  test.info().annotations.push({
    type: 'NX-17-baseline',
    description: `Botão "Adicionar descrição" visível diretamente no cartão selecionado: ${directAddDescVisible}`,
  });

  // NX-21: abre "Recortar imagem", apaga "Largura (%)" e registra o valor efetivo exibido.
  const bar = card.getByTestId('contextual-bar');
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Recortar', exact: true }).click();

  const cropDialog = page.getByRole('dialog', { name: 'Recortar imagem' });
  await expect(cropDialog).toBeVisible();

  const widthInput = cropDialog.getByLabel('Largura (%)');
  await expect(widthInput).toHaveValue('100');
  await widthInput.fill('');
  const observedWidthAfterClear = await widthInput.inputValue();

  const heightInput = cropDialog.getByLabel('Altura (%)');
  await expect(heightInput).toHaveValue('100');
  await heightInput.fill('');
  const observedHeightAfterClear = await heightInput.inputValue();

  test.info().annotations.push({
    type: 'NX-21-baseline',
    description: `Após limpar Largura (%)="${observedWidthAfterClear}", Altura (%)="${observedHeightAfterClear}"`,
  });

  // Na suíte regular, tolera correção futura de NX-17/NX-21.
  // Para conferir os comportamentos legados na revisão de referência (beta 3 / 79c6580),
  // execute com NEXORA_ASSERT_BETA3_BASELINE=1.
  if (ASSERT_LEGACY_BETA3) {
    // Na beta 3 (79c6580), Number('') === 0 força clamp para MIN_CROP_SIZE (0.01 -> "1").
    expect(observedWidthAfterClear).toBe('1');
    expect(observedHeightAfterClear).toBe('1');
    expect(directAddDescVisible).toBe(false);
  }

  await cropDialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(cropDialog).toBeHidden();
  await waitForSaved(page);

  expect(errors, `Erros de execução: ${errors.join('\n')}`).toEqual([]);
});
