import type { Page } from '@playwright/test';

/** Finish the title-only draft before opening the rich-text editor. */
export async function addDescription(page: Page) {
  await page.getByRole('textbox', { name: 'Título da nota' }).press('Control+Enter');
  const note = page.locator('.nexora-note-card[data-selected="true"]');
  await note.hover();
  await note.getByRole('button', { name: 'Adicionar descrição' }).click();
}
