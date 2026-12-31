import { expect, test, type Locator, type Page } from '@playwright/test';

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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createProjectButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Novo projeto', exact: true });
}

function projectLink(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true });
}

function projectListItem(page: Page, name: string): Locator {
  return page
    .locator('li')
    .filter({ has: projectLink(page, name) })
    .first();
}

function dashboardSearchInput(page: Page): Locator {
  return page.getByRole('searchbox');
}

function clearSearchButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Limpar busca' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

function canvasTree(page: Page): Locator {
  return page.getByRole('tree', { name: 'Árvore de canvases' });
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

async function waitForSaved(page: Page) {
  await expect(
    page.getByRole('status').filter({ hasText: 'Salvo localmente' }),
  ).toBeVisible({ timeout: 10_000 });
}

async function startPersonalProject(
  page: Page,
  projectName: string,
  canvasName = 'Início',
) {
  await createProjectButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  const path = breadcrumbNav(page);
  await expect(path.getByText(projectName, { exact: true })).toBeVisible();
  await expect(path.getByText(canvasName, { exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
}

async function openNavPanel(page: Page) {
  if ((await navPanel(page).count()) === 0) {
    await page.getByRole('button', { name: /Abrir painel de navegação/i }).click();
  }
  await expect(navPanel(page)).toBeVisible();
}

async function closeNavPanel(page: Page) {
  if ((await navPanel(page).count()) > 0) {
    await navPanel(page).getByRole('button', { name: 'Fechar painel de navegação' }).click();
    await expect(navPanel(page)).toHaveCount(0);
  }
}

async function createSubcanvas(
  page: Page,
  name: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Mais', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Criar subcanvas' }).click();
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: point });

  const dialog = page.getByRole('dialog', { name: 'Criar subcanvas' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Criar subcanvas' }).click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: name });
  await expect(card).toHaveCount(1);
  await expect(card).toHaveClass(/nexora-subcanvas-card/);
  await waitForSaved(page);
  return card;
}

async function createRootCanvasFromDialog(page: Page, rootName: string) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('textbox').first();
  await expect(input).toBeFocused();
  await input.fill(rootName);
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toHaveCount(0);
}

async function ensureChildLinkVisibleInProjectView(
  projectItem: Locator,
  childName: string,
): Promise<Locator> {
  const childLink = projectItem
    .getByRole('link', { name: new RegExp(escapeRegExp(childName)) })
    .first();

  if ((await childLink.count()) > 0 && (await childLink.isVisible())) {
    return childLink;
  }

  const collapsedToggles = projectItem.locator('button[aria-expanded="false"]');
  const toggleCount = await collapsedToggles.count();
  for (let index = 0; index < toggleCount; index += 1) {
    const toggle = collapsedToggles.first();
    if (await toggle.isVisible()) {
      await toggle.click();
      if ((await childLink.count()) > 0 && (await childLink.isVisible())) {
        return childLink;
      }
    }
  }

  await expect(childLink).toBeVisible();
  return childLink;
}

test.describe('C1 · M01 — Busca junto a Recentes no Dashboard', () => {
  test('posiciona busca entre retomada e Recentes, valida vazio, sem resultados, limpar, foco e largura de 640 px', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Estado inicial sem projetos pessoais
    await page.goto('/');
    await expect(page.getByText('Crie seu primeiro projeto')).toBeVisible();

    // Cria dois projetos fictícios para validar retomada, busca e filtragem
    await startPersonalProject(page, 'Caderno Solar', 'Mapa de Campo');
    await breadcrumbNav(page).getByRole('button', { name: 'Caderno Solar' }).click();
    await expect(page).toHaveURL(/\/$/);

    await startPersonalProject(page, 'Diário Litoral', 'Rota da Costa');
    await breadcrumbNav(page).getByRole('button', { name: 'Diário Litoral' }).click();
    await expect(page).toHaveURL(/\/$/);

    const resumeLink = page.getByRole('link', { name: 'Retomar canvas' });
    const search = dashboardSearchInput(page);
    const recentsHeading = page.getByRole('heading', { name: 'Recentes', exact: true });

    await expect(resumeLink).toBeVisible();
    await expect(search).toBeVisible();
    await expect(recentsHeading).toBeVisible();
    await expect(projectLink(page, 'Caderno Solar')).toBeVisible();
    await expect(projectLink(page, 'Diário Litoral')).toBeVisible();
    await expect(clearSearchButton(page)).toHaveCount(0);

    // Garante posicionamento entre a área de retomada e a seção Recentes
    const resumeBox = await resumeLink.boundingBox();
    const searchBox = await search.boundingBox();
    const recentsBox = await recentsHeading.boundingBox();
    expect(resumeBox).not.toBeNull();
    expect(searchBox).not.toBeNull();
    expect(recentsBox).not.toBeNull();
    expect(searchBox!.y).toBeGreaterThanOrEqual(resumeBox!.y + resumeBox!.height - 2);
    expect(searchBox!.y + searchBox!.height).toBeLessThanOrEqual(recentsBox!.y + 2);

    // Busca vazia (somente espaços) mantém Recentes
    await search.focus();
    await expect(search).toBeFocused();
    await search.fill('   ');
    await expect(recentsHeading).toBeVisible();
    await expect(page.getByRole('heading', { name: /Resultados/i })).toHaveCount(0);
    await expect(projectLink(page, 'Caderno Solar')).toBeVisible();
    await expect(projectLink(page, 'Diário Litoral')).toBeVisible();

    // Digitar termo substitui Recentes por Resultados e filtra os projetos
    await search.fill('Solar');
    await expect(recentsHeading).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Resultados/i })).toBeVisible();
    await expect(projectLink(page, 'Caderno Solar')).toBeVisible();
    await expect(projectLink(page, 'Diário Litoral')).toHaveCount(0);
    await expect(clearSearchButton(page)).toBeVisible();

    // Termo sem correspondência exibe estado vazio de busca
    await search.fill('termo-inexistente-c1');
    await expect(page.getByRole('heading', { name: /Resultados/i })).toBeVisible();
    await expect(page.getByText(/nenhum .*encontrad/i)).toBeVisible();
    await expect(projectLink(page, 'Caderno Solar')).toHaveCount(0);
    await expect(projectLink(page, 'Diário Litoral')).toHaveCount(0);

    // Limpar busca restaura Recentes e devolve o foco ao campo
    await clearSearchButton(page).click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(clearSearchButton(page)).toHaveCount(0);
    await expect(recentsHeading).toBeVisible();
    await expect(projectLink(page, 'Caderno Solar')).toBeVisible();
    await expect(projectLink(page, 'Diário Litoral')).toBeVisible();

    // Validação em largura compacta de 640 px
    await page.setViewportSize({ width: 640, height: 720 });
    const [compactResumeHandle, compactSearchHandle, compactRecentsHandle] = await Promise.all([
      resumeLink.elementHandle(),
      search.elementHandle(),
      recentsHeading.elementHandle(),
    ]);

    type CompactBox = { x: number; y: number; width: number; height: number };
    type CompactSnapshot = {
      scrollWidth: number;
      resume: CompactBox;
      search: CompactBox;
      recents: CompactBox;
    };
    let previousSnapshotKey: string | null = null;
    let compactSnapshot: CompactSnapshot | null = null;

    await expect
      .poll(
        async () => {
          const snapshot = await page.evaluate(
            ([resume, searchInput, recents]) => {
              if (!resume || !searchInput || !recents) return null;
              const toBox = (el: Element) => {
                const rect = el.getBoundingClientRect();
                return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
              };
              return {
                scrollWidth: document.documentElement.scrollWidth,
                resume: toBox(resume),
                search: toBox(searchInput),
                recents: toBox(recents),
              };
            },
            [compactResumeHandle, compactSearchHandle, compactRecentsHandle] as const,
          );
          const key = snapshot ? JSON.stringify(snapshot) : null;
          if (snapshot && key === previousSnapshotKey) {
            compactSnapshot = snapshot;
            return true;
          }
          previousSnapshotKey = key;
          return false;
        },
        { timeout: 5_000, intervals: [50, 100, 200] },
      )
      .toBe(true);

    const compact = compactSnapshot as CompactSnapshot | null;
    expect(compact).not.toBeNull();
    const compactResumeBox = compact!.resume;
    const compactSearchBox = compact!.search;
    const compactRecentsBox = compact!.recents;
    expect(compact!.scrollWidth).toBeLessThanOrEqual(641);
    expect(compactSearchBox.x).toBeGreaterThanOrEqual(-1);
    expect(compactSearchBox.x + compactSearchBox.width).toBeLessThanOrEqual(641);
    expect(compactSearchBox.y).toBeGreaterThanOrEqual(
      compactResumeBox.y + compactResumeBox.height - 2,
    );
    expect(compactSearchBox.y + compactSearchBox.height).toBeLessThanOrEqual(
      compactRecentsBox.y + 2,
    );

    await search.fill('inexistente-640');
    await expect(page.getByText(/nenhum .*encontrad/i)).toBeVisible();
    await expect(clearSearchButton(page)).toBeVisible();
    await clearSearchButton(page).click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(recentsHeading).toBeVisible();
    await expect(projectLink(page, 'Caderno Solar')).toBeVisible();

    expect(errors).toEqual([]);
  });
});

