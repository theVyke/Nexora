import { createElement, StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { richTextDocument, type CanvasSnapshot, type EdgeRecord, type TextNodeRecord } from '@/core/domain/canvas';
import type { DataRepository } from '@/core/repositories/data-repository';
import { useCanvasHistory } from '@/stores/useCanvasHistory';

function scene(): CanvasSnapshot {
  return {
    canvas: {
      id: 'porto', workspaceId: 'mar', parentCanvasId: null, name: 'Porto das Brumas',
      description: '', viewport: { x: 0, y: 0, zoom: 1 }, createdAt: 0, updatedAt: 0,
    },
    nodes: [note('cais', 'Cais Velho')],
    edges: [],
    groups: [],
  };
}

function note(id: string, title: string): TextNodeRecord {
  return {
    id, canvasId: 'porto', type: 'text', position: { x: 0, y: 0 },
    width: 220, height: 140, zIndex: 0, schemaVersion: 1, createdAt: 0, updatedAt: 0,
    data: { title, presentation: 'note', content: richTextDocument() },
  };
}

const edge: EdgeRecord = {
  id: 'sinal-cais', canvasId: 'porto', source: 'sinal', target: 'cais', label: 'sinaliza',
  color: '#878783', path: 'rounded', direction: 'forward', createdAt: 0, updatedAt: 0,
};

function setup() {
  const initial = scene();
  const saveCanvas = vi.fn(async (_snapshot: CanvasSnapshot): Promise<void> => {});
  const saveViewport = vi.fn<DataRepository['saveViewport']>().mockResolvedValue(undefined);
  const repository: DataRepository = {
    getWorkspace: vi.fn(),
    listWorkspaces: vi.fn(),
    createWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
    deleteCanvas: vi.fn(),
    createRootCanvas: vi.fn(),
    renameWorkspace: vi.fn(),
    renameCanvas: vi.fn(),
    exportWorkspace: vi.fn(),
    importWorkspace: vi.fn(),
    listCanvases: vi.fn(),
    getCanvas: vi.fn(),
    createSubcanvas: vi.fn(),
    linkCanvas: vi.fn(),
    saveViewport,
    close: vi.fn(),
    saveCanvas,
  };
  const wrapper = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);
  const view = renderHook(() => useCanvasHistory(repository, initial), { wrapper });
  return { ...view, initial, saveCanvas, saveViewport };
}

