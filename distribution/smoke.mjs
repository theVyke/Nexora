import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'
import { compile } from './tools.mjs'

const origin = 'http://127.0.0.1:4174'
const info = JSON.parse(readFileSync('dist/nexora-build.json', 'utf8'))
const dir = mkdtempSync(resolve('release', 'smoke-'))
const app = join(dir, 'Nexora.exe')
const current = join(dir, 'Nexora.nxupdate')
const archive = 'release/Nexora-' + info.version
execFileSync(join(process.env.WINDIR, 'System32', 'tar.exe'), ['-xf', archive + '-Windows.zip', '-C', dir])
assert.deepEqual(readdirSync(dir).sort(), ['Leia-me.txt', 'Nexora.exe', 'Nexora.nxupdate'])
assert.deepEqual(readFileSync(current), readFileSync(archive + '.nxupdate'))

let server, browser
const start = async () => {
  server = spawn(app, ['--serve'], { windowsHide: true })
  for (let i = 0; i < 100; i++) {
    await wait(100)
    if (server.exitCode !== null) throw Error('Falha do iniciador. Verifique a porta 4174. Código ' + server.exitCode)
    try {
      const res = await fetch(origin + '/nexora-build.json')
      if (res.ok) return (await res.json()).version
    } catch { /* starting */ }
  }
  throw Error('O iniciador não respondeu')
}
const stop = async () => {
  if (server && server.exitCode === null) {
    const closed = once(server, 'exit')
    server.kill()
    await closed
  }
}

try {
  assert.equal(await start(), info.version)
  const other = spawn(app, ['--serve'], { windowsHide: true })
  assert.equal((await once(other, 'exit'))[0], 2)
  assert.equal((await fetch(origin + '/_nx/activate', { method: 'POST' })).status, 403)
  assert.equal((await fetch(origin + '/Anterior.nxupdate')).status, 404)
  console.log('OK · ZIP, versão, endereço fixo, porta ocupada e acesso restrito')
  await stop()

  const pack = join(dir, 'Pack.exe')
  const keys = join(dir, 'test-keys')
  compile('Pack.cs', pack)
  execFileSync(pack, ['init', keys])
  compile('Launcher.cs', app, ['/target:winexe', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
    '/resource:' + join(keys, 'release.pub') + ',release.pub'])
  const fixture = join(dir, 'web')
  mkdirSync(fixture)
  cpSync('dist', fixture, { recursive: true })
  function sign(name, metadata) {
    const dest = join(dir, name + '.nxupdate')
    const manifest = join(dir, 'release.json')
    writeFileSync(manifest, JSON.stringify({ ...metadata, notes: 'Versão de teste' }))
    writeFileSync(join(fixture, 'nexora-build.json'), JSON.stringify(metadata))
    execFileSync(pack, ['sign', keys, fixture, manifest, dest])
    return dest
  }
  const update = sign('valid', info)
  const incompatible = sign('migration', { ...info, databaseVersion: info.databaseVersion + 1 })
  const broken = sign('mismatch', { ...info, version: '99.0.0' })
  const bad = readFileSync(update)
  bad[bad.length - 1] ^= 1
  const invalid = join(dir, 'invalid.nxupdate')
  writeFileSync(invalid, bad)
  const old = '0.0.1-beta.0'
  for (const name of readdirSync(join(fixture, 'assets')).filter(name => name.endsWith('.js'))) {
    const file = join(fixture, 'assets', name)
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(info.version, old))
  }
  const initial = sign('old', { ...info, version: old })
  copyFileSync(initial, current)
  assert.equal(await start(), old)

  browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.goto(origin)
  await button('Novo projeto').click()
  await page.getByLabel('Nome do projeto').fill('Piloto')
  await button('Criar projeto').click()
  await button('Criar primeira nota').click()
  await page.getByLabel('Título da nota').fill('Pista preservada')
  await page.keyboard.press('Enter')
  const location = page.url()
  await button('Configurações').click()
  const section = page.getByRole('region', { name: 'Sobre o Nexora' })
  await expect(section).toContainText(old)
  const upload = async file => page.getByLabel('Arquivo de atualização').setInputFiles(file)
  await page.route('**/_nx/check', route => route.abort())
  await button('Verificar atualizações').click()
  await expect(section).toContainText('Sem resposta do iniciador')
  await page.unroute('**/_nx/check')
  await upload(invalid)
  await expect(section).toContainText('Assinatura inválida')
  await upload(incompatible)
  await expect(section).toContainText('exige migração')
  await upload(initial)
  await expect(section).toContainText('não é mais recente')
  await upload(broken)
  await button('Atualizar e reabrir').click()
  await expect(section).toContainText('não conseguiu abrir')
  await button('Depois').click()
  assert.deepEqual(readFileSync(current), readFileSync(initial))
  console.log('OK · assinatura, migração, versão repetida, teste de abertura e cancelamento')

  await upload(update)
  const [download] = await Promise.all([page.waitForEvent('download'), button('Fazer backup').click()])
  assert.match(readFileSync(await download.path(), 'utf8'), /Pista preservada/)
  const tab = await context.newPage()
  await tab.goto(origin)
  await expect(tab.getByText('Piloto', { exact: true }).first()).toBeVisible()
  await button('Atualizar e reabrir').click()
  await expect(section).toContainText('Feche as outras abas')
  await tab.close()
  await page.bringToFront()
  await Promise.all([page.waitForEvent('load'), button('Atualizar e reabrir').click()])
  await expect(page.getByRole('heading', { name: 'Pista preservada' })).toBeVisible()
  assert.equal(page.url(), location)
  await button('Configurações').click()
  await expect(section).toContainText(info.version)
  assert.deepEqual(readFileSync(current), readFileSync(update))
  assert.deepEqual(readFileSync(join(dir, 'Anterior.nxupdate')), readFileSync(initial))
  console.log('OK · backup, duas abas, atualização, mesmo endereço e mesma nota')
  await stop()
  assert.equal(await start(), info.version)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Pista preservada' })).toBeVisible()
  await stop()
  copyFileSync(join(dir, 'Anterior.nxupdate'), current)
  assert.equal(await start(), old)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Pista preservada' })).toBeVisible()
  console.log('OK · reinício e leitura da base original pelo pacote anterior')
} finally {
  await browser?.close()
  await stop()
}
