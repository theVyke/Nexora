import { afterEach, expect, it, vi } from 'vitest'
import { findUpdate, installUpdate, type Candidate } from '@/features/settings/updates'

const candidate: Candidate = {
  available: true, id: 'test', info: { version: '1.0.0', databaseVersion: 2, notes: '' },
}

afterEach(() => vi.unstubAllGlobals())

it('não consulta a rede sem iniciador ou com pacote vazio', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await expect(findUpdate()).rejects.toThrow('iniciador')
  await expect(findUpdate(new File([], 'empty.nxupdate'))).rejects.toThrow('32 MiB')
  expect(fetch).not.toHaveBeenCalled()
})

it('interrompe a instalação antes de carregar o pacote se a gravação falhar', async () => {
  vi.stubGlobal('navigator', { locks: {
    request: (_name: string, _options: unknown, run: (lock: object) => Promise<void>) => run({}),
    query: async () => ({ held: [{ name: 'nexora:active-tabs' }] }),
  } })
  const flush = vi.fn().mockRejectedValue(new Error('quota'))
  await expect(installUpdate(candidate, flush)).rejects.toThrow('Não foi possível salvar')
  expect(flush).toHaveBeenCalledOnce()
  expect(document.querySelector('iframe')).toBeNull()
})
