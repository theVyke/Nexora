import { useRef, useState } from 'react'
import { currentVersion, findUpdate, installUpdate, launcherToken, type Candidate } from './updates'

interface Props {
  flush?: () => Promise<void>
  backup?: () => Promise<void>
  project?: string
  applying: boolean
  setApplying: (value: boolean) => void
  busy: boolean
}

export function UpdatePanel({ flush, backup, project, applying, setApplying, busy }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)

  const fail = (reason: unknown) => {
    setMessage(reason instanceof Error ? reason.message : 'Não foi possível atualizar.')
    setError(true)
  }
  const check = async (file?: File) => {
    setChecking(true)
    setCandidate(null)
    setError(false)
    setMessage(file ? 'Validando pacote…' : 'Consultando versões no GitHub…')
    try {
      const next = await findUpdate(file)
      setCandidate(next)
      setMessage(next ? 'Pacote verificado.' : 'Nenhuma versão mais recente disponível.')
    } catch (reason) { fail(reason) }
    finally { setChecking(false) }
  }
  const install = async () => {
    if (!candidate || applying) return
    setApplying(true)
    setError(false)
    setMessage('Salvando e testando a nova versão…')
    try { await installUpdate(candidate, flush) }
    catch (reason) {
      fail(reason)
      setApplying(false)
    }
  }

  return (
    <section className="deletion-settings-dialog__section nx-update" aria-label="Sobre o Nexora">
      <h3 className="deletion-settings-dialog__section-title">Sobre o Nexora</h3>
      <p>Versão {currentVersion} · {location.origin}</p>
      <p className="deletion-settings-dialog__note">
        Seus projetos ficam neste navegador, perfil e endereço. Faça um backup de cada projeto importante antes de atualizar.
      </p>
      {launcherToken ? <>
        <p className="deletion-settings-dialog__note">
          A verificação consulta o GitHub e baixa o pacote disponível. Para atualizar offline, escolha um arquivo .nxupdate.
        </p>
        <input ref={input} hidden type="file" accept=".nxupdate" aria-label="Arquivo de atualização"
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void check(file)
          }} />
        {!candidate && <div className="nx-update-actions">
          <button type="button" disabled={checking || busy} onClick={() => void check()}>Verificar atualizações</button>
          <button type="button" disabled={checking || busy} onClick={() => input.current?.click()}>Escolher pacote</button>
        </div>}
        {candidate && <div className="nx-update-release">
          <strong>Versão {candidate.info.version}</strong>
          <p>{candidate.info.notes}</p>
          <p>Sem migração do banco. Feche as outras abas do Nexora.</p>
          {project && <p>Projeto selecionado para backup: {project}</p>}
          <div className="nx-update-actions">
            <button type="button" disabled={applying || busy} onClick={() => {
              setCandidate(null)
              setMessage('')
            }}>Depois</button>
            {backup && <button type="button" disabled={applying || busy} onClick={backup}>Fazer backup</button>}
            <button className="nx-update-primary" type="button" disabled={applying || busy}
              onClick={install}>Atualizar e reabrir</button>
          </div>
        </div>}
        {message && <p role={error ? 'alert' : 'status'}>{message}</p>}
      </> : <>
        <p className="deletion-settings-dialog__note">
          Esta instalação não usa o iniciador. Para atualizar, substitua o build na mesma origem.
          Se mudar de endereço, exporte os projetos em JSON e importe no novo endereço.
        </p>
        <a href="https://github.com/theVyke/Nexora/releases" target="_blank" rel="noreferrer">
          Verificar atualizações no GitHub ↗
        </a>
      </>}
    </section>
  )
}
