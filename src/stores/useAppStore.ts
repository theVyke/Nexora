import { create } from 'zustand';

export type ActiveTool = 'select' | 'pan';

export interface AppShellState {
  activeTool: ActiveTool;
  zoomPercent: number;
  setActiveTool: (tool: ActiveTool) => void;
  setZoomPercent: (zoomPercent: number) => void;
}

export const useAppStore = create<AppShellState>((set) => ({
  activeTool: 'select',
  zoomPercent: 100,
  setActiveTool: (activeTool) => set({ activeTool }),
  setZoomPercent: (zoomPercent) =>
    set({ zoomPercent: Math.min(400, Math.max(10, Math.round(zoomPercent))) }),
}));
