import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { Check, FolderPlus, Layers, Pencil, Plus, Ungroup, UserMinus, X } from 'lucide-react'
import type { CanvasSnapshot, GroupRecord, NodeRecord } from '../../core/domain/canvas'
import { setConfirmDeletion, shouldConfirmDeletion } from '../settings/editorPreferences'
import { isDemoSnapshot } from './cardActions'
import {
  addMembers,
  createGroup,
  removeMember,
  ungroup,
  updateGroup,
} from './groupActions'
import { normalizeHexColor } from './nodeStyle'
import { getNodeLabel } from './types'
import './GroupControls.css'

export type GroupControlsProps = {
  snapshot: CanvasSnapshot
  selectedNodeIds: string[]
  selectedGroupId: string | null
  onCommit: (next: CanvasSnapshot) => void
  onSelectGroup: (id: string | null) => void
  onClear: () => void
  onPreviewGroupStyle?: (
    groupId: string | null,
    patch: Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>> | null,
  ) => void
}

type PendingConfirmation =
  | {
      kind: 'ungroup'
      group: GroupRecord
      memberCount: number
    }
  | {
      kind: 'remove-dissolve'
      group: GroupRecord
      node: NodeRecord
    }

const DEFAULT_GROUP_COLOR = '#878783'
const DEFAULT_GROUP_OPACITY_PERCENT = 7

const GROUP_COLOR_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#878783', name: 'Cinza padrão (#878783)' },
  { hex: '#EF4E03', name: 'Laranja Nexora (#EF4E03)' },
  { hex: '#5B7C99', name: 'Azul marinho (#5B7C99)' },
  { hex: '#6F8F72', name: 'Verde folha (#6F8F72)' },
  { hex: '#C49A45', name: 'Âmbar (#C49A45)' },
  { hex: '#9B7AA8', name: 'Violeta (#9B7AA8)' },
]

const GROUP_OPACITY_PRESETS = [0, 7, 25, 50, 100] as const

function resolveGroupColor(group: GroupRecord | null): string {
  if (!group?.color) {
    return DEFAULT_GROUP_COLOR
  }
  return normalizeHexColor(group.color) ?? DEFAULT_GROUP_COLOR
}

function resolveGroupOpacityPercent(group: GroupRecord | null): number {
  if (group?.fillOpacity === undefined || !Number.isFinite(group.fillOpacity)) {
    return DEFAULT_GROUP_OPACITY_PERCENT
  }
  return Math.min(100, Math.max(0, Math.round(group.fillOpacity * 100)))
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
  }
  return fallback
}

function clampOpacityPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_GROUP_OPACITY_PERCENT
  }
  return Math.min(100, Math.max(0, Math.round(value)))
}

type GroupStyleFieldsProps = {
  nameDraft: string
  colorDraft: string
  opacityPercent: number
  nameInputRef: RefObject<HTMLInputElement | null>
  colorInputRef: RefObject<HTMLInputElement | null>
  onNameChange: (value: string) => void
  onColorChange: (value: string) => void
  onOpacityChange: (percent: number) => void
}

