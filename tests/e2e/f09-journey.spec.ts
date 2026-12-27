import { addDescription } from './progressive-note';
import { readFile } from 'node:fs/promises';
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';

interface ViewportSpec {
  readonly width: number;
  readonly height: number;
  readonly label: '1440x900' | '1920x1080' | '640x720';
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { width: 1440, height: 900, label: '1440x900' },
  { width: 1920, height: 1080, label: '1920x1080' },
  { width: 640, height: 720, label: '640x720' },
];

const DEMO_IDS = {
  dock: 'cais-velho',
  lighthouseCard: 'cartao-farol-do-norte',
} as const;

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_LOCAL_PROTOCOLS = new Set(['data:', 'blob:', 'about:']);

const braveExecutablePath = process.env.NEXORA_BRAVE?.trim() || undefined;

if (braveExecutablePath) {
  test.use({
    channel: undefined,
    launchOptions: {
      executablePath: braveExecutablePath,
    },
  });
}

function buildPersistentLaunchOptions(baseURL: string, viewport: Pick<ViewportSpec, 'width' | 'height'>) {
  return {
    ...(braveExecutablePath
      ? { executablePath: braveExecutablePath }
      : { channel: 'msedge' as const }),
    headless: true,
    baseURL,
    viewport: { width: viewport.width, height: viewport.height },
  };
}

function assertLocalhostBaseUrl(baseURL: string | undefined): string {
  expect(baseURL, 'A URL base dos testes F09 deve apontar para um servidor local.').toBeTruthy();
  const parsed = new URL(baseURL!);
  expect(
    LOCAL_HOSTS.has(parsed.hostname),
    `Esperava origem localhost para F09, mas recebeu: ${parsed.hostname}`,
  ).toBe(true);
  return baseURL!;
}

async function blockExternalInternet(context: BrowserContext): Promise<string[]> {
  const blockedExternalUrls: string[] = [];

  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    // Excluir da contagem apenas o script injetado pelo antivírus local, mantendo a rede bloqueada.
    if (requestUrl.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/')) return route.abort('internetdisconnected');
    let parsed: URL;
    try {
      parsed = new URL(requestUrl);
    } catch {
      blockedExternalUrls.push(requestUrl);
      await route.abort('internetdisconnected');
      return;
    }

    if (ALLOWED_LOCAL_PROTOCOLS.has(parsed.protocol)) {
      await route.continue();
      return;
    }

    const isHttpOrWs =
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'ws:' ||
      parsed.protocol === 'wss:';

    if (isHttpOrWs && LOCAL_HOSTS.has(parsed.hostname)) {
      await route.continue();
      return;
    }

    blockedExternalUrls.push(requestUrl);
    await route.abort('internetdisconnected');
  });

  return blockedExternalUrls;
}

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.location().url.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/')) {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function requireBox(locator: Locator, description: string): Promise<Box> {
  await expect(locator, `Esperava ${description} visível.`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `Não foi possível medir ${description}.`).not.toBeNull();
  return box!;
}

