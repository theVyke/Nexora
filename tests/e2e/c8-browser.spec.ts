import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  chromium,
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Download,
  type Locator,
  type Page,
} from '@playwright/test';

interface BrowserTarget {
  readonly id: 'edge' | 'brave';
  readonly name: 'Edge' | 'Brave';
  readonly envVar: string;
  readonly executablePath: string | undefined;
  readonly fallbackChannel?: 'msedge';
}

interface ViewportTarget {
  readonly id: 'desktop' | 'compact' | 'wide';
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface ViewportTransform {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

const ACTION_TIMEOUT_MS = 6_000;
const NAV_TIMEOUT_MS = 15_000;
const SYNTHETIC_NOW = 1_735_000_000_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_LOCAL_PROTOCOLS = new Set(['data:', 'blob:', 'about:']);

test.use({ actionTimeout: ACTION_TIMEOUT_MS });

function resolveExecutablePath(candidates: readonly (string | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && existsSync(trimmed)) {
      return trimmed;
    }
  }
  return undefined;
}

const localAppData = process.env.LOCALAPPDATA?.trim() || '';

const BROWSER_TARGETS: readonly BrowserTarget[] = [
  {
    id: 'edge',
    name: 'Edge',
    envVar: 'NEXORA_EDGE',
    executablePath: resolveExecutablePath([
      process.env.NEXORA_EDGE,
      process.env.EDGE_PATH,
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      localAppData
        ? path.join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        : undefined,
    ]),
    fallbackChannel: 'msedge',
  },
  {
    id: 'brave',
    name: 'Brave',
    envVar: 'NEXORA_BRAVE',
    executablePath: resolveExecutablePath([
      process.env.NEXORA_BRAVE,
      process.env.BRAVE_PATH,
      'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      localAppData
        ? path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
        : undefined,
    ]),
  },
];

const VIEWPORTS: readonly ViewportTarget[] = [
  { id: 'desktop', label: 'desktop 1440x900', width: 1440, height: 900 },
  { id: 'compact', label: 'compacto 640x720', width: 640, height: 720 },
  { id: 'wide', label: 'amplo 1920x1080', width: 1920, height: 1080 },
];

function assertLocalBaseUrl(baseURL: string | undefined): string {
  expect(baseURL, 'A URL base dos testes C8 deve apontar para o servidor local.').toBeTruthy();
  const parsed = new URL(baseURL!);
  expect(
    LOCAL_HOSTS.has(parsed.hostname),
    `Esperava origem local para C8, mas recebeu: ${parsed.hostname}`,
  ).toBe(true);
  return baseURL!;
}

async function launchBrowserTarget(target: BrowserTarget): Promise<Browser> {
  if (target.executablePath) {
    return chromium.launch({
      executablePath: target.executablePath,
      headless: true,
    });
  }
  if (target.fallbackChannel) {
    return chromium.launch({
      channel: target.fallbackChannel,
      headless: true,
    });
  }
  throw new Error(
    `Executável do ${target.name} não encontrado. Defina ${target.envVar} com o caminho completo.`,
  );
}

async function blockExternalNetwork(context: BrowserContext): Promise<string[]> {
  const blockedUrls: string[] = [];

  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (requestUrl.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/')) {
      await route.abort('internetdisconnected');
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(requestUrl);
    } catch {
      blockedUrls.push(requestUrl);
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

    blockedUrls.push(requestUrl);
    await route.abort('internetdisconnected');
  });

  return blockedUrls;
}

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      !msg.location().url.startsWith('http://me.kis.v2.scr.kaspersky-labs.com/')
    ) {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function createIsolatedSession(
  browser: Browser,
  baseURL: string,
  viewport: Pick<ViewportTarget, 'width' | 'height'>,
): Promise<{
  context: BrowserContext;
  page: Page;
  blockedExternalUrls: string[];
  runtimeErrors: string[];
}> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: viewport.width, height: viewport.height },
    acceptDownloads: true,
    reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(ACTION_TIMEOUT_MS);
  context.setDefaultNavigationTimeout(NAV_TIMEOUT_MS);

  const blockedExternalUrls = await blockExternalNetwork(context);
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT_MS);
  const runtimeErrors = trackRuntimeErrors(page);

  return { context, page, blockedExternalUrls, runtimeErrors };
}

