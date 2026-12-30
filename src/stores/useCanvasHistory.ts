import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { CanvasSnapshot, Viewport } from '@/core/domain/canvas';
import type { DataRepository } from '@/core/repositories/data-repository';

type SaveStatus = 'pending' | 'saving' | 'saved' | 'error';

export interface CanvasHistory {
  snapshot: CanvasSnapshot;
  commit(next: CanvasSnapshot): void;
  commitBatch(next: CanvasSnapshot): void;
  viewport(next: Viewport): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  status: SaveStatus;
  flush(): Promise<void>;
  retry(): void;
  acceptPersisted(next: CanvasSnapshot): void;
}

const SAVE_DELAY = 800;

function withViewport(snapshot: CanvasSnapshot, viewport: Viewport): CanvasSnapshot {
  if (snapshot.canvas.viewport === viewport) return snapshot;
  return { ...snapshot, canvas: { ...snapshot.canvas, viewport } };
}

function sameViewport(first: Viewport, second: Viewport): boolean {
  return first.x === second.x && first.y === second.y && first.zoom === second.zoom;
}

function sameContent(first: CanvasSnapshot, second: CanvasSnapshot): boolean {
  const a = first.canvas;
  const b = second.canvas;
  return first.nodes === second.nodes && first.edges === second.edges && first.groups === second.groups &&
    a.id === b.id && a.workspaceId === b.workspaceId && a.parentCanvasId === b.parentCanvasId &&
    a.name === b.name && a.description === b.description && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt &&
    a.defaultStyles === b.defaultStyles;
}

function sameSnapshot(first: CanvasSnapshot, second: CanvasSnapshot): boolean {
  return sameContent(first, second) && sameViewport(first.canvas.viewport, second.canvas.viewport);
}

function createCanvasHistory(repository: DataRepository, initial: CanvasSnapshot) {
  return createStore<CanvasHistory>()((set, get) => {
    const past: CanvasSnapshot[] = [];
    const future: CanvasSnapshot[] = [];
    let persisted = initial;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let saving: Promise<void> | undefined;

    function flush(): Promise<void> {
      clearTimeout(timer);
      if (saving) return saving;
      if (sameSnapshot(get().snapshot, persisted)) {
        set({ status: 'saved' });
        return Promise.resolve();
      }

      // One writer per canvas. Changes received mid-write must be written afterwards.
      saving = Promise.resolve().then(async () => {
        while (!sameSnapshot(get().snapshot, persisted)) {
          const attempted = get().snapshot;
          set({ status: 'saving' });
          try {
            if (sameContent(attempted, persisted)) {
              await repository.saveViewport(attempted.canvas.id, attempted.canvas.viewport);
            } else {
              await repository.saveCanvas(attempted);
            }
          } catch (error) {
            if (sameSnapshot(get().snapshot, persisted)) {
              // The failed write did not change storage and the user has already reverted it.
              break;
            }
            set({ status: 'error' });
            throw error;
          }
          persisted = attempted;
        }
        set({ status: 'saved' });
      }).finally(() => {
        saving = undefined;
      });
      return saving;
    }

    function retry() {
      // Background errors remain visible in status. Navigation callers can await flush.
      void flush().catch(() => {});
    }

    function publish(snapshot: CanvasSnapshot) {
      clearTimeout(timer);
      const status = saving ? 'saving' : sameSnapshot(snapshot, persisted) ? 'saved' : 'pending';
      set({ snapshot, status, canUndo: past.length > 0, canRedo: future.length > 0 });
      if (status === 'pending') {
        timer = setTimeout(retry, SAVE_DELAY);
      }
    }

    function record(snapshot: CanvasSnapshot) {
      past.push(get().snapshot);
      future.length = 0;
      publish(snapshot);
    }

    function step(from: CanvasSnapshot[], to: CanvasSnapshot[]) {
      const snapshot = from.pop();
      if (!snapshot) return;
      const current = get().snapshot;
      to.push(current);
      publish(withViewport(snapshot, current.canvas.viewport));
    }

    function checkCanvas(snapshot: CanvasSnapshot) {
      if (snapshot.canvas.id !== initial.canvas.id) {
        throw new Error('O histórico pertence a outro canvas.');
      }
    }

    return {
      snapshot: initial,
      status: 'saved',
      canUndo: false,
      canRedo: false,
      commit(next) {
        checkCanvas(next);
        const current = get().snapshot;
        if (next === current) return;
        record(withViewport(next, current.canvas.viewport));
      },
      commitBatch(next) {
        checkCanvas(next);
        const current = get().snapshot;
        if (next === current) return;
        record(withViewport(next, current.canvas.viewport));
      },
      viewport(next) {
        const current = get().snapshot;
        if (sameViewport(current.canvas.viewport, next)) return;
        publish(withViewport(current, next));
      },
      undo: () => step(past, future),
      redo: () => step(future, past),
      flush,
      retry,
      acceptPersisted(next) {
        checkCanvas(next);
        const current = get().snapshot;
        if (saving || !sameSnapshot(current, persisted)) {
          throw new Error('Salve as alterações antes de atualizar o canvas.');
        }
        if (next === current) return;
        past.push(current);
        future.length = 0;
        persisted = next;
        publish(next);
      },
    };
  });
}

/** Mount once per canvas id. Route transitions should await flush before unmounting. */
export function useCanvasHistory(repository: DataRepository, initial: CanvasSnapshot): CanvasHistory {
  const [history] = useState(() => createCanvasHistory(repository, initial));
  useEffect(() => {
    const guardExit = (event: BeforeUnloadEvent) => {
      if (history.getState().status === 'saved') return;
      event.preventDefault();
      event.returnValue = true;
    };
    const saveWhenHidden = () => {
      if (document.hidden && history.getState().status === 'pending') history.getState().retry();
    };
    window.addEventListener('beforeunload', guardExit);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      window.removeEventListener('beforeunload', guardExit);
      document.removeEventListener('visibilitychange', saveWhenHidden);
    };
  }, [history]);
  return useStore(history);
}