describe('histórico e salvamento do canvas', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('protege a saída até concluir a gravação e remove o aviso ao desmontar', async () => {
    const { result, initial, saveCanvas, unmount } = setup();
    const canLeave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(canLeave()).toBe(true);
    act(() => result.current.commit({ ...initial, nodes: [] }));
    expect(canLeave()).toBe(false);
    saveCanvas.mockRejectedValueOnce(new Error('Falha'));
    await act(async () => { await expect(result.current.flush()).rejects.toThrow('Falha'); });
    expect(canLeave()).toBe(false);
    await act(() => result.current.flush());
    expect(canLeave()).toBe(true);
    act(() => result.current.undo());
    expect(canLeave()).toBe(false);
    unmount();
    expect(canLeave()).toBe(true);
  });

  it('começa salvo e consolida alterações sem registrar a câmera no histórico', async () => {
    const { result, initial, saveCanvas } = setup();
    expect(result.current.status).toBe('saved');
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(saveCanvas).not.toHaveBeenCalled();

    const moved: CanvasSnapshot = {
      ...initial,
      nodes: initial.nodes.map((node) => ({ ...node, position: { x: 42, y: 50 } })),
    };
    act(() => result.current.commit(moved));
    expect(result.current.status).toBe('pending');
    expect(result.current.canUndo).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(600));
    const camera = { x: 80, y: 24, zoom: 1.3 };
    act(() => result.current.viewport(camera));
    await act(() => vi.advanceTimersByTimeAsync(799));
    expect(saveCanvas).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(saveCanvas).toHaveBeenCalledExactlyOnceWith(result.current.snapshot);
    expect(result.current.status).toBe('saved');

    act(() => result.current.undo());
    expect(result.current.snapshot.nodes).toBe(initial.nodes);
    expect(result.current.snapshot.canvas.viewport).toBe(camera);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(result.current.snapshot.nodes).toBe(moved.nodes);
    await act(() => result.current.flush());
  });

  it('desfaz e refaz a nota e sua ligação sem deixar arestas órfãs', async () => {
    const { result, initial, saveCanvas } = setup();
    const withNote = { ...initial, nodes: [...initial.nodes, note('sinal', 'Sinal na neblina')] };
    act(() => result.current.commit(withNote));
    act(() => result.current.commit({ ...withNote, edges: [edge] }));

    act(() => result.current.undo());
    expect(result.current.snapshot.edges).toEqual([]);
    act(() => result.current.undo());
    expect(result.current.snapshot.nodes.map(({ id }) => id)).toEqual(['cais']);
    act(() => result.current.redo());
    expect(result.current.snapshot.nodes.map(({ id }) => id)).toEqual(['cais', 'sinal']);
    act(() => result.current.redo());
    expect(result.current.snapshot.edges).toEqual([edge]);

    await act(() => result.current.flush());
    expect(saveCanvas).toHaveBeenLastCalledWith(result.current.snapshot);
  });

  it('salva apenas a câmera quando o quadro não mudou', async () => {
    const { result, saveCanvas, saveViewport } = setup();
    const camera = { x: 60, y: 125, zoom: 1.75 };
    act(() => result.current.viewport(camera));
    await act(() => result.current.flush());
    expect(result.current.canUndo).toBe(false);
    expect(saveCanvas).not.toHaveBeenCalled();
    expect(saveViewport).toHaveBeenCalledExactlyOnceWith('porto', camera);
  });

  it('cancela o debounce quando Desfazer retorna ao conteúdo já persistido', async () => {
    const { result, initial, saveCanvas, saveViewport } = setup();
    const withNote = { ...initial, nodes: [...initial.nodes, note('sinal', 'Sinal na neblina')] };
    act(() => result.current.commit(withNote));
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(saveCanvas).toHaveBeenCalledExactlyOnceWith(withNote);

    act(() => result.current.commit({ ...withNote, edges: [edge] }));
    await act(() => vi.advanceTimersByTimeAsync(400));
    act(() => result.current.undo());
    expect(result.current.status).toBe('saved');
    expect(result.current.canRedo).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(saveCanvas).toHaveBeenCalledTimes(1);

    const camera = { x: 20, y: 40, zoom: 1.25 };
    act(() => result.current.viewport(camera));
    await act(() => result.current.flush());
    expect(saveCanvas).toHaveBeenCalledTimes(1);
    expect(saveViewport).toHaveBeenCalledExactlyOnceWith('porto', camera);

    act(() => result.current.redo());
    await act(() => result.current.flush());
    expect(saveCanvas).toHaveBeenCalledTimes(2);
    expect(saveCanvas).toHaveBeenLastCalledWith({
      ...withNote, edges: [edge], canvas: { ...withNote.canvas, viewport: camera },
    });
  });

  it.each(['success', 'failure'] as const)(
    'mantém a gravação consistente ao desfazer um snapshot em curso: %s',
    async (outcome) => {
      const { result, initial, saveCanvas } = setup();
      let finish = () => {};
      saveCanvas.mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        finish = outcome === 'success' ? resolve : () => reject(new Error('Falha da transação'));
      }));
      const withNote = { ...initial, nodes: [...initial.nodes, note('sinal', 'Sinal na neblina')] };
      act(() => result.current.commit(withNote));
      await act(() => vi.advanceTimersByTimeAsync(800));
      act(() => result.current.undo());
      expect(result.current.status).toBe('saving');

      await act(async () => {
        const leaving = result.current.flush();
        finish();
        await leaving;
      });

      expect(result.current.snapshot).toBe(initial);
      expect(result.current.status).toBe('saved');
      expect(saveCanvas.mock.calls).toEqual(outcome === 'success' ? [[withNote], [initial]] : [[withNote]]);
    },
  );

  it('serializa gravações e aguarda a versão mais recente antes de sair', async () => {
    const { result, initial, saveCanvas } = setup();
    let finishFirst = () => {};
    saveCanvas.mockImplementationOnce(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    const first = { ...initial, nodes: [...initial.nodes, note('sinal', 'Sinal na neblina')] };
    act(() => result.current.commit(first));
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(result.current.status).toBe('saving');

    const second = { ...first, edges: [edge] };
    act(() => result.current.commit(second));
    const leaving = result.current.flush();
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(saveCanvas).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishFirst();
      await leaving;
    });

    expect(saveCanvas.mock.calls).toEqual([[first], [second]]);
    expect(result.current.status).toBe('saved');
  });

  it('mantém a última alteração após falha e permite tentar novamente', async () => {
    const { result, initial, saveCanvas } = setup();
    const failure = new Error('Disco cheio');
    let rejectFirst = (_error: Error) => {};
    saveCanvas.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectFirst = reject; }));
    const first = { ...initial, nodes: [...initial.nodes, note('sinal', 'Sinal na neblina')] };
    act(() => result.current.commit(first));
    await act(() => vi.advanceTimersByTimeAsync(800));
    const latest = { ...first, edges: [edge] };
    act(() => result.current.commit(latest));
    await act(async () => {
      const leaving = result.current.flush();
      rejectFirst(failure);
      await expect(leaving).rejects.toBe(failure);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.snapshot).toBe(latest);
    expect(result.current.canUndo).toBe(true);

    await act(async () => result.current.retry());
    expect(result.current.status).toBe('saved');
    expect(saveCanvas.mock.calls).toEqual([[first], [latest]]);
  });

  it('aceita o resultado já persistido e registra uma etapa no histórico', async () => {
    const { result, initial, saveCanvas } = setup();
    const updated = { ...initial, nodes: [...initial.nodes, note('externo', 'Referência')] };
    await act(() => result.current.flush());
    act(() => result.current.acceptPersisted(updated));
    expect(result.current.status).toBe('saved');
    expect(result.current.canUndo).toBe(true);
    expect(result.current.snapshot).toBe(updated);
    await act(() => vi.advanceTimersByTimeAsync(800));
    expect(saveCanvas).not.toHaveBeenCalled();

    act(() => result.current.undo());
    await act(() => result.current.flush());
    expect(saveCanvas).toHaveBeenCalledExactlyOnceWith(initial);
  });
});
