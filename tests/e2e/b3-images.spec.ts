import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'

const TEST_IMAGE_PATH = fileURLToPath(new URL('../../public/cais-velho.jpg', import.meta.url))

function trackRuntimeErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
  page.on('console', (msg) => {
    if (
      msg.text().includes('net::ERR_FAILED') &&
      /^https?:\/\/[^/]+\.kaspersky-labs\.com\//.test(msg.location().url)
    ) {
      return
    }
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()} ${msg.location().url}`)
    }
  })
  return errors
}

function imageCards(page: Page): Locator {
  return page.locator('.nexora-image-card')
}

async function waitForSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Salvo localmente' })).toBeVisible({
    timeout: 10_000,
  })
}

async function startProject(page: Page, projectName: string, canvasName = 'B3') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Novo projeto', exact: true }).click()

  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Nome do projeto' }).fill(projectName)
  await dialog.getByRole('textbox', { name: 'Nome do canvas' }).fill(canvasName)
  await dialog.getByRole('button', { name: 'Criar projeto' }).click()

  await expect(page.getByTestId('nexora-board')).toBeVisible({ timeout: 15_000 })
}

async function dispatchDropFiles(
  page: Page,
  bytesBase64: string,
  count: number,
  clientPoint: { x: number; y: number },
) {
  await page.evaluate(
    ({ base64, total, x, y }) => {
      const board = document.querySelector('[data-testid="nexora-board"]')
      if (!board) throw new Error('Board não encontrado')
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i)
      }
      const dt = new DataTransfer()
      for (let i = 0; i < total; i += 1) {
        dt.items.add(new File([bytes], `foto-${i + 1}.jpg`, { type: 'image/jpeg' }))
      }
      board.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          dataTransfer: dt,
        }),
      )
    },
    { base64: bytesBase64, total: count, x: clientPoint.x, y: clientPoint.y },
  )
}

async function dispatchPasteImage(page: Page, bytesBase64: string, filename = 'captura.jpg') {
  await page.evaluate(
    ({ base64, name }) => {
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i)
      }
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], name, { type: 'image/jpeg' }))
      window.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }),
      )
    },
    { base64: bytesBase64, name: filename },
  )
}

test.describe('B3 — NX-10 e NX-17', () => {
  test('cola imagem, ignora URL como texto e aplica Adicionar descrição direto em imagem pura', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    const photoBase64 = (await readFile(TEST_IMAGE_PATH)).toString('base64')

    await startProject(page, 'B3 Fluxo Normal', 'Mapa')

    // Colar URL direta como texto não deve importar imagem
    await page.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text/plain', 'https://exemplo.com/imagem-ignorada.png')
      window.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        }),
      )
    })
    await expect(imageCards(page)).toHaveCount(0)

    // Move o cursor para um ponto do canvas e cola uma imagem
    await page.mouse.move(480, 320)
    await dispatchPasteImage(page, photoBase64, 'cais-colado.jpg')

    const card = imageCards(page).first()
    await expect(imageCards(page)).toHaveCount(1, { timeout: 10_000 })
    await expect(card).toHaveAttribute('data-details', 'false')
    await expect(card).toHaveAttribute('data-selected', 'true')

    // NX-17: botão "Adicionar descrição" visível diretamente ao selecionar imagem sem descrição
    const addDescBtn = card.getByRole('button', { name: 'Adicionar descrição' })
    await expect(addDescBtn).toBeVisible()

    // Abrir e cancelar mantém modo imagem pura
    await addDescBtn.click()
    const editor = card.locator('.nexora-image-editor')
    await expect(editor).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await expect(card).toHaveAttribute('data-details', 'false')
    await expect(addDescBtn).toBeVisible()

    // Adicionar descrição, confirmar foco real no Tiptap e verificar persistência e ausência do botão
    await addDescBtn.click()
    await expect(editor).toBeVisible()
    const detailsTextbox = editor.getByRole('textbox', { name: 'Detalhes da imagem' })
    await expect(detailsTextbox).toBeFocused()
    await detailsTextbox.fill('Legenda direta NX-17')
    await page.keyboard.press('Control+Enter')
    await expect(editor).toHaveCount(0)
    await expect(card).toHaveAttribute('data-details', 'true')
    await expect(card).toContainText('Legenda direta NX-17')
    await expect(card.getByRole('button', { name: 'Adicionar descrição' })).toHaveCount(0)

    await waitForSaved(page)
    await page.reload()
    await expect(page.getByRole('button', { name: 'B3 Fluxo Normal' }).first()).toBeVisible({
      timeout: 15_000,
    })
    expect(errors).toEqual([])
  })

  test('confirma lote de 10 imagens: cancelar não cria cartões; confirmar insere em cascata com undo único', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    const photoBase64 = (await readFile(TEST_IMAGE_PATH)).toString('base64')

    await startProject(page, 'B3 Lote 10', 'Galeria')

    // Lote de 10 imagens abre confirmação
    await dispatchDropFiles(page, photoBase64, 10, { x: 400, y: 260 })
    const dialog = page.getByTestId('confirm-image-batch-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('10 imagens')

    // Cancelar não cria nenhum cartão
    await dialog.getByRole('button', { name: 'Cancelar' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(imageCards(page)).toHaveCount(0)

    // Reenvia e confirma
    await dispatchDropFiles(page, photoBase64, 10, { x: 400, y: 260 })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Importar 10 imagens' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(imageCards(page)).toHaveCount(10, { timeout: 15_000 })

    // Um único desfazer remove o lote inteiro
    await page.keyboard.press('Control+z')
    await expect(imageCards(page)).toHaveCount(0)

    expect(errors).toEqual([])
  })

  test('falha ao arrastar URL remota da web exibe aviso e oferece arquivo local sem criar nó quebrado', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page)
    await startProject(page, 'B3 Web Fallback', 'Canvas')

    await page.route('https://origem-bloqueada.exemplo/**', (route) => route.abort('failed'))

    await page.evaluate(() => {
      const board = document.querySelector('[data-testid="nexora-board"]')
      if (!board) throw new Error('Board não encontrado')
      const dt = new DataTransfer()
      dt.setData('text/html', '<img src="https://origem-bloqueada.exemplo/foto.png" />')
      board.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          clientX: 460,
          clientY: 280,
          dataTransfer: dt,
        }),
      )
    })

    const errorDialog = page.getByTestId('remote-image-error-dialog')
    await expect(errorDialog).toBeVisible({ timeout: 10_000 })
    await expect(errorDialog.getByRole('button', { name: 'Escolher arquivo local' })).toBeVisible()
    await expect(imageCards(page)).toHaveCount(0)

    await errorDialog.getByRole('button', { name: 'Fechar' }).click()
    await expect(errorDialog).toHaveCount(0)
    expect(errors.filter((msg) => !msg.includes('origem-bloqueada.exemplo'))).toEqual([])
  })
})