test.describe('C1 · M02 e M03 — Visão de projeto, raízes, hierarquia e demonstração', () => {
  test('cria segunda raiz a partir de um filho, cancela terceira, valida recarga e expande visão do projeto no Dashboard', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const projectName = 'Atlas C1';
    const firstRoot = 'Mapa Principal';
    const firstChild = 'Setor Leste';
    const secondRoot = 'Anexo Sul';
    const secondChild = 'Bacia Inferior';
    const cancelledRoot = 'Raiz Cancelada';
    const dashboardCreatedRoot = 'Caderno de Campo';

    // 1. Cria projeto pessoal e um subcanvas filho seguindo o fluxo existente
    await page.goto('/');
    await startPersonalProject(page, projectName, firstRoot);

    const firstChildCard = await createSubcanvas(page, firstChild, { x: 620, y: 220 });

    // Entra no subcanvas filho
    await firstChildCard.dblclick();
    await expect(breadcrumbNav(page).getByText(firstRoot, { exact: true })).toBeVisible();
    await expect(breadcrumbNav(page).getByText(firstChild, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // 2. Estando dentro do filho, cria uma segunda raiz pela navegação do editor
    await openNavPanel(page);
    const editorNewRootBtn = navPanel(page).getByRole('button', {
      name: 'Novo canvas principal',
    });
    await expect(editorNewRootBtn).toBeVisible();
    await editorNewRootBtn.click();

    const createRootDialog = page.getByRole('dialog');
    await expect(createRootDialog).toBeVisible();
    await expect(createRootDialog).toContainText(projectName);
    await createRootCanvasFromDialog(page, secondRoot);

    // Confirma que a nova raiz abriu no nível principal (sem herdar pai do filho anterior)
    await expect(breadcrumbNav(page).getByText(secondRoot, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(breadcrumbNav(page)).not.toContainText(firstRoot);
    await expect(breadcrumbNav(page)).not.toContainText(firstChild);

    // Cria um filho também na segunda raiz para testar duas raízes com filhos no mesmo projeto
    await closeNavPanel(page);
    await createSubcanvas(page, secondChild, { x: 620, y: 240 });

    // 3. Inicia uma terceira raiz e cancela sem gravar
    await openNavPanel(page);
    await navPanel(page).getByRole('button', { name: 'Novo canvas principal' }).click();
    const cancelDialog = page.getByRole('dialog');
    await expect(cancelDialog).toBeVisible();
    await cancelDialog.getByRole('textbox').first().fill(cancelledRoot);
    await cancelDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(cancelDialog).toHaveCount(0);

    // Confirma árvore antes da recarga
    await openNavPanel(page);
    const treeBeforeReload = canvasTree(page);
    const firstRootBranchBefore = treeBeforeReload
      .locator('> li')
      .filter({ has: page.getByRole('button', { name: firstRoot, exact: true }) });
    const secondRootBranchBefore = treeBeforeReload
      .locator('> li')
      .filter({ has: page.getByRole('button', { name: secondRoot, exact: true }) });

    await expect(firstRootBranchBefore).toHaveCount(1);
    await expect(
      firstRootBranchBefore.getByRole('button', { name: firstChild, exact: true }),
    ).toBeVisible();
    await expect(secondRootBranchBefore).toHaveCount(1);
    await expect(
      secondRootBranchBefore.getByRole('button', { name: secondChild, exact: true }),
    ).toBeVisible();
    await expect(treeBeforeReload.getByRole('button', { name: cancelledRoot })).toHaveCount(0);

    // Recarrega e confirma persistência da árvore e ausência da raiz cancelada
    await page.reload();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(breadcrumbNav(page).getByText(secondRoot, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await openNavPanel(page);
    const treeAfterReload = canvasTree(page);
    const firstRootBranchAfter = treeAfterReload
      .locator('> li')
      .filter({ has: page.getByRole('button', { name: firstRoot, exact: true }) });
    const secondRootBranchAfter = treeAfterReload
      .locator('> li')
      .filter({ has: page.getByRole('button', { name: secondRoot, exact: true }) });

    await expect(firstRootBranchAfter).toHaveCount(1);
    await expect(
      firstRootBranchAfter.getByRole('button', { name: firstChild, exact: true }),
    ).toBeVisible();
    await expect(secondRootBranchAfter).toHaveCount(1);
    await expect(
      secondRootBranchAfter.getByRole('button', { name: secondChild, exact: true }),
    ).toBeVisible();
    await expect(treeAfterReload.getByRole('button', { name: cancelledRoot })).toHaveCount(0);

    // 4. Volta ao Dashboard e valida a visão expansível do projeto
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);

    // Duas raízes com filhos não podem aparecer como projetos separados
    await expect(projectLink(page, projectName)).toHaveCount(1);
    await expect(projectLink(page, firstRoot)).toHaveCount(0);
    await expect(projectLink(page, secondRoot)).toHaveCount(0);

    const projectItem = projectListItem(page, projectName);
    const expandButton = page.getByRole('button', {
      name: `Canvases do projeto ${projectName}`,
    });
    await expect(expandButton).toBeVisible();
    await expandButton.click();
    await expect(expandButton).toHaveAttribute('aria-expanded', 'true');

    // Verifica raízes, hierarquia de filhos e links diretos
    const firstRootLink = projectItem
      .getByRole('link', { name: new RegExp(escapeRegExp(firstRoot)) })
      .first();
    const secondRootLink = projectItem
      .getByRole('link', { name: new RegExp(escapeRegExp(secondRoot)) })
      .first();

    await expect(firstRootLink).toBeVisible();
    await expect(secondRootLink).toBeVisible();
    await expect(firstRootLink).toHaveAttribute('href', /\/workspaces\/.+\/canvases\/.+/);
    await expect(secondRootLink).toHaveAttribute('href', /\/workspaces\/.+\/canvases\/.+/);
    await expect(
      projectItem.getByRole('link', { name: new RegExp(escapeRegExp(cancelledRoot)) }),
    ).toHaveCount(0);

    const firstChildLink = await ensureChildLinkVisibleInProjectView(projectItem, firstChild);
    const secondChildLink = await ensureChildLinkVisibleInProjectView(projectItem, secondChild);
    await expect(firstChildLink).toHaveAttribute('href', /\/workspaces\/.+\/canvases\/.+/);
    await expect(secondChildLink).toHaveAttribute('href', /\/workspaces\/.+\/canvases\/.+/);

    // Abre a primeira raiz diretamente pelo link na visão expandida
    await firstRootLink.click();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(breadcrumbNav(page).getByText(firstRoot, { exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(breadcrumbNav(page)).not.toContainText(secondRoot);

    // 5. Retorna ao Dashboard e cria nova raiz a partir da visão expandida do projeto
    await breadcrumbNav(page).getByRole('button', { name: projectName }).click();
    await expect(page).toHaveURL(/\/$/);

    const expandAgainButton = page.getByRole('button', {
      name: `Canvases do projeto ${projectName}`,
    });
    await expandAgainButton.click();
    await expect(expandAgainButton).toHaveAttribute('aria-expanded', 'true');

    const refreshedProjectItem = projectListItem(page, projectName);
    const dashboardNewRootBtn = refreshedProjectItem.getByRole('button', {
      name: 'Novo canvas principal',
    });
    await expect(dashboardNewRootBtn).toBeVisible();
    await dashboardNewRootBtn.click();

    await createRootCanvasFromDialog(page, dashboardCreatedRoot);
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(
      breadcrumbNav(page).getByText(dashboardCreatedRoot, { exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(breadcrumbNav(page)).not.toContainText(firstRoot);
    await expect(breadcrumbNav(page)).not.toContainText(secondRoot);

    // Recarrega e confirma a terceira raiz criada pelo Dashboard
    await page.reload();
    await expect(
      breadcrumbNav(page).getByText(dashboardCreatedRoot, { exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await openNavPanel(page);
    await expect(
      canvasTree(page).getByRole('button', { name: dashboardCreatedRoot, exact: true }),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('respeita as restrições da demonstração no Dashboard e na navegação do editor', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const errors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.goto('/demo');
    await expect(projectLink(page, 'Mar de Vidro')).toBeVisible();
    await expect(createProjectButton(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Importar projeto' })).toHaveCount(0);

    // Expande a visão de canvases da demonstração e confirma ausência de criação de raiz
    const demoExpandButton = page.getByRole('button', {
      name: 'Canvases do projeto Mar de Vidro',
    });
    await expect(demoExpandButton).toBeVisible();
    await demoExpandButton.click();
    await expect(demoExpandButton).toHaveAttribute('aria-expanded', 'true');

    const demoItem = projectListItem(page, 'Mar de Vidro');
    const portLink = demoItem.getByRole('link', { name: /Porto das Brumas/i }).first();
    await expect(portLink).toBeVisible();
    await expect(
      demoItem.getByRole('button', { name: 'Novo canvas principal' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Novo canvas principal' }),
    ).toHaveCount(0);

    // Abre a demonstração pelo link direto e confirma ausência da ação no painel de navegação
    await portLink.click();
    await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
    await expect(
      breadcrumbNav(page).getByText('Porto das Brumas', { exact: true }),
    ).toHaveAttribute('aria-current', 'page');

    await openNavPanel(page);
    await expect(
      navPanel(page).getByRole('button', { name: 'Novo canvas principal' }),
    ).toHaveCount(0);
    await expect(navPanel(page).getByRole('button', { name: 'Novo canvas' })).toHaveCount(0);

    // Confirma isolamento: Mar de Vidro não aparece nos projetos pessoais
    await breadcrumbNav(page).getByRole('button', { name: 'Mar de Vidro' }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await page.getByRole('link', { name: 'Meus projetos' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(projectLink(page, 'Mar de Vidro')).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
