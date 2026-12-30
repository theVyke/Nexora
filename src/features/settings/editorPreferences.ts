import {
  nodeStyleDefaultsMapSchema,
  type NodeStyleDefaultsMap,
  type NodeStylePreset,
  type NodeTypeKey,
} from '@/core/domain/canvas';
import { demoIds } from '@/infrastructure/database/dexie/demo-data';

export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

export interface AppearancePreferences {
  theme: ThemePreference;
  reducedMotion: boolean;
  bloomStrength: number;
}

export interface AppliedAppearance {
  theme: ResolvedTheme;
  reducedMotion: boolean;
  bloomStrength: number;
}

type BooleanPreference =
  | 'confirmDeletion'
  | 'openPropertiesOnSelection'
  | 'reducedMotion'
  | 'snapEnabled';
type PreferenceName = BooleanPreference | 'theme' | 'bloomStrength' | 'defaultNodeStyles' | 'defaultEdgePath' | 'defaultEdgeAnchorMode' | 'groupDragMembership';

export type EdgePathPreference = 'bezier' | 'rounded' | 'orthogonal' | 'straight';
export const DEFAULT_EDGE_PATH: EdgePathPreference = 'bezier';

export type EdgeAnchorModePreference = 'auto' | 'fixed';
export const DEFAULT_EDGE_ANCHOR_MODE: EdgeAnchorModePreference = 'auto';

export type GroupDragMembershipPreference = 'manual' | 'enter' | 'enter-exit';
export const DEFAULT_GROUP_DRAG_MEMBERSHIP: GroupDragMembershipPreference = 'manual';

const memoryFallback = new Map<string, string>();
const appearanceListeners = new Set<() => void>();

function getStorageKey(preference: PreferenceName, demo: boolean): string {
  return `nexora.${demo ? 'demo' : 'personal'}.${preference}`;
}

function readRaw(preference: PreferenceName, demo: boolean): string | null {
  const key = getStorageKey(preference, demo);
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage.getItem(key);
    }
  } catch {
    // Usa a preferência da sessão se o navegador bloquear o armazenamento.
  }
  return memoryFallback.get(key) ?? null;
}

function writeRaw(preference: PreferenceName, value: string, demo: boolean): void {
  const key = getStorageKey(preference, demo);
  memoryFallback.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // A preferência continua disponível nesta sessão.
  }
}

function notifyAppearanceListeners(): void {
  for (const listener of appearanceListeners) {
    listener();
  }
}

function readBooleanPreference(
  preference: BooleanPreference,
  demo: boolean,
  defaultValue: boolean,
): boolean {
  const raw = readRaw(preference, demo);
  if (raw !== 'true' && raw !== 'false') {
    return defaultValue;
  }
  return raw === 'true';
}

function writeBooleanPreference(
  preference: BooleanPreference,
  enabled: boolean,
  demo: boolean,
): void {
  writeRaw(preference, String(enabled), demo);
}

export function clampBloomStrength(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  const clamped = Math.min(1, Math.max(0, value));
  return Math.round(clamped * 100) / 100;
}

export function shouldConfirmDeletion(demo = false): boolean {
  return readBooleanPreference('confirmDeletion', demo, true);
}

export function setConfirmDeletion(enabled: boolean, demo = false): void {
  writeBooleanPreference('confirmDeletion', enabled, demo);
}

export function shouldOpenPropertiesOnSelection(demo = false): boolean {
  return readBooleanPreference('openPropertiesOnSelection', demo, true);
}

export function setOpenPropertiesOnSelection(enabled: boolean, demo = false): void {
  writeBooleanPreference('openPropertiesOnSelection', enabled, demo);
}

export function isSnapEnabled(demo = false): boolean {
  return readBooleanPreference('snapEnabled', demo, true);
}

export function setSnapEnabled(enabled: boolean, demo = false): void {
  writeBooleanPreference('snapEnabled', enabled, demo);
}

export function getThemePreference(demo = false): ThemePreference {
  const raw = readRaw('theme', demo);
  if (raw === 'dark' || raw === 'light' || raw === 'system') {
    return raw;
  }
  return 'dark';
}

export function setThemePreference(theme: ThemePreference, demo = false): void {
  writeRaw('theme', theme, demo);
  applyAppearancePreferences(demo);
  notifyAppearanceListeners();
}

export function shouldReduceMotion(demo = false): boolean {
  return readBooleanPreference('reducedMotion', demo, false);
}

