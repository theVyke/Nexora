import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useRef } from 'react'
import type { CanvasSnapshot } from '../../src/core/domain/canvas'
import type { DataRepository } from '../../src/core/repositories/data-repository'
import { ImageRepositoryContext } from '../../src/features/board/ImageRepository'
import {
  ConfirmImageBatchDialog,
  RemoteImageErrorDialog,
} from '../../src/features/board/overlays/ImageImportDialogs'
import {
  IMAGE_BATCH_CONFIRM_THRESHOLD,
  IMAGE_CASCADE_STEP,
  extractImageFilesFromDataTransfer,
  extractWebImageUrlsFromDataTransfer,
  isEditableEventTarget,
  useImageInsertion,
} from '../../src/features/board/useImageInsertion'

const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

function makePngFile(name: string): File {
  return new File([TINY_PNG_BYTES], name, { type: 'image/png' })
}

function makeSnapshot(): CanvasSnapshot {
  const now = Date.now()
  return {
    canvas: {
      id: 'canvas-1',
      workspaceId: 'ws-1',
      parentCanvasId: null,
      name: 'Teste B3',
      description: '',
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    },
    nodes: [],
    edges: [],
    groups: [],
  }
}

function mockRepository(stageImage = vi.fn()): DataRepository {
  return {
    getWorkspace: vi.fn(),
    listWorkspaces: vi.fn(),
    createWorkspace: vi.fn(),
    createRootCanvas: vi.fn(),
    renameWorkspace: vi.fn(),
    renameCanvas: vi.fn(),
    exportWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    deleteCanvas: vi.fn(),
    importWorkspace: vi.fn(),
    listCanvases: vi.fn(),
    getCanvas: vi.fn(),
    saveCanvas: vi.fn(),
    saveViewport: vi.fn(),
    createSubcanvas: vi.fn(),
    linkCanvas: vi.fn(),
    stageImage,
    getImage: vi.fn(),
    close: vi.fn(),
  }
}

const originalCreateImageBitmap = globalThis.createImageBitmap

beforeEach(() => {
  globalThis.createImageBitmap = vi.fn(async () => ({
    width: 800,
    height: 400,
    close: vi.fn(),
  })) as unknown as typeof createImageBitmap
})

afterEach(() => {
  vi.restoreAllMocks()
  globalThis.createImageBitmap = originalCreateImageBitmap
})

describe('B3 · NX-10 helpers de entrada de imagem', () => {
  test('extractImageFilesFromDataTransfer prioriza files e faz fallback para items', () => {
    const fileA = makePngFile('a.png')
    const fileB = makePngFile('b.png')

    const withFiles = {
      files: [fileA],
      items: [{ kind: 'file', getAsFile: () => fileB }],
    } as unknown as DataTransfer
    expect(extractImageFilesFromDataTransfer(withFiles)).toEqual([fileA])

    const withItemsOnly = {
      files: [],
      items: [
        { kind: 'string', getAsFile: () => null },
        { kind: 'file', getAsFile: () => fileB },
      ],
    } as unknown as DataTransfer
    expect(extractImageFilesFromDataTransfer(withItemsOnly)).toEqual([fileB])
  })

  test('extractWebImageUrlsFromDataTransfer lê img src e uri-list, mas ignora text/plain', () => {
    const withHtml = {
      getData: (type: string) => {
        if (type === 'text/html') {
          return '<img src="https://exemplo.com/foto.png?a=1&amp;b=2" />'
        }
        if (type === 'text/plain') {
          return 'https://ignorar.com/texto.png'
        }
        return ''
      },
    } as unknown as DataTransfer
    expect(extractWebImageUrlsFromDataTransfer(withHtml)).toEqual([
      'https://exemplo.com/foto.png?a=1&b=2',
    ])

    const withUriList = {
      getData: (type: string) => {
        if (type === 'text/uri-list') {
          return '# comentário\nhttps://exemplo.com/um.webp\nhttps://exemplo.com/um.webp\n'
        }
        return ''
      },
    } as unknown as DataTransfer
    expect(extractWebImageUrlsFromDataTransfer(withUriList)).toEqual([
      'https://exemplo.com/um.webp',
    ])

    const withPlainTextOnly = {
      getData: (type: string) => (type === 'text/plain' ? 'https://exemplo.com/url-colada.png' : ''),
    } as unknown as DataTransfer
    expect(extractWebImageUrlsFromDataTransfer(withPlainTextOnly)).toEqual([])
  })

  test('isEditableEventTarget preserva inputs, textareas, ProseMirror e diálogos', () => {
    const input = document.createElement('input')
    const textarea = document.createElement('textarea')
    const prose = document.createElement('div')
    prose.className = 'ProseMirror'
    const child = document.createElement('span')
    prose.appendChild(child)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const board = document.createElement('div')

    expect(isEditableEventTarget(input)).toBe(true)
    expect(isEditableEventTarget(textarea)).toBe(true)
    expect(isEditableEventTarget(child)).toBe(true)
    expect(isEditableEventTarget(dialog)).toBe(true)
    expect(isEditableEventTarget(board)).toBe(false)
  })
})

