import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { add, edit, fresh, liveTasks, settingsSchema, type DB, type Settings } from '../src/core/model'
import { synchronize } from '../src/core/sync'
import { NativeStore } from '../src/node/store'

const filename = 'dayleaf-v1.json'
const username = 'dav-user-例'
const password = 'local:secret/123'
const authorization = 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
const quota = { plan: 'test-plan', windows: [], capturedAt: '2026-01-01T00:00:00.000Z' }
const image = 'assets/插图/12345678-90ab-cdef-1234-567890abcdef.png'
const imageKey = 'dayleaf-' + image.split('/').at(-1) + '.json'
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kvpQAAAAASUVORK5CYII='

// Real HTTP requests, including Basic auth, conditional writes and a second writer
// that can change the manifest after GET but before the server evaluates PUT.
class LocalDav {
  files = new Map<string, { body: string; etag: string | null }>()
  writes: string[] = []
  conflicts = 0
  beforeWrite?: () => void
  private revision = 0
  readonly server = createServer(async (req, res) => {
    const key = req.url?.split('/').at(-1)
    const respond = (status: number, body = '') => {
      res.writeHead(status).end(body)
    }
    if (req.headers.authorization !== authorization) return respond(401)
    if (!req.url?.startsWith('/dav/notes/') || !key) return respond(404)
    if (req.method === 'GET') {
      const file = this.files.get(key)
      if (!file) return respond(404)
      if (file.etag) res.setHeader('ETag', file.etag)
      return respond(200, file.body)
    }
    if (req.method !== 'PUT') return respond(405)
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) body += chunk
    this.writes.push(key)
    if (key === filename) this.beforeWrite?.()
    const old = this.files.get(key)
    if (old ? req.headers['if-match'] !== old.etag : req.headers['if-none-match'] !== '*') {
      this.conflicts++
      return respond(412)
    }
    this.put(key, body)
    respond(old ? 204 : 201)
  })

  put(key: string, body: string, etag: string | null = '"' + ++this.revision + '"') {
    this.files.set(key, { body, etag })
  }

  manifest(): DB {
    return JSON.parse(this.files.get(filename)!.body)
  }
}