export function setReduceMotion(enabled: boolean, demo = false): void {
  writeBooleanPreference('reducedMotion', enabled, demo);
  applyAppearancePreferences(demo);
  notifyAppearanceListeners();
}

export function getBloomStrength(demo = false): number {
  const raw = readRaw('bloomStrength', demo);
  if (raw === null || raw.trim() === '') {
    return 1;
  }
  const parsed = Number(raw);
  return clampBloomStrength(parsed);
}

export function setBloomStrength(value: number, demo = false): void {
  const normalized = clampBloomStrength(value);
  writeRaw('bloomStrength', String(normalized), demo);
  applyAppearancePreferences(demo);
  notifyAppearanceListeners();
}

export function getAppearancePreferences(demo = false): AppearancePreferences {
  return {
    theme: getThemePreference(demo),
    reducedMotion: shouldReduceMotion(demo),
    bloomStrength: getBloomStrength(demo),
  };
}

export function resolveTheme(theme: ThemePreference): ResolvedTheme {
  if (theme === 'dark' || theme === 'light') {
    return theme;
  }
  if (typeof globalThis.matchMedia === 'function') {
    try {
      return globalThis.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }
  return 'dark';
}

export function applyAppearancePreferences(
  demo = false,
  root?: HTMLElement | null,
): AppliedAppearance {
  const preferences = getAppearancePreferences(demo);
  const resolved: AppliedAppearance = {
    theme: resolveTheme(preferences.theme),
    reducedMotion: preferences.reducedMotion,
    bloomStrength: preferences.bloomStrength,
  };

  const target =
    root !== undefined
      ? root
      : typeof document !== 'undefined'
        ? document.documentElement
        : null;

  if (target) {
    target.dataset.theme = resolved.theme;
    target.dataset.reducedMotion = String(resolved.reducedMotion);
    target.style.setProperty('--nexora-bloom-strength', String(resolved.bloomStrength));
    target.style.colorScheme = resolved.theme;
  }

  return resolved;
}

export function subscribeAppearancePreferences(listener: () => void): () => void {
  appearanceListeners.add(listener);
  return () => {
    appearanceListeners.delete(listener);
  };
}

export function getGlobalDefaultStyles(demo = false): NodeStyleDefaultsMap {
  const raw = readRaw('defaultNodeStyles', demo);
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    const result = nodeStyleDefaultsMapSchema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

export function setGlobalDefaultStyle(
  nodeType: NodeTypeKey,
  preset: NodeStylePreset | null,
  demo = false,
): NodeStyleDefaultsMap {
  const current = { ...getGlobalDefaultStyles(demo) };
  if (preset === null) {
    delete current[nodeType];
  } else {
    current[nodeType] = structuredClone(preset);
  }
  writeRaw('defaultNodeStyles', JSON.stringify(current), demo);
  return current;
}

export function getDefaultEdgePath(demo = false): EdgePathPreference {
  const raw = readRaw('defaultEdgePath', demo);
  if (raw === 'bezier' || raw === 'rounded' || raw === 'orthogonal' || raw === 'straight') {
    return raw;
  }
  return DEFAULT_EDGE_PATH;
}

export function setDefaultEdgePath(path: EdgePathPreference, demo = false): void {
  writeRaw('defaultEdgePath', path, demo);
}

export function getDefaultEdgeAnchorMode(demo = false): EdgeAnchorModePreference {
  const raw = readRaw('defaultEdgeAnchorMode', demo);
  if (raw === 'auto' || raw === 'fixed') {
    return raw;
  }
  return DEFAULT_EDGE_ANCHOR_MODE;
}

export function setDefaultEdgeAnchorMode(mode: EdgeAnchorModePreference, demo = false): void {
  writeRaw('defaultEdgeAnchorMode', mode, demo);
}

export function getGroupDragMembership(demo = false): GroupDragMembershipPreference {
  const raw = readRaw('groupDragMembership', demo);
  if (raw === 'manual' || raw === 'enter' || raw === 'enter-exit') {
    return raw;
  }
  return DEFAULT_GROUP_DRAG_MEMBERSHIP;
}

export function setGroupDragMembership(mode: GroupDragMembershipPreference, demo = false): void {
  writeRaw('groupDragMembership', mode, demo);
}

export function isDemoPathname(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/demo' || normalized.startsWith('/demo/')) {
    return true;
  }
  if (normalized === '/editor' || normalized.startsWith('/editor/')) {
    return true;
  }
  const demoPrefix = `/workspaces/${demoIds.workspace}`;
  return normalized === demoPrefix || normalized.startsWith(`${demoPrefix}/`);
}