function expectInsideViewport(box: Box, viewport: ViewportSpec, description: string) {
  expect(box.x, `${description} ultrapassou a borda esquerda em ${viewport.label}`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${description} ultrapassou o topo em ${viewport.label}`).toBeGreaterThanOrEqual(-1);
  expect(
    box.x + box.width,
    `${description} ultrapassou a borda direita em ${viewport.label}`,
  ).toBeLessThanOrEqual(viewport.width + 1);
  expect(
    box.y + box.height,
    `${description} ultrapassou a base em ${viewport.label}`,
  ).toBeLessThanOrEqual(viewport.height + 1);
}

function canvasToolbar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
}

function breadcrumbNav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Caminho do canvas' });
}

function navPanel(page: Page): Locator {
  return page.getByRole('complementary', { name: 'Navegação do projeto' });
}

function allCanvasNodes(page: Page): Locator {
  return page.locator('[data-testid^="node-"]');
}

function allCanvasEdges(page: Page): Locator {
  return page.locator('.react-flow__edge');
}

function createProjectButton(page: Page): Locator {
  return page.getByRole('button', { name: /Novo projeto/i });
}

function settingsButton(page: Page): Locator {
  return page.getByRole('button', { name: /Configura/i }).first();
}

function navToggleButton(page: Page): Locator {
  return page.getByRole('button', { name: /painel de navegação/i }).first();
}

async function waitForSaved(page: Page) {
  await expect(
    page.locator('[role="status"]').filter({ hasText: /Salvo/i }).first(),
  ).toBeVisible({ timeout: 10_000 });
}

async function expectNoHorizontalOverflow(page: Page, viewport: ViewportSpec) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(
    scrollWidth,
    `Overflow horizontal detectado em ${viewport.label}: ${scrollWidth}px > ${viewport.width}px`,
  ).toBeLessThanOrEqual(viewport.width + 1);
}

async function expectEditorOverlaysClear(page: Page, viewport: ViewportSpec) {
  const topLeftBox = await requireBox(page.locator('.nx-ws-topbar > .nx-ws-bar:first-child'), 'barra superior esquerda');
  const topRightBox = await requireBox(page.locator('.nx-ws-bar-right'), 'barra superior direita');
  const zoomBox = await requireBox(page.locator('.nexora-zoom-controls'), 'controles de zoom');
  const toolbarBox = await requireBox(canvasToolbar(page), 'barra de ferramentas');
  const minimapBox = await requireBox(page.getByTestId('minimap-toggle'), 'controle do minimapa');

  expectInsideViewport(topLeftBox, viewport, 'barra superior esquerda');
  expectInsideViewport(topRightBox, viewport, 'barra superior direita');
  expectInsideViewport(zoomBox, viewport, 'controles de zoom');
  expectInsideViewport(toolbarBox, viewport, 'barra de ferramentas');
  expectInsideViewport(minimapBox, viewport, 'controle do minimapa');

  expect(boxesOverlap(topLeftBox, topRightBox), `Sobreposição no cabeçalho em ${viewport.label}`).toBe(false);
  expect(boxesOverlap(zoomBox, toolbarBox), `Sobreposição entre zoom e toolbar em ${viewport.label}`).toBe(false);
  expect(boxesOverlap(toolbarBox, minimapBox), `Sobreposição entre toolbar e minimapa em ${viewport.label}`).toBe(false);
  expect(boxesOverlap(zoomBox, minimapBox), `Sobreposição entre zoom e minimapa em ${viewport.label}`).toBe(false);
  expect(boxesOverlap(topLeftBox, toolbarBox), `Sobreposição entre topo esquerdo e toolbar em ${viewport.label}`).toBe(false);
  expect(boxesOverlap(topRightBox, toolbarBox), `Sobreposição entre topo direito e toolbar em ${viewport.label}`).toBe(false);
}

async function expectDialogFitsViewport(page: Page, viewport: ViewportSpec) {
  const dialog = page.getByRole('dialog').first();
  const box = await requireBox(dialog, 'diálogo modal');
  expectInsideViewport(box, viewport, 'diálogo modal');
}

async function startPersonalProject(page: Page, projectName: string, canvasName: string) {
  await createProjectButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const projectInput = dialog.getByRole('textbox').nth(0);
  const canvasInput = dialog.getByRole('textbox').nth(1);
  await expect(projectInput).toBeFocused();

  await projectInput.fill(projectName);
  await canvasInput.fill(canvasName);
  await dialog.locator('button[type="submit"]').or(dialog.getByRole('button', { name: /Criar/i })).first().click();

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
  const nav = breadcrumbNav(page);
  await expect(nav.getByText(projectName, { exact: true })).toBeVisible();
  await expect(nav.getByText(canvasName, { exact: true })).toHaveAttribute('aria-current', 'page');
}

async function createNoteAt(
  page: Page,
  title: string,
  body: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Texto', exact: true }).click();
  const pane = page.locator('.react-flow__pane');
  await expect(pane).toBeVisible();
  await pane.click({ position: point });

  const titleInput = page.getByRole('textbox', { name: 'Título da nota' });
  await expect(titleInput).toBeFocused();
  await titleInput.fill(title);
  await addDescription(page);

  const bodyInput = page.getByRole('textbox', { name: 'Conteúdo da nota' });
  await bodyInput.click();
  await bodyInput.fill(body);
  await bodyInput.press('Control+Enter');
  await expect(titleInput).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: title }).first();
  await expect(card).toBeVisible();
  return card;
}

async function createSubcanvasAt(
  page: Page,
  name: string,
  point: { x: number; y: number },
): Promise<Locator> {
  await canvasToolbar(page).getByRole('button', { name: 'Mais', exact: true }).click();
  await page.getByRole('menuitem', { name: /Criar subcanvas/i }).click();
  await page.locator('.react-flow__pane').click({ position: point });

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').first().fill(name);
  await dialog.locator('button[type="submit"]').or(dialog.getByRole('button', { name: /Criar/i })).first().click();
  await expect(dialog).toHaveCount(0);

  const card = allCanvasNodes(page).filter({ hasText: name }).first();
  await expect(card).toBeVisible();
  return card;
}

async function connectCards(page: Page, source: Locator, target: Locator) {
  const connectBtn = canvasToolbar(page).getByRole('button', { name: 'Conectar', exact: true });
  await connectBtn.click();
  await expect(connectBtn).toHaveAttribute('aria-pressed', 'true');

  await source.click();
  await target.click();

  await expect(
    canvasToolbar(page).getByRole('button', { name: 'Selecionar', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
}

async function navigateBreadcrumbTo(page: Page, canvasName: string) {
  const nav = breadcrumbNav(page);
  const directButton = nav.getByRole('button', { name: canvasName, exact: true });
  if ((await directButton.count()) > 0 && (await directButton.first().isVisible())) {
    await directButton.first().click();
    return;
  }

  const ellipsisButton = nav.getByRole('button', { name: /níveis intermediários/i });
  await expect(ellipsisButton).toBeVisible();
  await ellipsisButton.click();
  await page.getByRole('menuitem', { name: canvasName, exact: true }).click();
}

async function exerciseKeyboardAndOverlaysInEditor(page: Page, viewport: ViewportSpec) {
  await expectEditorOverlaysClear(page, viewport);

  // Teclado na toolbar: Home, ArrowRight, End e menu Mais com retorno de foco no Escape
  const toolbar = canvasToolbar(page);
  const selectBtn = toolbar.getByRole('button', { name: 'Selecionar', exact: true });
  const panBtn = toolbar.getByRole('button', { name: 'Mover vista', exact: true });
  const moreBtn = toolbar.getByRole('button', { name: 'Mais', exact: true });

  await selectBtn.focus();
  await expect(selectBtn).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(panBtn).toBeFocused();
  await page.keyboard.press('End');
  await expect(moreBtn).toBeFocused();
  await page.keyboard.press('Enter');

  const moreMenu = page.getByRole('menu', { name: /Mais ferramentas/i });
  await expect(moreMenu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(moreMenu).toHaveCount(0);
  await expect(moreBtn).toBeFocused();

  await page.keyboard.press('Home');
  await expect(selectBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(selectBtn).toHaveAttribute('aria-pressed', 'true');

  // Menu rápido "/" com foco no quadro e cancelamento por Escape
  await page.getByTestId('nexora-board').focus();
  await page.keyboard.press('/');
  const insertMenu = page.getByRole('menu', { name: /Inserir no canvas/i });
  await expect(insertMenu).toBeVisible();
  await expect(insertMenu.getByRole('menuitem', { name: /Texto/i })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(insertMenu).toHaveCount(0);

  // Painel de navegação: alternância de abas por teclado e fechamento por Escape
  await navToggleButton(page).click();
  await expect(navPanel(page)).toBeVisible();
  const canvasesTab = navPanel(page).getByRole('tab', { name: /Canvases/i });
  const elementsTab = navPanel(page).getByRole('tab', { name: /Elementos/i });
  await canvasesTab.focus();
  await expect(canvasesTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(elementsTab).toBeFocused();
  await expect(elementsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(canvasesTab).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(navPanel(page)).toHaveCount(0);

  // Diálogo de Configurações: cabe na viewport e fecha com Escape
  await settingsButton(page).click();
  await expectDialogFitsViewport(page, viewport);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Minimapa: expandir, verificar visibilidade e recolher mantendo controles sem sobreposição
  const minimapToggle = page.getByTestId('minimap-toggle');
  await minimapToggle.click();
  await expect(page.getByTestId('minimap-panel')).toBeVisible();
  await minimapToggle.click();
  await expect(page.getByTestId('minimap-panel')).toHaveCount(0);
  await expectEditorOverlaysClear(page, viewport);
}

test.describe('F09.2 · Percurso pessoal, teclado, foco e sobreposições por viewport', () => {
  for (const viewport of VIEWPORTS) {
    test(`percurso pessoal offline com teclado, foco e sobreposição em ${viewport.label}`, async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(60_000);
      assertLocalhostBaseUrl(baseURL);
      const blockedExternalUrls = await blockExternalInternet(context);
      const errors = trackRuntimeErrors(page);

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      await expect(createProjectButton(page)).toBeEnabled();
      await expectNoHorizontalOverflow(page, viewport);

      // Foco ao abrir e cancelar diálogo de novo projeto com Escape
      await createProjectButton(page).click();
      await expectDialogFitsViewport(page, viewport);
      await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(createProjectButton(page)).toBeFocused();

      // Cria projeto pessoal fictício
      const projectName = `Caderno F09 ${viewport.label}`;
      const canvasName = 'Quadro Inicial';
      await startPersonalProject(page, projectName, canvasName);

      // Valida teclado, foco e sobreposições no Editor
      await exerciseKeyboardAndOverlaysInEditor(page, viewport);

      // Cria duas notas dentro da área útil da viewport e conecta
      const firstPoint = viewport.width <= 700 ? { x: 100, y: 150 } : { x: 240, y: 190 };
      const secondPoint = viewport.width <= 700 ? { x: 340, y: 340 } : { x: 620, y: 340 };

      const noteA = await createNoteAt(page, 'Bloco de Campo', 'Observação inicial do ensaio.', firstPoint);
      const noteB = await createNoteAt(page, 'Resumo Local', 'Síntese vinculada sem rede externa.', secondPoint);
      await connectCards(page, noteA, noteB);

      await expect(allCanvasNodes(page)).toHaveCount(2);
      await expect(allCanvasEdges(page)).toHaveCount(1);

      // Fecha eventual painel de propriedades aberto ao conectar e confirma salvamento + recarga
      const closeProps = page.getByRole('button', { name: 'Fechar propriedades' });
      if ((await closeProps.count()) > 0) {
        await closeProps.click();
      }
      await waitForSaved(page);

      await page.reload();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expect(allCanvasNodes(page)).toHaveCount(2);
      await expect(allCanvasEdges(page)).toHaveCount(1);
      await expect(page.getByRole('heading', { name: 'Bloco de Campo' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Resumo Local' })).toBeVisible();
      await expectEditorOverlaysClear(page, viewport);

      expect(blockedExternalUrls).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('F09.2 · Percurso na demonstração, teclado, foco e sobreposições por viewport', () => {
  for (const viewport of VIEWPORTS) {
    test(`percurso na demonstração offline com teclado, foco e sobreposição em ${viewport.label}`, async ({
      page,
      context,
      baseURL,
    }) => {
      test.setTimeout(60_000);
      assertLocalhostBaseUrl(baseURL);
      const blockedExternalUrls = await blockExternalInternet(context);
      const errors = trackRuntimeErrors(page);

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/demo');
      await expectNoHorizontalOverflow(page, viewport);

      const previewLink = page.locator('a.project-dashboard__preview').first();
      await expect(previewLink).toBeVisible();
      await previewLink.click();

      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`node-${DEMO_IDS.dock}`)).toBeVisible();
      expect(await allCanvasNodes(page).count()).toBeGreaterThan(0);
      await expect.poll(() => allCanvasEdges(page).count()).toBeGreaterThan(0);

      await exerciseKeyboardAndOverlaysInEditor(page, viewport);

      // Localiza o cartão de subcanvas pelo painel Elementos para garantir enquadramento mesmo em 640x720
      await navToggleButton(page).click();
      await expect(navPanel(page)).toBeVisible();
      await navPanel(page).getByRole('tab', { name: /Elementos/i }).click();
      await navPanel(page).getByRole('button', { name: /Farol do Norte/i }).first().click();

      if ((await navPanel(page).count()) > 0) {
        await page.keyboard.press('Escape');
        await expect(navPanel(page)).toHaveCount(0);
      }

      const lighthouseWrapper = page.locator(`.react-flow__node[data-id="${DEMO_IDS.lighthouseCard}"]`);
      await expect(lighthouseWrapper).toBeVisible();
      await expect(lighthouseWrapper).toBeFocused();

      // Entra no subcanvas por teclado (Enter) e valida retorno com restauração de foco
      const parentCanvasName =
        (await breadcrumbNav(page).locator('[aria-current="page"]').textContent())?.trim() ?? '';
      expect(parentCanvasName.length).toBeGreaterThan(0);

      await lighthouseWrapper.press('Enter');
      await expect(breadcrumbNav(page).locator('[aria-current="page"]')).not.toHaveText(parentCanvasName);

      await navigateBreadcrumbTo(page, parentCanvasName);
      await expect(breadcrumbNav(page).locator('[aria-current="page"]')).toHaveText(parentCanvasName);
      await expect(lighthouseWrapper).toBeFocused();
      await expectEditorOverlaysClear(page, viewport);

      expect(blockedExternalUrls).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('F09.4 / F09.6 · Salvar, reabrir offline e restaurar backup em perfil limpo', () => {
  test('salva em perfil persistente, reabre offline e restaura backup completo em perfil limpo', async ({
    baseURL,
  }, testInfo) => {
    test.setTimeout(120_000);
    const localBaseUrl = assertLocalhostBaseUrl(baseURL);
    const viewport: ViewportSpec = { width: 1440, height: 900, label: '1440x900' };
    const primaryProfileDir = testInfo.outputPath('perfil-principal');
    const cleanProfileDir = testInfo.outputPath('perfil-limpo');

    const projectName = 'Acervo Offline F09';
    const rootCanvasName = 'Painel Central';
    const childCanvasName = 'Bloco Interno';

    let exportedFilename = 'backup-f09.json';
    let exportedJson = '';

    // 1. Primeira sessão: cria projeto, notas, subcanvas e conexão, salva e exporta backup JSON
    const firstContext = await chromium.launchPersistentContext(
      primaryProfileDir,
      buildPersistentLaunchOptions(localBaseUrl, viewport),
    );
    try {
      const blockedExternal = await blockExternalInternet(firstContext);
      const page = await firstContext.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      await startPersonalProject(page, projectName, rootCanvasName);

      const noteA = await createNoteAt(
        page,
        'Registro Local',
        'Conteúdo gravado apenas no navegador local.',
        { x: 240, y: 200 },
      );
      const childCard = await createSubcanvasAt(page, childCanvasName, { x: 640, y: 200 });
      await connectCards(page, noteA, childCard);

      const closeProps = page.getByRole('button', { name: 'Fechar propriedades' });
      if ((await closeProps.count()) > 0) {
        await closeProps.click();
      }
      await waitForSaved(page);

      // Entra no subcanvas, adiciona uma nota interna e retorna ao quadro raiz
      await childCard.dblclick();
      await expect(breadcrumbNav(page).getByText(childCanvasName, { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await createNoteAt(
        page,
        'Detalhe Interno',
        'Nota dentro do subcanvas para checar integridade do backup.',
        { x: 340, y: 220 },
      );
      await waitForSaved(page);

      await breadcrumbNav(page).getByRole('button', { name: rootCanvasName, exact: true }).click();
      await expect(allCanvasNodes(page)).toHaveCount(2);
      await expect(allCanvasEdges(page)).toHaveCount(1);
      await waitForSaved(page);

      // Retorna ao Dashboard e exporta o projeto em JSON
      await breadcrumbNav(page).getByRole('button', { name: projectName, exact: true }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('link', { name: projectName, exact: true })).toBeVisible();

      const exportButton = page.getByRole('button', { name: new RegExp(`Exportar.*${projectName}`, 'i') });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        exportButton.click(),
      ]);
      exportedFilename = download.suggestedFilename();
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();
      exportedJson = await readFile(downloadPath!, 'utf-8');
      expect(exportedJson.length).toBeGreaterThan(20);

      expect(blockedExternal).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await firstContext.close();
    }

    // 2. Segunda sessão no mesmo perfil: reabre navegador sem internet externa e confirma persistência
    const reopenedContext = await chromium.launchPersistentContext(
      primaryProfileDir,
      buildPersistentLaunchOptions(localBaseUrl, viewport),
    );
    try {
      const blockedExternal = await blockExternalInternet(reopenedContext);
      const page = await reopenedContext.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      const resumeLink = page.locator('a.project-dashboard__preview').first();
      await expect(resumeLink).toBeVisible();
      await expect(page.getByRole('link', { name: projectName, exact: true })).toBeVisible();

      await resumeLink.click();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expect(allCanvasNodes(page)).toHaveCount(2);
      await expect(allCanvasEdges(page)).toHaveCount(1);
      await expect(page.getByRole('heading', { name: 'Registro Local' })).toBeVisible();
      await expect(allCanvasNodes(page).filter({ hasText: childCanvasName })).toHaveCount(1);

      expect(blockedExternal).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await reopenedContext.close();
    }

    // 3. Terceira sessão em perfil limpo: restaura o backup JSON offline e confirma integridade após recarga
    const cleanContext = await chromium.launchPersistentContext(
      cleanProfileDir,
      buildPersistentLaunchOptions(localBaseUrl, viewport),
    );
    try {
      const blockedExternal = await blockExternalInternet(cleanContext);
      const page = await cleanContext.newPage();
      const errors = trackRuntimeErrors(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.goto('/');
      await expect(page.getByRole('link', { name: projectName, exact: true })).toHaveCount(0);

      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: /Importar projeto/i }).click(),
      ]);
      await fileChooser.setFiles({
        name: exportedFilename,
        mimeType: 'application/json',
        buffer: Buffer.from(exportedJson, 'utf-8'),
      });

      const importDialog = page.getByRole('dialog');
      await expect(importDialog).toBeVisible();
      await expect(importDialog).toContainText(projectName);
      await importDialog.getByRole('button', { name: /Importar/i }).click();
      await expect(importDialog).toHaveCount(0);

      const restoredProjectLink = page.getByRole('link', { name: projectName, exact: true });
      await expect(restoredProjectLink).toBeVisible();
      await restoredProjectLink.click();

      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expect(allCanvasNodes(page)).toHaveCount(2);
      await expect(allCanvasEdges(page)).toHaveCount(1);
      await expect(page.getByRole('heading', { name: 'Registro Local' })).toBeVisible();

      const restoredChild = allCanvasNodes(page).filter({ hasText: childCanvasName }).first();
      await expect(restoredChild).toBeVisible();
      await restoredChild.dblclick();

      await expect(breadcrumbNav(page).getByText(childCanvasName, { exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(page.getByRole('heading', { name: 'Detalhe Interno' })).toBeVisible();
      await expect(
        page.getByText('Nota dentro do subcanvas para checar integridade do backup.'),
      ).toBeVisible();

      await page.reload();
      await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: 'Detalhe Interno' })).toBeVisible();

      expect(blockedExternal).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await cleanContext.close();
    }
  });
});
