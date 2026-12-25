import { mkdir, readFile, rename, unlink, writeFile, realpath, lstat, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  assetPath,
  dbSchema,
  fresh,
  merge,
  settingsSchema,
  widget,
  type DB,
  type Settings,
} from '../core/model'
import { checkUrl, synchronize, type DavRequest, type IO } from '../core/sync'
import { readQuota } from './quota'

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
async function load(path: string) {
  try {
    return await readFile(path, 'utf8')
  } catch (e) {
    if (!missing(e)) throw e
    return null
  }
}
async function atomic(path: string, data: string | Buffer) {
  const temp = path + '.' + crypto.randomUUID() + '.tmp'
  try {
    await writeFile(temp, data, { mode: 0o600, flag: 'wx' })
    await rename(temp, path)
  } finally {
    await unlink(temp).catch(() => {})
  }
}
export class NativeStore implements IO {
  readonly home: string
  constructor(home = process.env.DAYLEAF_HOME || join(homedir(), '.dayleaf')) {
    this.home = resolve(home)
  }
  async read() {
    const [data, settings] = await Promise.all(
      ['data.json', 'settings.json'].map((p) => load(join(this.home, p))),
    )
    let db: DB, config: Settings
    try {
      db = data === null ? fresh() : dbSchema.parse(JSON.parse(data))
    } catch {
      throw Error('data.json 格式不正确，已停止保存。请检查 data.bak.json')
    }
    try {
      config = settingsSchema.parse(settings === null ? {} : JSON.parse(settings))
    } catch {
      throw Error('settings.json 格式不正确')
    }
    return { db, settings: config }
  }
  // Keep sync requests outside the local read/modify/write critical section.
  private async locked<T>(fn: () => Promise<T>) {
    await mkdir(this.home, { recursive: true, mode: 0o700 })
    const lock = join(this.home, '.write.lock')
    for (let i = 0; ; i++) {
      try {
        await writeFile(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
        break
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
        const info = await stat(lock).catch(() => null)
        if (info && Date.now() - info.mtimeMs > 60_000) await unlink(lock).catch(() => {})
        if (i > 200) throw Error('清单正在被其他进程保存')
        await delay(25)
      }
    }
    try {
      return await fn()
    } finally {
      await unlink(lock).catch(() => {})
    }
  }
  update(fn: (db: DB) => void): Promise<DB> {
    return this.locked(async () => {
      const { db } = await this.read()
      const original = JSON.stringify(db)
      fn(db)
      const checked = dbSchema.parse(db)
      const output = JSON.stringify(checked)
      if (original !== output && original !== JSON.stringify(fresh()))
        await atomic(join(this.home, 'data.bak.json'), original)
      await atomic(join(this.home, 'data.json'), output)
      await atomic(join(this.home, 'widget.json'), widget(checked))
      return checked
    })
  }
  configure(settings: Settings) {
    const checked = settingsSchema.parse(settings)
    if (checked.url) checkUrl(checked.url)
    return this.locked(() => atomic(join(this.home, 'settings.json'), JSON.stringify(checked)))
  }
  save(db: DB) {
    const checked = dbSchema.parse(db)
    return this.update((current) => Object.assign(current, merge(current, checked)))
  }
  async sync() {
    const { db, settings } = await this.read()
    if (settings.shareQuota) db.quota = (await readQuota()) ?? db.quota
    const result = await synchronize(db, settings, this)
    return this.save(result)
  }
  async dav(params: DavRequest) {
    const { url, username, password, method, headers, body } = params
    const auth: Record<string, string> = {}
    if (username || password)
      auth.Authorization = 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
    const res = await fetch(url, {
      method,
      headers: { ...headers, ...auth },
      body,
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
      cache: 'no-store',
    })
    const pieces: Uint8Array[] = []
    let size = 0
    if (res.body)
      for await (const piece of res.body) {
        size += piece.length
        if (size > 16 * 1024 * 1024) throw Error('远端文件过大，已中止')
        pieces.push(piece)
      }
    return { status: res.status, body: Buffer.concat(pieces).toString('utf8'), etag: res.headers.get('etag') }
  }
  private async imageFile(path: string, create: boolean) {
    assetPath.parse(path)
    const target = join(this.home, path)
    if (create) await mkdir(this.home, { recursive: true, mode: 0o700 })
    const root = await realpath(this.home)
    let current = this.home
    for (const segment of path.split('/').slice(0, -1)) {
      current = join(current, segment)
      if (create) await mkdir(current, { recursive: true, mode: 0o700 })
      if ((await lstat(current)).isSymbolicLink() || !(await realpath(current)).startsWith(root + sep))
        throw Error('图片目录不能指向外部路径')
    }
    return target
  }
  async assetRead(path: string) {
    try {
      const target = await this.imageFile(path, false)
      const info = await lstat(target)
      if (!info.isFile() || info.size > 6291456) throw Error('图片文件无效')
      return (await readFile(target)).toString('base64')
    } catch (e) {
      if (missing(e)) return null
      throw e
    }
  }
  async assetWrite(path: string, base64: string) {
    if (typeof base64 !== 'string' || base64.length > 8388608 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64))
      throw Error('图片文件无效或超过 6 MiB')
    await atomic(await this.imageFile(path, true), Buffer.from(base64, 'base64'))
    return true
  }
}
