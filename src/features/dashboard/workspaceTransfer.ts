import type { WorkspaceRecord } from '@/core/domain/canvas';
import { getUtf8ByteLength, MAX_BACKUP_BYTES } from '@/core/domain/imageBackup';
import type { DataRepository } from '@/core/repositories/data-repository';
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository';

type TransferCapableRepository = DataRepository & {
  exportWorkspace?: (id: string) => Promise<string>;
  importWorkspace?: (json: string) => Promise<WorkspaceRecord>;
};

export const MAX_BACKUP_FILE_BYTES = MAX_BACKUP_BYTES;

export type BackupPreviewInfo = {
  workspaceName: string | null;
  canvasCount: number | null;
  schemaVersion: number | null;
  validJson: boolean;
  imageCount?: number;
};

export function assertBackupSizeLimit(
  jsonContent: string,
  maxBytes = MAX_BACKUP_FILE_BYTES,
): number {
  const byteLength = getUtf8ByteLength(jsonContent);
  if (byteLength > maxBytes) {
    throw new Error(
      'O arquivo de backup excede o limite máximo de 100 MiB permitido para importação e restauração.',
    );
  }
  return byteLength;
}

export async function exportWorkspaceBackup(workspaceId: string): Promise<string> {
  const repo = (await openNexoraRepository()) as TransferCapableRepository;
  try {
    if (typeof repo.exportWorkspace !== 'function') {
      throw new Error('A exportação de projetos não está disponível no momento.');
    }
    const json = await repo.exportWorkspace(workspaceId);
    assertBackupSizeLimit(json);
    return json;
  } finally {
    repo.close();
  }
}

export async function importWorkspaceBackup(json: string): Promise<WorkspaceRecord> {
  assertBackupSizeLimit(json);
  const repo = (await openNexoraRepository()) as TransferCapableRepository;
  try {
    if (typeof repo.importWorkspace !== 'function') {
      throw new Error('A importação de projetos não está disponível no momento.');
    }
    return await repo.importWorkspace(json);
  } finally {
    repo.close();
  }
}

export function buildBackupFilename(workspaceName: string, date = new Date()): string {
  const slug = workspaceName
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const stamp = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return `nexora-${slug || 'projeto'}-${stamp}.json`;
}

export function triggerJsonDownload(
  filename: string,
  jsonContent: string,
  maxBytes = MAX_BACKUP_FILE_BYTES,
): void {
  assertBackupSizeLimit(jsonContent, maxBytes);
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

export async function readTextFile(file: File): Promise<string> {
  if (file.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error('O arquivo de backup excede o limite máximo permitido para importação.');
  }
  const content =
    typeof file.text === 'function'
      ? await file.text()
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
          reader.readAsText(file, 'utf-8');
        });
  assertBackupSizeLimit(content);
  return content;
}

function getOwnProperty(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function inspectBackupJson(json: string): BackupPreviewInfo {
  if (getUtf8ByteLength(json) > MAX_BACKUP_FILE_BYTES) {
    return { workspaceName: null, canvasCount: null, schemaVersion: null, validJson: false };
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { workspaceName: null, canvasCount: null, schemaVersion: null, validJson: false };
    }
    const record = parsed as Record<string, unknown>;
    const rawWorkspace = getOwnProperty(record, 'workspace');
    const workspace =
      rawWorkspace && typeof rawWorkspace === 'object' && !Array.isArray(rawWorkspace)
        ? (rawWorkspace as Record<string, unknown>)
        : null;
    const workspaceNameValue = workspace ? getOwnProperty(workspace, 'name') : undefined;
    const rootNameValue = getOwnProperty(record, 'name');
    const rawName =
      typeof workspaceNameValue === 'string'
        ? workspaceNameValue.trim()
        : typeof rootNameValue === 'string'
          ? rootNameValue.trim()
          : '';
    const canvasesValue = getOwnProperty(record, 'canvases');
    const canvasCount = Array.isArray(canvasesValue) ? canvasesValue.length : null;
    const schemaVersionValue = getOwnProperty(record, 'schemaVersion');
    const versionValue = getOwnProperty(record, 'version');
    const rawVersion =
      typeof schemaVersionValue === 'number'
        ? schemaVersionValue
        : typeof versionValue === 'number'
          ? versionValue
          : null;
    const imagesValue = getOwnProperty(record, 'images');
    const imageCount = Array.isArray(imagesValue) ? imagesValue.length : undefined;
    return {
      workspaceName: rawName || null,
      canvasCount,
      schemaVersion: rawVersion,
      validJson: true,
      ...(imageCount !== undefined ? { imageCount } : {}),
    };
  } catch {
    return { workspaceName: null, canvasCount: null, schemaVersion: null, validJson: false };
  }
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}