describe('B3 · NX-10 useImageInsertion', () => {
  function setupHook(stageImage = vi.fn()) {
    const repository = mockRepository(stageImage)
    const snapshot = makeSnapshot()
    const onCommit = vi.fn((next: CanvasSnapshot) => {
      snapshot.nodes = next.nodes
    })
    const onInserted = vi.fn()
    const onError = vi.fn()

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <ImageRepositoryContext.Provider value={repository}>{children}</ImageRepositoryContext.Provider>
    )

    const rendered = renderHook(
      () => {
        const snapshotRef = useRef(snapshot)
        return useImageInsertion({ snapshotRef, onCommit, onInserted, onError })
      },
      { wrapper },
    )

    return { ...rendered, stageImage, onCommit, onInserted, onError, snapshot }
  }

  test('importa lote de 9 imagens diretamente em cascata com um único commit e proporção preservada', async () => {
    const { result, stageImage, onCommit, onInserted, onError } = setupHook()
    const files = Array.from({ length: IMAGE_BATCH_CONFIRM_THRESHOLD - 1 }, (_, i) =>
      makePngFile(`img-${i}.png`),
    )

    act(() => {
      result.current.importFiles(files, { x: 100, y: 200 })
    })

    expect(result.current.pendingBatch).toBeNull()
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))
    expect(stageImage).toHaveBeenCalledTimes(9)
    expect(onError).not.toHaveBeenCalled()

    const committed = onCommit.mock.calls[0]![0] as CanvasSnapshot
    expect(committed.nodes).toHaveLength(9)
    expect(committed.nodes[0]?.position).toEqual({ x: 100, y: 200 })
    expect(committed.nodes[1]?.position).toEqual({
      x: 100 + IMAGE_CASCADE_STEP,
      y: 200 + IMAGE_CASCADE_STEP,
    })
    expect(committed.nodes[0]?.width).toBe(320)
    expect(committed.nodes[0]?.height).toBe(160)
    expect(onInserted).toHaveBeenCalledTimes(1)
  })

  test('lote de 10 imagens exige confirmação; cancelar não gera Blob nem histórico', async () => {
    const { result, stageImage, onCommit } = setupHook()
    const files = Array.from({ length: IMAGE_BATCH_CONFIRM_THRESHOLD }, (_, i) =>
      makePngFile(`lote-${i}.png`),
    )

    act(() => {
      result.current.importFiles(files, { x: 50, y: 60 })
    })

    expect(result.current.pendingBatch?.count).toBe(10)
    expect(stageImage).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()

    act(() => {
      result.current.cancelPendingBatch()
    })

    expect(result.current.pendingBatch).toBeNull()
    expect(stageImage).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  test('confirmar lote de 10 imagens insere todas em cascata com um único commit', async () => {
    const { result, stageImage, onCommit } = setupHook()
    const files = Array.from({ length: IMAGE_BATCH_CONFIRM_THRESHOLD }, (_, i) =>
      makePngFile(`ok-${i}.png`),
    )

    act(() => {
      result.current.importFiles(files, { x: 10, y: 20 })
    })
    expect(result.current.pendingBatch?.count).toBe(10)

    act(() => {
      result.current.confirmPendingBatch()
    })

    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1))
    expect(stageImage).toHaveBeenCalledTimes(10)
    const committed = onCommit.mock.calls[0]![0] as CanvasSnapshot
    expect(committed.nodes).toHaveLength(10)
    expect(committed.nodes[9]?.position).toEqual({
      x: 10 + 9 * IMAGE_CASCADE_STEP,
      y: 20 + 9 * IMAGE_CASCADE_STEP,
    })
  })

  test('falha de validação ou cota não cria nó quebrado nem Blob órfão', async () => {
    const { result, stageImage, onCommit, onError } = setupHook()
    const invalidFile = new File(['texto'], 'nao-e-imagem.txt', { type: 'text/plain' })

    act(() => {
      result.current.importFiles([invalidFile], { x: 0, y: 0 })
    })

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
    expect(stageImage).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()
  })

  test('URL remota bloqueada por CORS informa erro e oferece arquivo local', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    const { result, stageImage, onCommit } = setupHook()

    act(() => {
      result.current.importWebUrls(['https://bloqueado.exemplo/foto.png'], { x: 240, y: 120 })
    })

    await waitFor(() => expect(result.current.remoteFailure).not.toBeNull())
    expect(result.current.remoteFailure?.message).toMatch(/CORS|arquivo local/i)
    expect(stageImage).not.toHaveBeenCalled()
    expect(onCommit).not.toHaveBeenCalled()

    const clickSpy = vi.fn()
    result.current.inputRef.current = { click: clickSpy, value: '' } as unknown as HTMLInputElement

    act(() => {
      result.current.chooseLocalFileAfterRemoteFailure()
    })

    expect(result.current.remoteFailure).toBeNull()
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })
})

describe('B3 · diálogos de importação de imagem', () => {
  test('ConfirmImageBatchDialog suporta Escape e confirmação', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ConfirmImageBatchDialog count={12} source="local" onConfirm={onConfirm} onCancel={onCancel} />,
    )

    fireEvent.keyDown(screen.getByTestId('confirm-image-batch-dialog'), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Importar 12 imagens' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  test('RemoteImageErrorDialog permite escolher arquivo local ou fechar', () => {
    const onChooseLocal = vi.fn()
    const onClose = vi.fn()
    render(
      <RemoteImageErrorDialog
        message="CORS bloqueado"
        onChooseLocal={onChooseLocal}
        onClose={onClose}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Escolher arquivo local' }))
    expect(onChooseLocal).toHaveBeenCalledTimes(1)

    fireEvent.keyDown(screen.getByTestId('remote-image-error-dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
