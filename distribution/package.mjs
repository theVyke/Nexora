import { compile } from './tools.mjs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, existsSync, readFileSync, copyFileSync, writeFileSync, mkdtempSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const release = resolve('release')
mkdirSync(release, { recursive: true })
const tmp = mkdtempSync(join(release, 'build-'))
const keys = resolve('distribution/private')
const pack = join(tmp, 'Pack.exe')
compile('Pack.cs', pack)
const run = (...args) => execFileSync(pack, args, { stdio: 'inherit' })
if (process.argv.includes('--init')) {
  run('init', keys)
  process.exit(0)
}
if (!existsSync(join(keys, 'release.dpapi'))) throw Error('Recupere a chave original. Só na primeira distribuição use npm run release:init.')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const info = JSON.parse(readFileSync('dist/nexora-build.json', 'utf8'))
if (info.version !== version) throw Error('Build desatualizado')
const notes = readFileSync('distribution/notes.txt', 'utf8').trim()
const name = 'Nexora-' + version
const folder = join(tmp, 'Nexora')
mkdirSync(folder)
writeFileSync(join(tmp, 'release.json'), JSON.stringify({ ...info, notes }))
run('sign', keys, resolve('dist'), join(tmp, 'release.json'), join(folder, 'Nexora.nxupdate'))
compile('Launcher.cs', join(folder, 'Nexora.exe'), [
  '/target:winexe', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
  '/win32icon:' + resolve('public/icons/favicon.ico'), '/resource:' + join(keys, 'release.pub') + ',release.pub',
])
copyFileSync('distribution/Leia-me.txt', join(folder, 'Leia-me.txt'))
run('zip', folder, join(tmp, name + '-Windows.zip'))
renameSync(join(tmp, name + '-Windows.zip'), join(release, name + '-Windows.zip'))
copyFileSync(join(folder, 'Nexora.nxupdate'), join(release, name + '.nxupdate'))
console.log('Pacote e atualização em', release, name)