describe('WebDAV sync over loopback', () => {
  let root: string
  let dav: LocalDav
  let a: NativeStore, b: NativeStore
  let settings: Settings

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dayleaf-sync-'))
    a = new NativeStore(join(root, 'a'))
    b = new NativeStore(join(root, 'b'))
    dav = new LocalDav()
    dav.server.listen(0, '127.0.0.1')
    await once(dav.server, 'listening')
    const address = dav.server.address()
    if (!address || typeof address === 'string') throw Error('Could not start test server')
    settings = settingsSchema.parse({
      url: 'http://127.0.0.1:' + address.port + '/dav/notes',
      username,
      password,
    })
    await Promise.all([a.configure(settings), b.configure(settings)])
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      dav.server.close(() => resolve())
      dav.server.closeAllConnections()
    })
    await rm(root, { force: true, recursive: true })
  })

  it('authenticates each request and keeps settings, credentials and local quota private', async () => {
    await a.configure({ ...settings, password: 'wrong' })
    await expect(a.sync()).rejects.toThrow('401')
    expect(dav.files.size).toBe(0)
    await a.configure(settings)
    await a.update((db) => {
      db.quota = quota
      add(db, '归还图书')
    })
    expect((await a.sync()).quota).toEqual(quota)
    expect(dav.manifest().quota).toBeNull()
    const body = dav.files.get(filename)!.body
    for (const privateValue of [username, password, authorization, settings.url, 'shareQuota', quota.plan]) {
      expect(body).not.toContain(privateValue)
    }
    expect((await b.sync()).quota).toBeNull()
  })

  it('shares only with opt-in and preserves an existing remote quota on an opted-out device', async () => {
    // Supply a fixed quota snapshot so the result is independent of local usage.
    await synchronize({ ...fresh(), quota }, { ...settings, shareQuota: true }, a)
    expect((await b.sync()).quota).toEqual(quota)
    const privateQuota = { ...quota, capturedAt: '2026-02-01T00:00:00.000Z', plan: 'local-plan' }
    await b.update((db) => {
      db.quota = privateQuota
      add(db, '散步')
    })
    expect((await b.sync()).quota).toEqual(privateQuota)
    expect(dav.manifest().quota).toEqual(quota)
  })

  it('converges after offline additions, edits and deletions without reviving a stale item', async () => {
    const initial = await a.update((db) => {
      add(db, '草稿')
      add(db, '作废')
    })
    await a.sync()
    await b.sync()
    await a.update((db) => {
      edit(db.tasks.find((task) => task.title === '草稿')!, {
        title: '定稿',
        due: '2027-01-31',
        repeat: 'monthly',
      })
      add(db, '电脑添加')
    })
    await b.update((db) => {
      edit(db.tasks.find((task) => task.title === '作废')!, { deleted: true })
      add(db, '手机添加', { starred: true })
    })
    await a.sync()
    const merged = await b.sync()
    expect(await a.sync()).toEqual(merged)
    expect(await a.save(initial)).toEqual(merged)
    expect(
      liveTasks(merged)
        .map((t) => t.title)
        .sort(),
    ).toEqual(['定稿', '电脑添加', '手机添加'].sort())
    expect(merged.tasks.find((t) => t.title === '定稿')).toMatchObject({
      due: '2027-01-31',
      repeat: 'monthly',
    })
    expect(dav.manifest().tasks.find((t) => t.title === '作废')?.deleted).toBe(true)
    const widget = JSON.parse(await readFile(join(a.home, 'widget.json'), 'utf8'))
    expect(widget.total).toBe(3)
    expect(widget.tasks[0]).toMatchObject({ title: '手机添加', starred: true })
  })

  it.each([false, true])('retries a concurrent writer with initial file present = %s', async (exists) => {
    if (exists) dav.put(filename, JSON.stringify(fresh()))
    await a.update((db) => {
      add(db, '本地')
    })
    dav.beforeWrite = () => {
      dav.beforeWrite = undefined
      const concurrent = fresh()
      add(concurrent, '另一台设备')
      dav.put(filename, JSON.stringify(concurrent))
    }
    const result = await a.sync()
    expect(dav.conflicts).toBe(1)
    expect(result.tasks.map((t) => t.title).sort()).toEqual(['本地', '另一台设备'].sort())
    expect(dav.manifest()).toEqual(result)
  })

  it('aborts after repeated conflicts and leaves the local file intact', async () => {
    const before = await a.update((db) => {
      add(db, '离线')
    })
    dav.beforeWrite = () => dav.put(filename, JSON.stringify(fresh()))
    await expect(a.sync()).rejects.toThrow('其他设备')
    expect(dav.conflicts).toBe(4)
    expect((await a.read()).db).toEqual(before)
    expect(dav.manifest().tasks).toHaveLength(0)
  })

  it.each([null, 'W/"old"', '*', 'unquoted'])('refuses an unsafe update with ETag %s', async (etag) => {
    dav.put(filename, JSON.stringify(fresh()), etag)
    await a.update((db) => {
      add(db, '保留')
    })
    await expect(a.sync()).rejects.toThrow('ETag')
    expect(dav.writes).toEqual([])
  })

  it.each([
    '{bad',
    JSON.stringify({ ...fresh(), version: 2 }),
    JSON.stringify({ ...fresh(), assets: ['../bad'] }),
  ])('rejects an invalid manifest without changing either copy (%#)', async (body) => {
    const before = await a.update((db) => {
      add(db, '保留')
    })
    dav.put(filename, body)
    await expect(a.sync()).rejects.toThrow('远端文件损坏')
    expect((await a.read()).db).toEqual(before)
    expect(dav.files.get(filename)?.body).toBe(body)
    expect(dav.writes).toEqual([])
  })

  it('uploads images before publishing references and restores them into nested folders', async () => {
    await a.assetWrite(image, pixel)
    await a.update((db) => {
      db.assets.push(image)
    })
    await a.sync()
    expect(dav.writes).toEqual([imageKey, filename])
    expect(JSON.parse(dav.files.get(imageKey)!.body)).toBe(pixel)
    expect((await b.sync()).assets).toEqual([image])
    expect(await b.assetRead(image)).toBe(pixel)
    expect(dav.writes.filter((k) => k === imageKey)).toHaveLength(1)
  })

  it('stops before saving a manifest if the remote image is unreadable', async () => {
    dav.put(filename, JSON.stringify({ ...fresh(), assets: [image] }))
    dav.put(imageKey, JSON.stringify('not base64!'))
    await expect(a.sync()).rejects.toThrow('图片内容无效')
    expect(await a.assetRead(image)).toBeNull()
    expect((await a.read()).db.assets).toEqual([])
    expect(dav.writes).toEqual([])
  })
})
