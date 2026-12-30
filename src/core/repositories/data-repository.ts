import type {
  CanvasRecord,
  CanvasSnapshot,
  NodeStyleDefaultsMap,
  Position,
  ReferenceCard,
  SubcanvasCard,
  Viewport,
  WorkspaceRecord,
} from '../domain/canvas'

export interface DataRepository {
  getWorkspace(id: string): Promise<WorkspaceRecord | undefined>
  listWorkspaces(): Promise<WorkspaceRecord[]>
  createWorkspace(name: string, canvasName: string): Promise<{
    workspace: WorkspaceRecord
    canvas: CanvasRecord
  }>
  createRootCanvas(workspaceId: string, name: string): Promise<CanvasRecord>
  renameWorkspace(id: string, name: string): Promise<void>
  renameCanvas(id: string, name: string): Promise<void>
  exportWorkspace(id: string): Promise<string>
  deleteWorkspace(id: string, confirmedName: string): Promise<void>
  deleteCanvas(id: string): Promise<string>
  importWorkspace(json: string): Promise<WorkspaceRecord>
  listCanvases(workspaceId: string): Promise<CanvasRecord[]>
  getCanvas(id: string): Promise<CanvasSnapshot | undefined>
  saveCanvas(snapshot: CanvasSnapshot): Promise<void>
  saveViewport(canvasId: string, viewport: Viewport): Promise<void>
  saveTags?(
    workspaceId: string,
    tags: NonNullable<WorkspaceRecord['tags']>,
    canvasId: string,
    tagIds: string[],
  ): Promise<void>
  saveWorkspaceDefaultStyles?(
    workspaceId: string,
    defaultStyles: NodeStyleDefaultsMap | undefined,
  ): Promise<void>
  createSubcanvas(parentId: string, name: string, position: Position): Promise<{
    canvas: CanvasRecord
    card: SubcanvasCard
  }>
  linkCanvas(sourceId: string, targetId: string, position: Position): Promise<ReferenceCard>
  stageImage?(id: string, blob: Blob): void
  getImage?(id: string): Promise<Blob | undefined>
  close(): void
}