async function getRequiredBox(locator: Locator, label: string): Promise<Box> {
  await expect(locator, `Esperava controle visível: ${label}`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `Não foi possível obter caixa delimitadora de: ${label}`).not.toBeNull();
  return box!;
}

function assertInsideViewport(box: Box, viewport: ViewportTarget, label: string): void {
  expect(box.x, `${label} excedeu a borda esquerda em ${viewport.label}`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${label} excedeu a borda superior em ${viewport.label}`).toBeGreaterThanOrEqual(-1);
  expect(
    box.x + box.width,
    `${label} excedeu a borda direita em ${viewport.label}`,
  ).toBeLessThanOrEqual(viewport.width + 1);
  expect(
    box.y + box.height,
    `${label} excedeu a borda inferior em ${viewport.label}`,
  ).toBeLessThanOrEqual(viewport.height + 1);
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    a.x + a.width > b.x + 1 &&
    a.y < b.y + b.height - 1 &&
    a.y + a.height > b.y + 1
  );
}

function parseZoomPercent(text: string): number {
  const match = text.trim().match(/(\d+)\s*%/);
  expect(match, `Indicador de zoom inesperado: "${text}"`).not.toBeNull();
  return Number(match![1]);
}

async function readViewportTransform(page: Page): Promise<ViewportTransform> {
  const raw = await page.locator('.react-flow__viewport').evaluate((el) => {
    return (el as HTMLElement).style.transform || getComputedStyle(el).transform;
  });
  const translateMatch = raw.match(
    /translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/,
  );
  if (translateMatch) {
    return {
      x: Number(translateMatch[1]),
      y: Number(translateMatch[2]),
      zoom: Number(translateMatch[3]),
    };
  }
  const matrixMatch = raw.match(
    /matrix\(([-\d.]+),\s*[-\d.]+,\s*[-\d.]+,\s*[-\d.]+,\s*([-\d.]+),\s*([-\d.]+)\)/,
  );
  expect(matrixMatch, `Transformação de câmera não reconhecida: "${raw}"`).not.toBeNull();
  return {
    x: Number(matrixMatch![2]),
    y: Number(matrixMatch![3]),
    zoom: Number(matrixMatch![1]),
  };
}

async function readDownloadBuffer(download: Download): Promise<Buffer> {
  const stream = await download.createReadStream();
  expect(stream, 'Fluxo de download indisponível.').not.toBeNull();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function createEmptyPersonalBoard(page: Page, projectName: string, canvasName: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName);
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName);
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: NAV_TIMEOUT_MS });
}

function buildPopulatedSyntheticBackup(workspaceName: string): string {
  const rootId = 'c8-browser-root';
  return JSON.stringify({
    format: 'nexora-workspace-backup',
    schemaVersion: 1,
    exportedAt: SYNTHETIC_NOW,
    workspace: {
      id: 'ws-c8-browser',
      name: workspaceName,
      description: 'Cena sintética isolada para validação cross-browser C8',
      createdAt: SYNTHETIC_NOW,
      updatedAt: SYNTHETIC_NOW,
    },
    canvases: [
      {
        canvas: {
          id: rootId,
          workspaceId: 'ws-c8-browser',
          parentCanvasId: null,
          name: 'Quadro Povoado C8',
          description: '',
          viewport: { x: 180, y: 120, zoom: 1 },
          createdAt: SYNTHETIC_NOW,
          updatedAt: SYNTHETIC_NOW + 1_000,
        },
        groups: [],
        nodes: [
          {
            id: 'c8-note-a',
            canvasId: rootId,
            type: 'text',
            position: { x: 40, y: 40 },
            width: 220,
            height: 96,
            zIndex: 1,
            schemaVersion: 1,
            createdAt: SYNTHETIC_NOW,
            updatedAt: SYNTHETIC_NOW,
            data: {
              title: 'Cartão Origem C8',
              presentation: 'note',
              descriptionState: 'open',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Conteúdo sintético para exportação offline.' }],
                  },
                ],
              },
            },
          },
          {
            id: 'c8-note-b',
            canvasId: rootId,
            type: 'text',
            position: { x: 380, y: 40 },
            width: 210,
            height: 54,
            zIndex: 2,
            style: { fillOpacity: 0 },
            schemaVersion: 1,
            createdAt: SYNTHETIC_NOW,
            updatedAt: SYNTHETIC_NOW,
            data: {
              title: 'Somente Título C8',
              presentation: 'note',
              descriptionState: 'absent',
              content: { type: 'doc', content: [{ type: 'paragraph' }] },
            },
          },
          {
            id: 'c8-shape-c',
            canvasId: rootId,
            type: 'shape',
            position: { x: 210, y: 210 },
            width: 160,
            height: 120,
            zIndex: 3,
            style: { backgroundColor: '#2E4057', borderColor: '#66A1FF' },
            schemaVersion: 1,
            createdAt: SYNTHETIC_NOW,
            updatedAt: SYNTHETIC_NOW,
            data: { kind: 'triangle', title: 'Triângulo C8' },
          },
        ],
        edges: [
          {
            id: 'c8-edge-ab',
            canvasId: rootId,
            source: 'c8-note-a',
            target: 'c8-note-b',
            sourceHandle: 'right',
            targetHandle: 'left',
            label: 'Conexão C8',
            path: 'straight',
            direction: 'forward',
            strokeWidth: 2,
            strokePattern: 'solid',
            color: '#878783',
            createdAt: SYNTHETIC_NOW,
            updatedAt: SYNTHETIC_NOW,
          },
        ],
      },
    ],
  });
}

async function importPopulatedScene(page: Page, workspaceName: string) {
  await page.goto('/');
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar projeto' }).click(),
  ]);
  await fileChooser.setFiles({
    name: 'c8-browser-scene.json',
    mimeType: 'application/json',
    buffer: Buffer.from(buildPopulatedSyntheticBackup(workspaceName), 'utf-8'),
  });

  const importDialog = page.getByRole('dialog', { name: 'Importar projeto como nova cópia' });
  await expect(importDialog).toBeVisible();
  await importDialog.getByRole('button', { name: 'Importar como cópia' }).click();
  await expect(importDialog).toHaveCount(0);

  await page.getByRole('link', { name: workspaceName, exact: true }).first().click();
  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: NAV_TIMEOUT_MS });
  await expect(page.locator('.nexora-card')).toHaveCount(3);
}

for (const browserTarget of BROWSER_TARGETS) {
  test.describe(`C8 · Navegador ${browserTarget.name}`, () => {
    let browser: Browser | undefined;

    test.beforeAll(async () => {
      if (!browserTarget.executablePath && !browserTarget.fallbackChannel) {
        return;
      }
      browser = await launchBrowserTarget(browserTarget);
    });

    test.afterAll(async () => {
      await browser?.close();
    });

    for (const viewport of VIEWPORTS) {
      test(`diálogo C7 (foco, Tab, Escape, estouro, vazio desabilitado), zoom e sobreposições em ${viewport.label}`, async ({
        baseURL,
      }) => {
        test.skip(
          !browser,
          `${browserTarget.name} não encontrado; defina ${browserTarget.envVar} com o caminho do executável.`,
        );
        const localUrl = assertLocalBaseUrl(baseURL);
        const session = await createIsolatedSession(browser!, localUrl, viewport);

        try {
          const { page, blockedExternalUrls, runtimeErrors } = session;

          await createEmptyPersonalBoard(
            page,
            `C8 ${browserTarget.name} ${viewport.id}`,
            'Canvas Vazio C8',
          );

          // Sem estouro horizontal na página do editor
          const docOverflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(
            docOverflow.scrollWidth,
            `Estouro horizontal no editor em ${viewport.label}`,
          ).toBeLessThanOrEqual(docOverflow.innerWidth + 1);

          // Controles flutuantes visíveis, dentro da janela e sem sobreposição em repouso
          const zoomGroup = page.getByRole('group', { name: 'Controles de zoom' });
          const toolbar = page.getByRole('toolbar', { name: 'Ferramentas do canvas' });
          const exportTrigger = page.getByTestId('export-open');
          const minimapToggle = page.getByTestId('minimap-toggle');

          const controls: readonly [string, Box][] = [
            ['Controles de zoom', await getRequiredBox(zoomGroup, 'Controles de zoom')],
            ['Barra de ferramentas', await getRequiredBox(toolbar, 'Barra de ferramentas')],
            ['Botão de exportação', await getRequiredBox(exportTrigger, 'Botão de exportação')],
            ['Botão do minimapa', await getRequiredBox(minimapToggle, 'Botão do minimapa')],
          ];

          for (const [label, box] of controls) {
            assertInsideViewport(box, viewport, label);
          }
          for (let i = 0; i < controls.length; i += 1) {
            for (let j = i + 1; j < controls.length; j += 1) {
              const [labelA, boxA] = controls[i]!;
              const [labelB, boxB] = controls[j]!;
              expect(
                boxesOverlap(boxA, boxB),
                `Sobreposição indevida entre "${labelA}" e "${labelB}" em ${viewport.label}`,
              ).toBe(false);
            }
          }

          // Zoom funcional pelos controles
          const zoomIndicator = page.getByTestId('zoom-indicator');
          const initialZoom = parseZoomPercent(await zoomIndicator.innerText());
          await zoomGroup.getByRole('button', { name: 'Aumentar zoom' }).click();
          await expect
            .poll(async () => parseZoomPercent(await zoomIndicator.innerText()))
            .toBeGreaterThan(initialZoom);
          await zoomGroup.getByRole('button', { name: 'Diminuir zoom' }).click();
          await expect
            .poll(async () => parseZoomPercent(await zoomIndicator.innerText()))
            .toBe(initialZoom);

          // Sobreposição do minimapa: abre dentro da janela e recolhe corretamente
          await minimapToggle.click();
          const minimapPanel = page.getByTestId('minimap-panel');
          const minimapBox = await getRequiredBox(minimapPanel, 'Painel do minimapa');
          assertInsideViewport(minimapBox, viewport, 'Painel do minimapa');
          if (viewport.width >= 1440) {
            expect(boxesOverlap(minimapBox, controls[1]![1])).toBe(false);
            expect(boxesOverlap(minimapBox, controls[2]![1])).toBe(false);
          }
          await minimapToggle.click();
          await expect(minimapPanel).toHaveCount(0);

          // Abre o diálogo de exportação C7 em canvas vazio
          await exportTrigger.click();
          const dialog = page.getByTestId('export-dialog');
          const dialogBox = await getRequiredBox(dialog, 'Diálogo de exportação');
          assertInsideViewport(dialogBox, viewport, 'Diálogo de exportação');

          // Sem estouro horizontal interno e diálogo acima das camadas do quadro
          const dialogLayout = await dialog.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            return {
              scrollWidth: el.scrollWidth,
              clientWidth: el.clientWidth,
              topMostInsideDialog: Boolean(hit && el.contains(hit)),
            };
          });
          expect(dialogLayout.scrollWidth).toBeLessThanOrEqual(dialogLayout.clientWidth + 1);
          expect(dialogLayout.topMostInsideDialog).toBe(true);

          // Estado vazio desabilita o envio sem permitir arquivo enganoso
          await expect(dialog.getByTestId('export-empty-message')).toContainText('não tem cartões');
          await expect(dialog.getByTestId('export-submit')).toBeDisabled();

          // Foco inicial no botão de fechar e navegação sequencial via Tab dentro do diálogo
          const closeButton = dialog.getByRole('button', { name: 'Fechar exportação' });
          await expect(closeButton).toBeFocused();

          const visitedControls: string[] = [];
          for (let step = 0; step < 4; step += 1) {
            await page.keyboard.press('Tab');
            const activeInfo = await page.evaluate(() => {
              const active = document.activeElement as HTMLElement | null;
              const root = document.querySelector('[data-testid="export-dialog"]');
              return {
                insideDialog: Boolean(active && root && root.contains(active)),
                id:
                  active?.getAttribute('data-testid') ||
                  active?.getAttribute('aria-label') ||
                  active?.textContent?.trim() ||
                  '',
              };
            });
            expect(
              activeInfo.insideDialog,
              `Foco saiu do diálogo C7 no Tab ${step + 1} em ${viewport.label}`,
            ).toBe(true);
            visitedControls.push(activeInfo.id);
          }
          expect(new Set(visitedControls).size).toBeGreaterThanOrEqual(3);

          // Escape fecha o diálogo e devolve foco ao quadro
          await page.keyboard.press('Escape');
          await expect(dialog).toHaveCount(0);
          await expect(page.getByTestId('export-open')).toBeFocused();

          expect(blockedExternalUrls).toEqual([]);
          expect(runtimeErrors).toEqual([]);
        } finally {
          await session.context.close();
        }
      });
    }

    test('preserva câmera e conclui download PNG offline em cena povoada (desktop 1440x900)', async ({
      baseURL,
    }) => {
      test.skip(
        !browser,
        `${browserTarget.name} não encontrado; defina ${browserTarget.envVar} com o caminho do executável.`,
      );
      const localUrl = assertLocalBaseUrl(baseURL);
      const desktopViewport = VIEWPORTS[0]!;
      const session = await createIsolatedSession(browser!, localUrl, desktopViewport);

      try {
        const { page, blockedExternalUrls, runtimeErrors } = session;

        await importPopulatedScene(page, `Cena Povoada C8 ${browserTarget.name}`);

        // Ajusta a câmera antes da exportação para comprovar preservação exata
        const zoomGroup = page.getByRole('group', { name: 'Controles de zoom' });
        const zoomIndicator = page.getByTestId('zoom-indicator');
        const zoomBeforeAdjust = parseZoomPercent(await zoomIndicator.innerText());

        await zoomGroup.getByRole('button', { name: 'Aumentar zoom' }).click();
        await zoomGroup.getByRole('button', { name: 'Aumentar zoom' }).click();
        await expect
          .poll(async () => parseZoomPercent(await zoomIndicator.innerText()))
          .toBeGreaterThan(zoomBeforeAdjust);

        const zoomTextBeforeExport = (await zoomIndicator.innerText()).trim();
        const cameraBeforeExport = await readViewportTransform(page);

        // Abre diálogo C7, altera escala e fundo na prévia e baixa PNG 100% offline
        await page.getByTestId('export-open').click();
        const dialog = page.getByTestId('export-dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByTestId('export-counts')).toHaveText('3 cartões · 0 grupos · 1 relação');
        await expect(dialog.getByTestId('export-preview-canvas')).toBeVisible();
        await expect(dialog.getByTestId('export-submit')).toBeEnabled();

        await dialog.getByTestId('export-scale-2x').click();
        await dialog.getByTestId('export-bg-solid').click();

        const [download] = await Promise.all([
          page.waitForEvent('download'),
          dialog.getByTestId('export-submit').click(),
        ]);
        expect(download.suggestedFilename().toLowerCase().endsWith('.png')).toBe(true);

        const pngBytes = await readDownloadBuffer(download);
        expect(pngBytes.byteLength).toBeGreaterThan(500);
        expect(pngBytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
        await expect(dialog.getByTestId('export-status')).toContainText('PNG gerado');

        // Fecha por Escape e comprova que a câmera não foi alterada
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(page.getByTestId('export-open')).toBeFocused();

        expect((await zoomIndicator.innerText()).trim()).toBe(zoomTextBeforeExport);
        const cameraAfterExport = await readViewportTransform(page);
        expect(Math.abs(cameraAfterExport.x - cameraBeforeExport.x)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(cameraAfterExport.y - cameraBeforeExport.y)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(cameraAfterExport.zoom - cameraBeforeExport.zoom)).toBeLessThanOrEqual(
          0.001,
        );

        expect(blockedExternalUrls).toEqual([]);
        expect(runtimeErrors).toEqual([]);
      } finally {
        await session.context.close();
      }
    });
  });
}