function GroupStyleFields({
  nameDraft,
  colorDraft,
  opacityPercent,
  nameInputRef,
  colorInputRef,
  onNameChange,
  onColorChange,
  onOpacityChange,
}: GroupStyleFieldsProps) {
  const nameId = useId()
  const colorId = useId()
  const opacityId = useId()

  const normalizedColor = normalizeHexColor(colorDraft) ?? DEFAULT_GROUP_COLOR

  return (
    <div className="nexora-group-fields">
      <div className="nexora-group-field">
        <label htmlFor={nameId} className="nexora-group-label">
          Nome do grupo
        </label>
        <input
          ref={nameInputRef}
          id={nameId}
          type="text"
          className="nexora-group-input"
          value={nameDraft}
          placeholder="Ex.: Rota do sal"
          autoComplete="off"
          data-1p-ignore
          data-bwignore="true"
          data-lpignore="true"
          data-form-type="other"
          onChange={(event) => onNameChange(event.target.value)}
        />
      </div>

      <div className="nexora-group-field">
        <label htmlFor={colorId} className="nexora-group-label">
          Cor
        </label>
        <div className="nexora-group-color-row">
          <div
            className="nexora-group-color-preview"
            style={{ '--group-swatch': normalizedColor } as CSSProperties}
          >
            <input
              type="color"
              className="nexora-group-color-picker"
              aria-label="Seletor visual de cor"
              value={normalizedColor}
              onChange={(event) => onColorChange(event.target.value.toUpperCase())}
            />
          </div>
          <input
            ref={colorInputRef}
            id={colorId}
            type="text"
            className="nexora-group-hex"
            value={colorDraft}
            maxLength={7}
            autoComplete="off"
            data-1p-ignore
            data-bwignore="true"
            data-lpignore="true"
            data-form-type="other"
            spellCheck={false}
            onChange={(event) => onColorChange(event.target.value)}
          />
          <span className="nexora-group-color-format" aria-hidden="true">
            HEX
          </span>
        </div>
        <div className="nexora-group-swatches" role="group" aria-label="Paleta de cor do grupo">
          {GROUP_COLOR_SWATCHES.map(({ hex, name }) => (
            <button
              key={hex}
              type="button"
              className="nexora-group-swatch"
              style={{ '--group-swatch': hex } as CSSProperties}
              aria-label={name}
              aria-pressed={normalizedColor === hex}
              title={name}
              onClick={() => onColorChange(hex)}
            >
              {normalizedColor === hex && <Check size={10} strokeWidth={2} aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>

      <div className="nexora-group-field">
        <div className="nexora-group-opacity-head">
          <label htmlFor={opacityId} className="nexora-group-label">
            Opacidade
          </label>
          <output htmlFor={opacityId} className="nexora-group-opacity-value">
            {opacityPercent}%
          </output>
        </div>
        <input
          id={opacityId}
          type="range"
          min={0}
          max={100}
          step={1}
          className="nexora-group-range"
          value={opacityPercent}
          aria-valuetext={`${opacityPercent}%`}
          onChange={(event) => onOpacityChange(clampOpacityPercent(Number(event.target.value)))}
        />
        <div className="nexora-group-presets" role="group" aria-label="Atalhos de opacidade">
          {GROUP_OPACITY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="nexora-group-preset-btn"
              aria-pressed={opacityPercent === preset}
              onClick={() => onOpacityChange(preset)}
            >
              {preset}%
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function GroupControls({
  snapshot,
  selectedNodeIds,
  selectedGroupId,
  onCommit,
  onSelectGroup,
  onClear,
  onPreviewGroupStyle,
}: GroupControlsProps) {
  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [colorDraft, setColorDraft] = useState(DEFAULT_GROUP_COLOR)
  const [opacityPercent, setOpacityPercent] = useState(DEFAULT_GROUP_OPACITY_PERCENT)
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null)
  const [dontAskAgain, setDontAskAgain] = useState(false)

  const createTriggerRef = useRef<HTMLButtonElement>(null)
  const editTriggerRef = useRef<HTMLButtonElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const colorInputRef = useRef<HTMLInputElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  const confirmCheckboxRef = useRef<HTMLInputElement>(null)
  const confirmCancelRef = useRef<HTMLButtonElement>(null)
  const confirmActionRef = useRef<HTMLButtonElement>(null)

  const confirmTitleId = useId()
  const confirmDescId = useId()
  const confirmCheckboxId = useId()

  const isDemo = isDemoSnapshot(snapshot)

  const selectedGroup = useMemo(
    () => (selectedGroupId ? snapshot.groups.find((g) => g.id === selectedGroupId) ?? null : null),
    [snapshot.groups, selectedGroupId],
  )

  const selectedNodes = useMemo(() => {
    if (selectedNodeIds.length === 0) {
      return []
    }
    const idSet = new Set(selectedNodeIds)
    return snapshot.nodes.filter((node) => idSet.has(node.id))
  }, [snapshot.nodes, selectedNodeIds])

  const selectedUngroupedNodes = useMemo(
    () => selectedNodes.filter((node) => !node.groupId),
    [selectedNodes],
  )

  const selectedGroupedNodes = useMemo(
    () => selectedNodes.filter((node) => Boolean(node.groupId)),
    [selectedNodes],
  )

  const singleGroupedNode = useMemo(() => {
    if (selectedGroup || selectedNodes.length !== 1) {
      return null
    }
    const candidate = selectedNodes[0]
    if (!candidate.groupId) {
      return null
    }
    const group = snapshot.groups.find((g) => g.id === candidate.groupId)
    return group ? { node: candidate, group } : null
  }, [selectedGroup, selectedNodes, snapshot.groups])

  const selectedGroupMembers = useMemo(
    () => (selectedGroup ? snapshot.nodes.filter((node) => node.groupId === selectedGroup.id) : []),
    [snapshot.nodes, selectedGroup],
  )

  const availableUngroupedNodes = useMemo(
    () => (selectedGroup ? snapshot.nodes.filter((node) => !node.groupId) : []),
    [snapshot.nodes, selectedGroup],
  )

  const isMultiSelectionMode = !selectedGroup && selectedNodes.length >= 2
  const canCreateGroupFromSelection =
    isMultiSelectionMode &&
    selectedUngroupedNodes.length >= 2 &&
    selectedGroupedNodes.length === 0

  const selectionSignature = `${selectedGroupId ?? ''}|${selectedNodeIds.join(',')}`
  const editingGroupIdRef = useRef<string | null>(null)
  const initialEditValuesRef = useRef<{
    name: string
    color: string
    opacityPercent: number
  } | null>(null)
  const onPreviewRef = useRef(onPreviewGroupStyle)
  onPreviewRef.current = onPreviewGroupStyle

  useEffect(() => {
    if (editingGroupIdRef.current) {
      onPreviewRef.current?.(null, null)
      editingGroupIdRef.current = null
      initialEditValuesRef.current = null
    }
    setCreateOpen(false)
    setEditOpen(false)
    setFormError(null)
    setPendingConfirmation(null)
    setDontAskAgain(false)
  }, [selectionSignature])

  useEffect(() => {
    return () => {
      if (editingGroupIdRef.current) {
        onPreviewRef.current?.(null, null)
        editingGroupIdRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (createOpen || editOpen) {
      nameInputRef.current?.focus()
    }
  }, [createOpen, editOpen])

  useEffect(() => {
    if (pendingConfirmation) {
      confirmCancelRef.current?.focus()
    }
  }, [pendingConfirmation])

  const restoreFocus = (fallback?: HTMLElement | null) => {
    const target = returnFocusRef.current ?? fallback ?? null
    returnFocusRef.current = null
    if (target && target.isConnected) {
      target.focus()
    }
  }

  const emitEditPreview = (
    groupId: string,
    nextName: string,
    nextColor: string,
    nextOpacityPercent: number,
  ) => {
    const patch: Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>> = {}
    const trimmedName = nextName.trim()
    if (trimmedName.length > 0) {
      patch.name = trimmedName
    }
    const normalizedColor = normalizeHexColor(nextColor)
    if (normalizedColor) {
      patch.color = normalizedColor
    }
    patch.fillOpacity = clampOpacityPercent(nextOpacityPercent) / 100
    onPreviewRef.current?.(groupId, patch)
  }

  const clearEditPreview = () => {
    if (editingGroupIdRef.current) {
      editingGroupIdRef.current = null
      initialEditValuesRef.current = null
      onPreviewRef.current?.(null, null)
    }
  }

  const openCreateForm = () => {
    if (!canCreateGroupFromSelection) {
      setFormError('Cada cartão pode pertencer a apenas um grupo por vez.')
      return
    }
    returnFocusRef.current = createTriggerRef.current
    setNameDraft('')
    setColorDraft(DEFAULT_GROUP_COLOR)
    setOpacityPercent(DEFAULT_GROUP_OPACITY_PERCENT)
    setFormError(null)
    setCreateOpen(true)
  }

  const closeCreateForm = () => {
    setCreateOpen(false)
    setFormError(null)
    restoreFocus(createTriggerRef.current)
  }

  const openEditPanel = () => {
    if (!selectedGroup) {
      return
    }
    const initialColor = resolveGroupColor(selectedGroup)
    const initialOpacity = resolveGroupOpacityPercent(selectedGroup)
    returnFocusRef.current = editTriggerRef.current
    editingGroupIdRef.current = selectedGroup.id
    initialEditValuesRef.current = {
      name: selectedGroup.name,
      color: initialColor,
      opacityPercent: initialOpacity,
    }
    setNameDraft(selectedGroup.name)
    setColorDraft(initialColor)
    setOpacityPercent(initialOpacity)
    setFormError(null)
    setEditOpen(true)
  }

  const closeEditPanel = () => {
    clearEditPreview()
    setEditOpen(false)
    setFormError(null)
    restoreFocus(editTriggerRef.current)
  }

  const handleCreateSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()

    if (!canCreateGroupFromSelection) {
      setFormError('Selecione ao menos dois cartões sem grupo para criar um grupo.')
      return
    }

    const trimmedName = nameDraft.trim()
    if (trimmedName.length === 0) {
      setFormError('Informe um nome para o grupo.')
      nameInputRef.current?.focus()
      return
    }

    const normalizedColor = normalizeHexColor(colorDraft)
    if (!normalizedColor) {
      setFormError('Informe uma cor válida em hexadecimal (ex.: #878783).')
      colorInputRef.current?.focus()
      return
    }

    try {
      const next = createGroup(
        snapshot,
        selectedUngroupedNodes.map((node) => node.id),
        trimmedName,
        normalizedColor,
        clampOpacityPercent(opacityPercent) / 100,
      )
      const created = next.groups[next.groups.length - 1]
      setCreateOpen(false)
      setFormError(null)
      onCommit(next)
      onSelectGroup(created ? created.id : null)
    } catch (error) {
      setFormError(getErrorMessage(error, 'Não foi possível criar o grupo.'))
    }
  }

  const handleEditSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()

    if (!selectedGroup) {
      return
    }

    const trimmedName = nameDraft.trim()
    if (trimmedName.length === 0) {
      setFormError('Informe um nome para o grupo.')
      nameInputRef.current?.focus()
      return
    }

    const normalizedColor = normalizeHexColor(colorDraft)
    if (!normalizedColor) {
      setFormError('Informe uma cor válida em hexadecimal (ex.: #878783).')
      colorInputRef.current?.focus()
      return
    }

    try {
      const initial = initialEditValuesRef.current
      const patch: Partial<Pick<GroupRecord, 'name' | 'color' | 'fillOpacity'>> = {}
      if (!initial || trimmedName !== initial.name) {
        patch.name = trimmedName
      }
      if (!initial || normalizedColor !== initial.color) {
        patch.color = normalizedColor
      }
      const clampedOpacity = clampOpacityPercent(opacityPercent)
      if (!initial || clampedOpacity !== initial.opacityPercent) {
        patch.fillOpacity = clampedOpacity / 100
      }

      clearEditPreview()
      const next = Object.keys(patch).length > 0
        ? updateGroup(snapshot, selectedGroup.id, patch)
        : snapshot
      setEditOpen(false)
      setFormError(null)
      if (next !== snapshot) {
        onCommit(next)
      }
      restoreFocus(editTriggerRef.current)
    } catch (error) {
      setFormError(getErrorMessage(error, 'Não foi possível salvar as alterações do grupo.'))
    }
  }

  const executeUngroup = (group: GroupRecord) => {
    try {
      clearEditPreview()
      const next = ungroup(snapshot, group.id)
      setEditOpen(false)
      setFormError(null)
      onCommit(next)
      onSelectGroup(null)
      onClear()
    } catch (error) {
      setFormError(getErrorMessage(error, 'Não foi possível desagrupar este grupo.'))
    }
  }

  const executeRemoveMember = (group: GroupRecord, node: NodeRecord) => {
    try {
      const next = removeMember(snapshot, node.id)
      const stillExists = next.groups.some((item) => item.id === group.id)
      setFormError(null)
      if (!stillExists) {
        clearEditPreview()
      }
      onCommit(next)
      if (!stillExists) {
        setEditOpen(false)
        if (selectedGroupId === group.id) {
          onSelectGroup(null)
        }
      }
    } catch (error) {
      setFormError(getErrorMessage(error, 'Não foi possível remover o cartão do grupo.'))
    }
  }

  const requestUngroup = (group: GroupRecord, trigger: HTMLElement | null) => {
    const memberCount = snapshot.nodes.filter((node) => node.groupId === group.id).length
    if (shouldConfirmDeletion(isDemo)) {
      returnFocusRef.current = trigger
      setDontAskAgain(false)
      setPendingConfirmation({ kind: 'ungroup', group, memberCount })
      return
    }
    executeUngroup(group)
  }

  const requestRemoveMember = (
    group: GroupRecord,
    node: NodeRecord,
    trigger: HTMLElement | null,
  ) => {
    const memberCount = snapshot.nodes.filter((item) => item.groupId === group.id).length
    if (memberCount <= 2 && shouldConfirmDeletion(isDemo)) {
      returnFocusRef.current = trigger
      setDontAskAgain(false)
      setPendingConfirmation({ kind: 'remove-dissolve', group, node })
      return
    }
    executeRemoveMember(group, node)
  }

  const handleAddMember = (group: GroupRecord, node: NodeRecord) => {
    if (node.groupId) {
      setFormError('Este cartão já pertence a outro grupo.')
      return
    }
    try {
      const next = addMembers(snapshot, group.id, [node.id])
      setFormError(null)
      onCommit(next)
    } catch (error) {
      setFormError(getErrorMessage(error, 'Não foi possível adicionar o cartão ao grupo.'))
    }
  }

  const handleCancelConfirmation = () => {
    setPendingConfirmation(null)
    setDontAskAgain(false)
    restoreFocus()
  }

  const handleConfirmDestructive = () => {
    if (!pendingConfirmation) {
      return
    }
    if (dontAskAgain) {
      setConfirmDeletion(false, isDemo)
    }
    const action = pendingConfirmation
    setPendingConfirmation(null)
    setDontAskAgain(false)
    returnFocusRef.current = null

    if (action.kind === 'ungroup') {
      executeUngroup(action.group)
    } else {
      executeRemoveMember(action.group, action.node)
    }
  }

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      handleCancelConfirmation()
      return
    }
    if (event.key === 'Tab') {
      const focusable = [
        confirmCheckboxRef.current,
        confirmCancelRef.current,
        confirmActionRef.current,
      ].filter((el): el is HTMLInputElement | HTMLButtonElement => el !== null)
      if (focusable.length === 0) {
        return
      }
      const currentIndex = focusable.indexOf(
        document.activeElement as HTMLInputElement | HTMLButtonElement,
      )
      event.preventDefault()
      event.stopPropagation()
      if (event.shiftKey) {
        const prevIndex = currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1
        focusable[prevIndex]?.focus()
      } else {
        const nextIndex =
          currentIndex === -1 || currentIndex >= focusable.length - 1 ? 0 : currentIndex + 1
        focusable[nextIndex]?.focus()
      }
      return
    }
    event.stopPropagation()
  }

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      if (pendingConfirmation) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (createOpen) {
        closeCreateForm()
        return
      }
      if (editOpen) {
        closeEditPanel()
        return
      }
      onClear()
      return
    }
    const target = event.target as HTMLElement | null
    const isEditable =
      target !== null &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    if (
      !isEditable &&
      (event.ctrlKey || event.metaKey) &&
      (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')
    ) {
      // Permite que Ctrl+Z / Ctrl+Y propaguem ao histórico global do canvas.
      return
    }
    event.stopPropagation()
  }

  const shouldRender = Boolean(selectedGroup || isMultiSelectionMode || singleGroupedNode)
  if (!shouldRender) {
    return null
  }

  return (
    <>
      <section
        className="nexora-group-controls"
        aria-label="Controles de grupo"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleContainerKeyDown}
      >
        {isMultiSelectionMode && (
          <>
            <div className="nexora-group-bar">
              <div className="nexora-group-summary">
                <Layers size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="nexora-group-summary-text">
                  {selectedNodes.length} cartões selecionados
                </span>
              </div>

              <div className="nexora-group-bar-actions">
                {canCreateGroupFromSelection ? (
                  <button
                    ref={createTriggerRef}
                    type="button"
                    className="nexora-group-btn nexora-group-btn-primary"
                    aria-expanded={createOpen}
                    onClick={() => (createOpen ? closeCreateForm() : openCreateForm())}
                  >
                    <FolderPlus size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Agrupar</span>
                  </button>
                ) : (
                  <button
                    ref={createTriggerRef}
                    type="button"
                    className="nexora-group-btn"
                    disabled
                    title="Cada cartão pode pertencer a apenas um grupo por vez."
                  >
                    <FolderPlus size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Agrupar</span>
                  </button>
                )}

                <button
                  type="button"
                  className="nexora-group-icon-btn"
                  aria-label="Limpar seleção"
                  title="Limpar seleção"
                  onClick={onClear}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            {!canCreateGroupFromSelection && (
              <p className="nexora-group-notice" role="status">
                Cartões que já pertencem a um grupo não podem ser agrupados novamente.
              </p>
            )}

            {createOpen && canCreateGroupFromSelection && (
              <form className="nexora-group-panel" autoComplete="off" onSubmit={handleCreateSubmit} noValidate>
                <div className="nexora-group-panel-header">
                  <h2 className="nexora-group-panel-title">Novo grupo</h2>
                  <button
                    type="button"
                    className="nexora-group-icon-btn"
                    aria-label="Fechar formulário"
                    title="Fechar formulário"
                    onClick={closeCreateForm}
                  >
                    <X size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>

                <GroupStyleFields
                  nameDraft={nameDraft}
                  colorDraft={colorDraft}
                  opacityPercent={opacityPercent}
                  nameInputRef={nameInputRef}
                  colorInputRef={colorInputRef}
                  onNameChange={(value) => {
                    setNameDraft(value)
                    if (formError) setFormError(null)
                  }}
                  onColorChange={(value) => {
                    setColorDraft(value)
                    if (formError) setFormError(null)
                  }}
                  onOpacityChange={setOpacityPercent}
                />

                {formError && (
                  <p className="nexora-group-error" role="alert">
                    {formError}
                  </p>
                )}

                <div className="nexora-group-panel-actions">
                  <button
                    type="button"
                    className="nexora-group-btn"
                    onClick={closeCreateForm}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="nexora-group-btn nexora-group-btn-primary"
                  >
                    Criar grupo
                  </button>
                </div>
              </form>
            )}
          </>
        )}

        {selectedGroup && (
          <>
            <div className="nexora-group-bar">
              <div className="nexora-group-summary">
                <span
                  className="nexora-group-color-dot"
                  style={{ backgroundColor: resolveGroupColor(selectedGroup) }}
                  aria-hidden="true"
                />
                <span className="nexora-group-summary-text" title={selectedGroup.name}>
                  {selectedGroup.name}
                </span>
                <span className="nexora-group-count">
                  {selectedGroupMembers.length}{' '}
                  {selectedGroupMembers.length === 1 ? 'cartão' : 'cartões'}
                </span>
              </div>

              <div className="nexora-group-bar-actions">
                <button
                  ref={editTriggerRef}
                  type="button"
                  className="nexora-group-btn"
                  aria-expanded={editOpen}
                  onClick={() => (editOpen ? closeEditPanel() : openEditPanel())}
                >
                  <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Editar grupo</span>
                </button>

                <button
                  type="button"
                  className="nexora-group-btn nexora-group-btn-subtle-danger"
                  onClick={(event) => requestUngroup(selectedGroup, event.currentTarget)}
                >
                  <Ungroup size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Desagrupar</span>
                </button>

                <button
                  type="button"
                  className="nexora-group-icon-btn"
                  aria-label="Fechar controles do grupo"
                  title="Fechar controles do grupo"
                  onClick={onClear}
                >
                  <X size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            {formError && !editOpen && (
              <p className="nexora-group-error nexora-group-error-inline" role="alert">
                {formError}
              </p>
            )}

            {editOpen && (
              <div className="nexora-group-panel">
                <div className="nexora-group-panel-header">
                  <h2 className="nexora-group-panel-title">Editar grupo</h2>
                  <button
                    type="button"
                    className="nexora-group-icon-btn"
                    aria-label="Fechar edição"
                    title="Fechar edição"
                    onClick={closeEditPanel}
                  >
                    <X size={16} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>

                <form className="nexora-group-form" autoComplete="off" onSubmit={handleEditSubmit} noValidate>
                  <GroupStyleFields
                    nameDraft={nameDraft}
                    colorDraft={colorDraft}
                    opacityPercent={opacityPercent}
                    nameInputRef={nameInputRef}
                    colorInputRef={colorInputRef}
                    onNameChange={(value) => {
                      setNameDraft(value)
                      if (formError) setFormError(null)
                      emitEditPreview(selectedGroup.id, value, colorDraft, opacityPercent)
                    }}
                    onColorChange={(value) => {
                      setColorDraft(value)
                      if (formError) setFormError(null)
                      emitEditPreview(selectedGroup.id, nameDraft, value, opacityPercent)
                    }}
                    onOpacityChange={(percent) => {
                      setOpacityPercent(percent)
                      emitEditPreview(selectedGroup.id, nameDraft, colorDraft, percent)
                    }}
                  />

                  <p className="nexora-group-hint">
                    Arraste as alças da moldura para ajustar a margem. Segure <kbd>Shift</kbd> para redimensionar os cartões proporcionalmente.
                  </p>

                  {formError && (
                    <p className="nexora-group-error" role="alert">
                      {formError}
                    </p>
                  )}

                  <div className="nexora-group-panel-actions">
                    <button
                      type="button"
                      className="nexora-group-btn"
                      onClick={closeEditPanel}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="nexora-group-btn nexora-group-btn-primary"
                    >
                      Salvar
                    </button>
                  </div>
                </form>

                <div className="nexora-group-divider" role="separator" />

                <div className="nexora-group-section">
                  <h3 className="nexora-group-section-title">
                    Membros ({selectedGroupMembers.length})
                  </h3>
                  <ul className="nexora-group-member-list">
                    {selectedGroupMembers.map((member) => {
                      const label = getNodeLabel(member)
                      return (
                        <li key={member.id} className="nexora-group-member-item">
                          <span className="nexora-group-member-name" title={label}>
                            {label}
                          </span>
                          <button
                            type="button"
                            className="nexora-group-item-btn"
                            aria-label={`Remover ${label} do grupo`}
                            onClick={(event) =>
                              requestRemoveMember(selectedGroup, member, event.currentTarget)
                            }
                          >
                            <UserMinus size={13} strokeWidth={1.5} aria-hidden="true" />
                            <span>Remover</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>

                <div className="nexora-group-divider" role="separator" />

                <div className="nexora-group-section">
                  <h3 className="nexora-group-section-title">Adicionar cartão ao grupo</h3>
                  {availableUngroupedNodes.length > 0 ? (
                    <ul className="nexora-group-member-list">
                      {availableUngroupedNodes.map((candidate) => {
                        const label = getNodeLabel(candidate)
                        return (
                          <li key={candidate.id} className="nexora-group-member-item">
                            <span className="nexora-group-member-name" title={label}>
                              {label}
                            </span>
                            <button
                              type="button"
                              className="nexora-group-item-btn nexora-group-item-btn-add"
                              aria-label={`Adicionar ${label} ao grupo`}
                              onClick={() => handleAddMember(selectedGroup, candidate)}
                            >
                              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                              <span>Adicionar</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="nexora-group-empty">
                      Nenhum cartão sem grupo disponível neste canvas.
                    </p>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {singleGroupedNode && (
          <>
            <div className="nexora-group-bar">
              <div className="nexora-group-summary">
                <span
                  className="nexora-group-color-dot"
                  style={{ backgroundColor: resolveGroupColor(singleGroupedNode.group) }}
                  aria-hidden="true"
                />
                <span
                  className="nexora-group-summary-text"
                  title={singleGroupedNode.group.name}
                >
                  Grupo: {singleGroupedNode.group.name}
                </span>
              </div>

              <div className="nexora-group-bar-actions">
                <button
                  type="button"
                  className="nexora-group-btn"
                  onClick={(event) =>
                    requestRemoveMember(
                      singleGroupedNode.group,
                      singleGroupedNode.node,
                      event.currentTarget,
                    )
                  }
                >
                  <UserMinus size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Remover do grupo</span>
                </button>
              </div>
            </div>

            {formError && (
              <p className="nexora-group-error nexora-group-error-inline" role="alert">
                {formError}
              </p>
            )}
          </>
        )}
      </section>

      {pendingConfirmation && (
        <div
          className="nexora-dialog-backdrop nexora-group-dialog-backdrop"
          role="presentation"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={handleCancelConfirmation}
          onKeyDown={handleDialogKeyDown}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={confirmTitleId}
            aria-describedby={confirmDescId}
            className="nexora-dialog nexora-group-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={confirmTitleId} className="nexora-dialog-title">
              {pendingConfirmation.kind === 'ungroup'
                ? 'Desagrupar'
                : 'Remover cartão e dissolver grupo'}
            </h2>
            <p id={confirmDescId} className="nexora-dialog-body">
              {pendingConfirmation.kind === 'ungroup' ? (
                <>
                  Desagrupar <strong>{pendingConfirmation.group.name}</strong>? Os{' '}
                  {pendingConfirmation.memberCount} cartões e suas conexões serão preservados no
                  canvas.
                </>
              ) : (
                <>
                  Remover <strong>{getNodeLabel(pendingConfirmation.node)}</strong> deixará o grupo{' '}
                  <strong>{pendingConfirmation.group.name}</strong> com menos de dois cartões e o
                  grupo será dissolvido. Todos os cartões e suas conexões serão preservados.
                </>
              )}
            </p>

            <label className="nexora-dialog-checkbox-row" htmlFor={confirmCheckboxId}>
              <input
                ref={confirmCheckboxRef}
                id={confirmCheckboxId}
                type="checkbox"
                checked={dontAskAgain}
                onChange={(event) => setDontAskAgain(event.target.checked)}
              />
              <span>Não perguntar novamente</span>
            </label>

            <div className="nexora-dialog-actions">
              <button
                ref={confirmCancelRef}
                type="button"
                className="nexora-btn nexora-btn-secondary"
                onClick={handleCancelConfirmation}
              >
                Cancelar
              </button>
              <button
                ref={confirmActionRef}
                type="button"
                className="nexora-btn nexora-btn-danger"
                onClick={handleConfirmDestructive}
              >
                {pendingConfirmation.kind === 'ungroup' ? 'Desagrupar' : 'Remover do grupo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
