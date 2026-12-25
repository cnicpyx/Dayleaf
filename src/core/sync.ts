import { assetPath, dbSchema, fresh, merge, type Settings, type DB } from './model'

export type DavRequest = {
  url: string
  username: string
  password: string
  method: 'GET' | 'PUT' | 'MKCOL'
  headers: Record<string, string>
  body?: string
}
export type DavResponse = { status: number; body: string; etag: string | null }
export interface IO {
  dav(params: DavRequest): Promise<DavResponse>
  assetRead(path: string): Promise<string | null>
  assetWrite(path: string, base64: string): Promise<unknown>
}
export function checkUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw Error('请填写 WebDAV 目录的完整地址')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw Error('请填写 HTTP 或 HTTPS 目录地址，账号和密码单独填写')
  return url.href.replace(/\/+$/, '') + '/'
}
const successful = (r: DavResponse) => r.status >= 200 && r.status < 300
function requireOK(r: DavResponse, action: string) {
  if (!successful(r))
    throw Error(
      'WebDAV ' +
        action +
        '失败 (' +
        r.status +
        ')' +
        ([401, 403].includes(r.status)
          ? '，请检查凭据与权限'
          : r.status === 409
            ? '，请确认远端目录已存在'
            : ''),
    )
}

export async function synchronize(local: DB, s: Settings, io: IO) {
  const root = checkUrl(s.url)
  const request = (file: string, body?: string, conditions: Record<string, string> = {}) =>
    io.dav({
      username: s.username,
      password: s.password,
      url: root + file,
      method: body === undefined ? 'GET' : 'PUT',
      headers: {
        ...conditions,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
      },
      body,
    })
  const filename = 'dayleaf-v1.json'
  // Upload immutable images before publishing their paths. Credentials and UI
  // preferences never enter the remote manifest.
  const ready = new Set<string>()
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await request(filename)
    const exists = r.status !== 404
    if (exists) requireOK(r, '读取')
    let remote: DB
    try {
      remote = exists ? dbSchema.parse(JSON.parse(r.body)) : fresh()
    } catch {
      throw Error('远端文件损坏或版本不兼容，已停止同步')
    }
    const db = merge(local, remote)
    const remoteAssets = new Set(remote.assets)
    for (const path of db.assets) {
      if (ready.has(path)) continue
      assetPath.parse(path)
      const key = 'dayleaf-' + path.split('/').at(-1) + '.json'
      const value = await io.assetRead(path)
      if (!value) {
        const asset = await request(key)
        requireOK(asset, '下载图片')
        const data = JSON.parse(asset.body)
        if (typeof data !== 'string' || data.length > 8388608 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data))
          throw Error('图片内容无效')
        await io.assetWrite(path, data)
      } else if (!remoteAssets.has(path)) {
        const result = await request(key, JSON.stringify(value), { 'If-None-Match': '*' })
        if (result.status !== 412) requireOK(result, '上传图片')
      }
      ready.add(path)
    }
    // Without the explicit opt-in, preserve an existing remote snapshot but
    // never publish this device's quota.
    const outgoing = JSON.stringify({ ...db, quota: s.shareQuota ? db.quota : remote.quota })
    if (exists && outgoing === r.body) return db
    if (exists && (!r.etag || !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(r.etag)))
      throw Error('远端没有提供强 ETag，已停止写入以防止覆盖')
    if (new TextEncoder().encode(outgoing).length > 16 * 1024 * 1024)
      throw Error('清单超过同步大小限制 16 MiB')
    const put = await request(filename, outgoing, exists ? { 'If-Match': r.etag! } : { 'If-None-Match': '*' })
    if (put.status === 412) continue
    requireOK(put, '写入')
    return db
  }
  throw Error('其他设备正在更新此清单，请稍后再试')
}
