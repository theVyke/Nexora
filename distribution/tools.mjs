import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const compiler = join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
export function compile(source, dest, args = []) {
  execFileSync(compiler, ['/nologo', '/optimize+', '/codepage:65001',
    '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll',
    '/r:System.Web.Extensions.dll', '/r:System.Security.dll', '/out:' + dest,
    ...args, resolve('distribution', source)], { stdio: 'inherit' })
}
