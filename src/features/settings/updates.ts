import { version } from '../../../package.json'
import { databaseVersion } from '@/core/databaseVersion'
import { openNexoraRepository } from '@/infrastructure/database/dexie/dexie-repository'

export const currentVersion = version
export const launcherToken = document.querySelector<HTMLMetaElement>('meta[name="nexora-launcher"]')?.content
const trial = document.querySelector<HTMLMetaElement>('meta[name="nexora-trial"]')?.content
const tabLock = 'nexora:active-tabs'
const gate = 'nexora:install'

export interface Candidate {
  available: true
  id: string
  info: { version: string; notes: string; databaseVersion: number }
}

async function checkTrial() {
  const query = new URLSearchParams(location.search)
  const canvasId = query.get('canvas')
  const workspaceId = query.get('workspace')
  const repo = await openNexoraRepository()
  try {
    const projects = await repo.listWorkspaces()
    if (workspaceId && !projects.some(project => project.id === workspaceId)) return false
    if (canvasId && (await repo.getCanvas(canvasId))?.canvas.workspaceId !== workspaceId) return false
    return true
  } finally {
    repo.close()
  }
}

// A trial runs in a hidden same-origin frame. Do not mount the editor or seed a demo.
export async function startDistribution(render: () => void) {
  if (trial) {
    const ok = await checkTrial().catch(() => false)
    window.parent.postMessage({ trial, version, databaseVersion, ok }, location.origin)
    return
  }
  if (!launcherToken || !navigator.locks) return render()
  await navigator.locks.request(gate, { mode: 'shared' }, async () => {
    const info = await fetch('/nexora-build.json', { cache: 'no-store' })
    if (!info.ok || (await info.json()).version !== version) {
      location.reload()
      return
    }
    // Register the reader before releasing the start gate, even for background tabs.
    await new Promise<void>(resolve => {
      void navigator.locks.request(tabLock, { mode: 'shared' }, () => new Promise<void>(release => {
        window.addEventListener('pagehide', () => release(), { once: true })
        window.addEventListener('pageshow', event => {
          if (event.persisted) location.reload()
        })
        render()
        resolve()
      }))
    })
  })
}

async function request(action: string, file?: File, id?: string) {
  if (!launcherToken) throw new Error('Abra o Nexora pelo iniciador para aplicar uma atualização.')
  const response = await fetch('/_nx/' + action, {
    method: 'POST', body: file, signal: AbortSignal.timeout(45000),
    headers: { 'X-Nexora': launcherToken, 'X-Build': version, 'X-Candidate': id ?? '' },
  }).catch(() => { throw new Error('Sem resposta do iniciador. Confira se ele está aberto e verifique a versão instalada.') })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Não foi possível validar a atualização.')
  return result
}

export async function findUpdate(file?: File): Promise<Candidate | null> {
  if (file && (file.size === 0 || file.size > 32 * 1024 * 1024)) {
    throw new Error('Selecione um arquivo .nxupdate de até 32 MiB.')
  }
  const candidate = await request(file ? 'upload' : 'check', file)
  if (!candidate.available) return null
  if (!/^[a-f0-9]{32}$/.test(candidate.id) || candidate.info?.databaseVersion !== databaseVersion)
    throw new Error('Atualização incompatível com o banco atual.')
  return candidate
}

function probe(candidate: Candidate): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.hidden = true
    const path = location.pathname.match(/^\/workspaces\/([^/]+)\/canvases\/([^/]+)$/)
    const query = path ? '?workspace=' + path[1] + '&canvas=' + path[2] : ''
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      frame.remove()
      if (ok) resolve()
      else reject(new Error('A nova versão não conseguiu abrir seus dados. A versão anterior continua ativa.'))
    }
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== location.origin ||
          event.data?.trial !== candidate.id) return
      finish(event.data.ok && event.data.version === candidate.info.version &&
        event.data.databaseVersion === databaseVersion)
    }
    const timer = setTimeout(() => finish(false), 20000)
    window.addEventListener('message', receive)
    frame.src = '/_trial/' + candidate.id + '/' + query
    document.body.append(frame)
  })
}

export async function installUpdate(candidate: Candidate, flush?: () => Promise<void>) {
  if (!navigator.locks) throw new Error('Use um navegador com suporte à coordenação entre abas.')
  await navigator.locks.request(gate, { ifAvailable: true }, async lock => {
    const { held } = await navigator.locks.query()
    if (!lock || held?.filter(item => item.name === tabLock).length !== 1)
      throw new Error('Feche as outras abas do Nexora e tente novamente.')
    if (document.querySelector('[data-editing="true"], .nexora-note-editor'))
      throw new Error('Conclua a edição aberta antes de atualizar.')
    try { await flush?.() } catch { throw new Error('Não foi possível salvar. Tente novamente antes de atualizar.') }
    await probe(candidate)
    const installed = await request('activate', undefined, candidate.id)
    if (installed.version !== candidate.info.version) throw new Error('Confira a versão no iniciador.')
    location.reload()
  })
}
